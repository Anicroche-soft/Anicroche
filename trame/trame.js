import { lire_schema, RACINE } from './scripts/schema.js'
import { resoudre }           from './scripts/arbre.js'
import { order_between, est_ordre } from './scripts/ordres.js'
import { lire_texte_riche, ecrire_texte_riche } from './scripts/texte_riche.js'

export { order_between, RACINE as ROOT }

const CARACTERES_ID = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

// 12 caractères parmi 62 (≈ 3 × 10²¹) : aucun risque que deux clients tirent le même
const nouvel_id = () =>
    [ ...crypto.getRandomValues(new Uint8Array(12)) ].map(octet => CARACTERES_ID[octet % 62]).join('')

// Yjs est fourni par l'application, pour qu'une seule copie en soit chargée : deux copies ne
// reconnaissent pas les types l'une de l'autre
export const create_trame = (Y, schema_brut) =>
{
    if (!Y?.Doc || !Y?.XmlFragment)
        throw new Error('create_trame : Yjs attendu en premier argument')

    const schema = lire_schema(schema_brut)

    const noeuds = (doc) => doc.getMap('nodes')
    const meta   = (doc) => doc.getMap('meta')

    // ─── Propriétés ──────────────────────────────────────────────────────────

    const valeur_initiale = (propriete) =>
        propriete.type === 'rich_text' ? new Y.XmlFragment() : propriete.default

    // Propriétés d'un nœud de ce type sous un parent de ce type : celles du type, dont les options
    // que le parent impose à ses enfants (child_properties) remplacent les siennes. Une valeur par
    // défaut qui n'est pas permise devient la première valeur permise
    const proprietes_cache = new Map()
    const proprietes_type  = (type, type_parent = null) =>
    {
        const clef = `${type}\u0000${type_parent ?? ''}`
        if (proprietes_cache.has(clef))
            return proprietes_cache.get(clef)
        const propres    = schema.nodes[type]?.properties ?? {}
        const imposees   = schema.nodes[type_parent]?.child_properties ?? {}
        const proprietes = Object.fromEntries(Object.entries(propres).map(([ nom, propriete ]) =>
        {
            const options = imposees[nom]
            if (!options || propriete.type === 'rich_text' || propriete.type === 'list')
                return [ nom, propriete ]
            const fusion = { ...propriete }
            if (options.default !== undefined)
                fusion.default = options.default
            if (options.fixed !== undefined)
                fusion.fixed = options.fixed
            if (options.values && propriete.type === 'text')
                fusion.values = options.values
            for (const borne of [ 'min', 'max' ])
                if (options[borne] !== undefined && propriete.type === 'number')
                    fusion[borne] = options[borne]
            if (fusion.values && !fusion.values.includes(fusion.default))
                fusion.default = fusion.values[0]
            return [ nom, fusion ]
        }))
        proprietes_cache.set(clef, proprietes)
        return proprietes
    }

    // Type du parent désigné par un nœud (celui de sa carte, sans résoudre l'arbre)
    const type_parent_carte = (doc, carte) =>
    {
        const parent = carte?.get('parent')
        return parent === undefined ? null : (noeuds(doc).get(parent)?.get('type') ?? null)
    }

    // Éléments d'une liste jamais écrite : sa valeur par défaut (default), chacun lu comme une
    // carte (voir lire_liste)
    const elements_defaut = (propriete) =>
        propriete.default.map(element => ({ get: (champ) => element[champ] }))

    // Liste : un objet par élément, chacun de ses champs lu comme une propriété simple ou une
    // liste (un élément qui n'est pas un Y.Map a les valeurs par défaut) ; sa valeur par défaut
    // tant qu'elle n'a jamais été écrite (une liste vidée reste vide) ; au plus max_items
    // éléments, et au moins min_items, complétée d'éléments aux valeurs par défaut. Une liste
    // donnée en tableau d'objets (une valeur par défaut, une liste à comparer) se lit de même
    const lire_liste = (valeur, propriete) =>
    {
        if (propriete.fixed !== null)
            return structuredClone(propriete.fixed)
        const elements = (valeur instanceof Y.Array ? valeur.toArray()
            : Array.isArray(valeur) ? valeur.map(element => ({ get: (champ) => element?.[champ] }))
            : elements_defaut(propriete)).slice(0, propriete.max_items ?? Infinity)
        while (elements.length < propriete.min_items)
            elements.push(null)
        return elements.map(element => Object.fromEntries(
            Object.entries(propriete.fields).map(([ champ, description ]) =>
                [ champ, lire_propriete(element instanceof Y.Map || element?.get ? element : null, champ, description) ])))
    }

    // Valeur lue d'une propriété, toujours conforme à son schéma : la valeur imposée, sinon la
    // valeur stockée si elle est permise (bornée pour un nombre), sinon la valeur par défaut
    const lire_propriete = (carte, nom, propriete) =>
    {
        const valeur = carte?.get(nom)
        if (propriete.type === 'rich_text')
            return lire_texte_riche(Y, valeur, propriete)
        if (propriete.type === 'list')
            return lire_liste(valeur, propriete)
        if (propriete.fixed !== null)
            return propriete.fixed
        const attendu = { text: 'string', number: 'number', boolean: 'boolean' }[propriete.type]
        if (typeof valeur !== attendu || (propriete.type === 'number' && !Number.isFinite(valeur)))
            return propriete.default
        if (propriete.values && !propriete.values.includes(valeur))
            return propriete.default
        if (propriete.type === 'number')
            return Math.min(propriete.max ?? Infinity, Math.max(propriete.min ?? -Infinity, valeur))
        return valeur
    }

    // ─── Lecture ─────────────────────────────────────────────────────────────

    const resolve = (doc) => resoudre(doc, schema)

    const vers_json = (noeud) =>
    {
        const description = schema.nodes[noeud.type]
        const json        = { id: noeud.id, type: noeud.type }
        if (noeud.map?.get('hidden') === true)
            json.hidden = true
        if (noeud.map?.get('locked') === true)
            json.locked = true
        for (const [ nom, propriete ] of Object.entries(proprietes_type(noeud.type, noeud.parent?.type)))
            json[nom] = lire_propriete(noeud.map, nom, propriete)
        if (description.children.length)
            json.children = noeud.children.map(vers_json)
        return json
    }

    const to_json = (doc) => ({ version: meta(doc).get('version') ?? schema.version, root: vers_json(resolve(doc).root) })

    // ─── Écriture ────────────────────────────────────────────────────────────

    // Valeur d'un champ d'élément à écrire, hors valeur par défaut (undefined) : une liste en
    // Y.Array de ses éléments, sauf égale à sa valeur par défaut
    const valeur_champ = (description, valeur) =>
    {
        if (valeur === undefined || valeur === null)
            return undefined
        if (description.type !== 'list')
            return valeur === description.default ? undefined : valeur
        if (!Array.isArray(valeur) || description.fixed !== null || liste_lue(valeur, description) === liste_lue(description.default, description))
            return undefined
        const liste = new Y.Array()
        liste.push(valeur.slice(0, description.max_items ?? Infinity).map(element => element_liste(description, element)))
        return liste
    }

    // Élément de liste : ses champs donnés, hors valeurs par défaut
    const element_liste = (propriete, valeurs = {}) =>
    {
        const element = new Y.Map()
        for (const [ champ, description ] of Object.entries(propriete.fields))
        {
            const valeur = valeur_champ(description, valeurs?.[champ])
            if (valeur !== undefined)
                element.set(champ, valeur)
        }
        return element
    }

    // Liste telle qu'elle se lit, pour comparer une liste donnée à la valeur par défaut
    const liste_lue = (elements, propriete) => JSON.stringify(lire_liste(elements, { ...propriete, fixed: null }))

    // Seules les valeurs choisies sont enregistrées : une valeur imposée, ou égale à la valeur
    // par défaut, ne l'est pas, pour qu'un changement du schéma s'applique aux documents existants
    const remplir_proprietes = (carte, type, valeurs = {}, type_parent = null) =>
    {
        for (const [ nom, propriete ] of Object.entries(proprietes_type(type, type_parent)))
        {
            if (propriete.type === 'list')
            {
                if (Array.isArray(valeurs[nom]) && propriete.fixed === null
                    && liste_lue(valeurs[nom], propriete) !== liste_lue(propriete.default, propriete))
                {
                    const liste = new Y.Array()
                    carte.set(nom, liste)
                    liste.push(valeurs[nom].slice(0, propriete.max_items ?? Infinity).map(element => element_liste(propriete, element)))
                }
                continue
            }
            if (propriete.type !== 'rich_text')
            {
                if (valeurs[nom] !== undefined && valeurs[nom] !== null && propriete.fixed === null && valeurs[nom] !== propriete.default)
                    carte.set(nom, valeurs[nom])
                continue
            }
            carte.set(nom, valeur_initiale(propriete))
            if (valeurs[nom] !== undefined)
                ecrire_texte_riche(Y, carte.get(nom), valeurs[nom], propriete)
        }
    }

    // Ordre d'une nouvelle place parmi les enfants d'un parent (index : position, à la fin par défaut)
    const ordre_a = (doc, parent, index = null, sauf = null) =>
    {
        const noeud = resolve(doc).nodes.get(parent)
        if (!noeud)
            throw new Error(`Parent introuvable : ${parent}`)
        const freres = noeud.children.filter(enfant => enfant.id !== sauf).map(enfant => enfant.map.get('order'))
        const place  = index === null ? freres.length : Math.max(0, Math.min(index, freres.length))
        const valide = (ordre) => est_ordre(ordre) ? ordre : null
        const avant  = place > 0 ? valide(freres[place - 1]) : null
        const apres  = place < freres.length ? valide(freres[place]) : null
        return avant !== null && apres !== null && avant >= apres ? order_between(avant, null) : order_between(avant, apres)
    }

    const add = (doc, { type, parent = RACINE, index = null, properties = {} }) =>
    {
        if (!schema.nodes[type] || type === RACINE)
            throw new Error(`Type de nœud inconnu : ${type}`)
        const id = nouvel_id()
        doc.transact(() =>
        {
            const carte = new Y.Map()
            noeuds(doc).set(id, carte)
            carte.set('type', type)
            carte.set('parent', parent)
            carte.set('order', ordre_a(doc, parent, index, id))
            remplir_proprietes(carte, type, properties, noeuds(doc).get(parent)?.get('type') ?? null)
        })
        return id
    }

    // Document neuf : version, racine, et ses min_children premiers enfants, du premier type
    // accepté (à faire par le serveur seul, à la création)
    // Sans danger sur un document existant : elle ne fait que compléter ce qui manque (l instance
    // d un document créé avant elle)
    const init = (doc) => doc.transact(() =>
    {
        if (meta(doc).get('version') === undefined)
            meta(doc).set('version', schema.version)
        if (meta(doc).get('instance') === undefined)
            meta(doc).set('instance', nouvel_id())
        if (noeuds(doc).has(RACINE))
            return
        const racine = new Y.Map()
        noeuds(doc).set(RACINE, racine)
        racine.set('type', RACINE)
        remplir_proprietes(racine, RACINE)
        const { children, min_children } = schema.nodes[RACINE]
        for (let i = 0; i < min_children; i++)
            add(doc, { type: children[0] })
    }, 'trame')

    const move = (doc, id, parent, index = null) =>
    {
        const carte = noeuds(doc).get(id)
        if (!carte || id === RACINE)
            throw new Error(`Nœud introuvable : ${id}`)
        doc.transact(() =>
        {
            carte.set('parent', parent)
            carte.set('order', ordre_a(doc, parent, index, id))
        })
    }

    // Supprime un nœud et ses descendants dans l'arbre résolu
    const remove = (doc, id) =>
    {
        const noeud = resolve(doc).nodes.get(id)
        if (!noeud || id === RACINE)
            return
        const a_supprimer = []
        const parcourir   = (n) => { a_supprimer.push(n.id); n.children.forEach(parcourir) }
        parcourir(noeud)
        doc.transact(() => a_supprimer.forEach(identifiant => noeuds(doc).delete(identifiant)))
    }

    // Remplit un document neuf depuis une copie JSON (conversion, nouveau brouillon d'une version figée)
    // Le document reconstruit a une nouvelle instance : ses éléments Yjs ne sont plus ceux de
    // l ancien, et une copie locale de l ancien ne doit pas s y fusionner
    const from_json = (doc, json) => doc.transact(() =>
    {
        meta(doc).set('version', schema.version)
        meta(doc).set('instance', nouvel_id())
        const derniers = new Map()
        const ajouter  = (noeud_json, parent, type_parent = null) =>
        {
            const type = noeud_json?.type
            if (parent !== null && (!schema.nodes[type] || type === RACINE))
                return
            const id    = parent === null ? RACINE : (typeof noeud_json.id === 'string' && !noeuds(doc).has(noeud_json.id) ? noeud_json.id : nouvel_id())
            const carte = new Y.Map()
            noeuds(doc).set(id, carte)
            carte.set('type', parent === null ? RACINE : type)
            if (parent !== null)
            {
                carte.set('parent', parent)
                const ordre = order_between(derniers.get(parent) ?? null, null)
                derniers.set(parent, ordre)
                carte.set('order', ordre)
                if (noeud_json.hidden === true)
                    carte.set('hidden', true)
                if (noeud_json.locked === true)
                    carte.set('locked', true)
            }
            remplir_proprietes(carte, parent === null ? RACINE : type, noeud_json, type_parent)
            for (const enfant of noeud_json.children ?? [])
                ajouter(enfant, id, parent === null ? RACINE : type)
        }
        ajouter(json?.root ?? {}, null)
    }, 'trame')

    // ─── Serveur ─────────────────────────────────────────────────────────────

    // Écrit les rattachements de l'arbre résolu ; les nœuds ignorés restent tels quels (un type
    // inconnu peut venir d'un client plus récent). Renvoie le nombre de nœuds corrigés
    const repair = (doc) =>
    {
        const { nodes } = resolve(doc)
        let corriges    = 0
        doc.transact(() =>
        {
            for (const noeud of nodes.values())
            {
                if (noeud.id === RACINE || noeud.map.get('parent') === noeud.parent.id)
                    continue
                noeud.map.set('parent', noeud.parent.id)
                corriges++
            }
        }, 'trame')
        return corriges
    }

    // Passe le document à la version du schéma ; renvoie false s'il vient d'une version plus récente
    const migrate = (doc) =>
    {
        const actuelle = Number(meta(doc).get('version') ?? schema.version)
        if (actuelle > schema.version)
            return false
        doc.transact(() =>
        {
            for (let version = actuelle + 1; version <= schema.version; version++)
                schema.migrations[version]?.(doc, Y)
            meta(doc).set('version', schema.version)
        }, 'trame')
        return true
    }

    const instance = (doc) => meta(doc).get('instance') ?? null

    // ─── Listes ──────────────────────────────────────────────────────────────

    // Y.Array d'une propriété liste d'un nœud, créé au besoin (dans une transaction) avec les
    // éléments de sa valeur par défaut, ou null si le nœud ou la propriété n'existe pas, ou si la
    // liste est imposée
    const liste_noeud = (doc, id, nom) =>
    {
        const carte     = noeuds(doc).get(id)
        const propriete = properties(doc, id)[nom]
        if (!carte || propriete?.type !== 'list' || propriete.fixed !== null)
            return null
        if (!(carte.get(nom) instanceof Y.Array))
        {
            const liste = new Y.Array()
            carte.set(nom, liste)
            liste.push(propriete.default.slice(0, propriete.max_items ?? Infinity).map(element => element_liste(propriete, element)))
        }
        return { liste: carte.get(nom), propriete }
    }

    // Ajoute un élément à une liste (à la fin par défaut) ; renvoie false au-delà de max_items.
    // Les éléments que la liste n'a qu'à la lecture (complétée jusqu'à min_items) sont d'abord
    // créés, pour rester après l'ajout
    const list_insert = (doc, id, nom, index = null, valeurs = {}) =>
    {
        let ajoute = false
        doc.transact(() =>
        {
            const { liste, propriete } = liste_noeud(doc, id, nom) ?? {}
            if (!liste)
                return
            while (liste.length < propriete.min_items)
                liste.push([ new Y.Map() ])
            if (liste.length >= (propriete.max_items ?? Infinity))
                return
            const place = index === null ? liste.length : Math.max(0, Math.min(index, liste.length))
            liste.insert(place, [ element_liste(propriete, valeurs) ])
            ajoute = true
        })
        return ajoute
    }

    // Modifie des champs d'un élément ; null ramène un champ à sa valeur par défaut. Une liste
    // dans l'élément est remplacée en entier par celle donnée. Un élément que la liste n'a qu'à
    // la lecture (complétée jusqu'à min_items) est d'abord créé
    const list_update = (doc, id, nom, index, valeurs) => doc.transact(() =>
    {
        const { liste, propriete } = liste_noeud(doc, id, nom) ?? {}
        if (!liste || index < 0 || index >= Math.max(liste.length, propriete.min_items))
            return
        while (liste.length <= index)
            liste.push([ new Y.Map() ])
        let element = liste.get(index)
        if (!(element instanceof Y.Map))
        {
            liste.delete(index, 1)
            liste.insert(index, [ element = new Y.Map() ])
        }
        for (const [ champ, valeur ] of Object.entries(valeurs))
        {
            if (!propriete.fields[champ])
                continue
            const ecrite = valeur_champ(propriete.fields[champ], valeur)
            ecrite === undefined ? element.delete(champ) : element.set(champ, ecrite)
        }
    })

    // Supprime un élément, sauf à descendre sous min_items
    const list_remove = (doc, id, nom, index) => doc.transact(() =>
    {
        const { liste, propriete } = liste_noeud(doc, id, nom) ?? {}
        if (liste && index >= 0 && index < liste.length && liste.length > propriete.min_items)
            liste.delete(index, 1)
    })

    // Déplace un élément (recréé à sa nouvelle place, avec ses champs) ; vers : son rang une
    // fois retiré de sa place. Les éléments que la liste n'a qu'à la lecture (complétée jusqu'à
    // min_items) sont d'abord créés
    const list_move = (doc, id, nom, depuis, vers) => doc.transact(() =>
    {
        const { liste, propriete } = liste_noeud(doc, id, nom) ?? {}
        if (!liste || depuis < 0 || depuis >= Math.max(liste.length, propriete.min_items) || depuis === vers)
            return
        while (liste.length < propriete.min_items)
            liste.push([ new Y.Map() ])
        const element = liste.get(depuis)
        const valeurs = element instanceof Y.Map ? element.toJSON() : {}
        liste.delete(depuis, 1)
        liste.insert(Math.max(0, Math.min(vers, liste.length)), [ element_liste(propriete, valeurs) ])
    })

    // Propriétés d'un nœud, avec les options que son parent impose (voir child_properties)
    const properties = (doc, id) =>
    {
        const carte = noeuds(doc).get(id)
        const type  = carte?.get('type') ?? (id === RACINE ? RACINE : null)
        return type ? proprietes_type(type, type_parent_carte(doc, carte)) : {}
    }

    // Valeur d'une propriété d'un nœud, conforme au schéma (comme dans to_json)
    const read = (doc, id, nom) =>
    {
        const propriete = properties(doc, id)[nom]
        return propriete ? lire_propriete(noeuds(doc).get(id), nom, propriete) : undefined
    }

    return { schema, version: schema.version, instance, read, properties, list_insert, list_update, list_remove, list_move, init, resolve, to_json, from_json, add, move, remove, repair, migrate }
}

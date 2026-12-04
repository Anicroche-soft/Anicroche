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

    // Valeur lue d'une propriété, toujours conforme à son schéma : la valeur imposée, sinon la
    // valeur stockée si elle est permise (bornée pour un nombre), sinon la valeur par défaut
    const lire_propriete = (carte, nom, propriete) =>
    {
        const valeur = carte?.get(nom)
        if (propriete.type === 'rich_text')
            return lire_texte_riche(Y, valeur, propriete)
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
        for (const [ nom, propriete ] of Object.entries(description.properties))
            json[nom] = lire_propriete(noeud.map, nom, propriete)
        if (description.children.length)
            json.children = noeud.children.map(vers_json)
        return json
    }

    const to_json = (doc) => ({ version: meta(doc).get('version') ?? schema.version, root: vers_json(resolve(doc).root) })

    // ─── Écriture ────────────────────────────────────────────────────────────

    // Seules les valeurs choisies sont enregistrées : une valeur imposée, ou égale à la valeur
    // par défaut, ne l'est pas, pour qu'un changement du schéma s'applique aux documents existants
    const remplir_proprietes = (carte, type, valeurs = {}) =>
    {
        for (const [ nom, propriete ] of Object.entries(schema.nodes[type].properties))
        {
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
            remplir_proprietes(carte, type, properties)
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
        const ajouter  = (noeud_json, parent) =>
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
            remplir_proprietes(carte, parent === null ? RACINE : type, noeud_json)
            for (const enfant of noeud_json.children ?? [])
                ajouter(enfant, id)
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

    // Valeur d'une propriété d'un nœud, conforme au schéma (comme dans to_json)
    const read = (doc, id, nom) =>
    {
        const carte     = noeuds(doc).get(id)
        const propriete = schema.nodes[carte?.get('type') ?? (id === RACINE ? RACINE : null)]?.properties?.[nom]
        return propriete ? lire_propriete(carte, nom, propriete) : undefined
    }

    return { schema, version: schema.version, instance, read, init, resolve, to_json, from_json, add, move, remove, repair, migrate }
}

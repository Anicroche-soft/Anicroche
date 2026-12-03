import { RACINE } from './schema.js'
import { comparer_noeuds } from './ordres.js'

// L'arbre résolu est celui que chacun affiche : il ne dépend que du contenu du document, jamais
// de l'ordre dans lequel les modifications sont arrivées, et se calcule sans rien écrire :
// - un nœud de type inconnu (venu d'une version plus récente) est ignoré, sans être effacé ;
// - un nœud dont le parent n'existe pas ou est ignoré est rattaché à la racine ;
// - un cycle (déplacements simultanés) est cassé en rattachant à la racine son nœud au plus
//   petit identifiant ;
// - un nœud que son parent n'accepte pas est rattaché à la racine, ou ignoré si elle ne
//   l'accepte pas non plus ;
// - au-delà de max_children, les derniers enfants sont ignorés.
// Seul le serveur écrit ces corrections (voir repair), pour que les clients ne se disputent pas

export const resoudre = (doc, schema) =>
{
    const stockes = doc.getMap('nodes')
    const parents = new Map()
    const types   = new Map()
    const ignores = new Map()

    for (const [id, carte] of stockes)
    {
        if (id === RACINE)
            continue
        const type = carte?.get?.('type')
        if (!schema.nodes[type])
        {
            ignores.set(id, 'unknown_type')
            continue
        }
        types.set(id, type)
        parents.set(id, carte.get('parent'))
    }
    types.set(RACINE, RACINE)

    const existe = (id) => id === RACINE || parents.has(id)

    for (const [id, parent] of parents)
        if (typeof parent !== 'string' || !existe(parent) || parent === id)
            parents.set(id, RACINE)

    // Chaque nœud n'a qu'un parent : les cycles se trouvent en remontant depuis chaque nœud
    const etat = new Map()
    for (const depart of parents.keys())
    {
        const chemin = []
        let courant  = depart
        while (courant !== RACINE && !etat.has(courant))
        {
            etat.set(courant, 'en_cours')
            chemin.push(courant)
            courant = parents.get(courant)
        }
        if (etat.get(courant) === 'en_cours')
        {
            const cycle = chemin.slice(chemin.indexOf(courant))
            parents.set(cycle.reduce((plus_petit, id) => id < plus_petit ? id : plus_petit), RACINE)
        }
        for (const id of chemin)
            etat.set(id, 'fini')
    }

    const accepte = (parent, enfant) => schema.nodes[types.get(parent)].children.includes(types.get(enfant))
    const carte   = (id) => stockes.get(id)
    const ordre   = (id) => carte(id)?.get('order')

    // Les rattachements vont jusqu'à un état stable, qui ne dépend pas de l'ordre de parcours (les
    // clients ne parcourent pas les nœuds dans le même ordre) ; max_children ne s'applique qu'à
    // cet état, puis tout recommence si des nœuds ont été ignorés
    let change = true
    while (change)
    {
        change = false

        let rattache = true
        while (rattache)
        {
            rattache = false
            for (const [id, parent] of parents)
            {
                if (parent !== RACINE && (ignores.has(parent) || !accepte(parent, id)))
                {
                    parents.set(id, RACINE)
                    rattache = true
                }
                if (parents.get(id) === RACINE && !accepte(RACINE, id))
                {
                    parents.delete(id)
                    ignores.set(id, 'refused')
                    rattache = true
                }
            }
        }

        const fratries = new Map()
        for (const [id, parent] of parents)
        {
            if (!fratries.has(parent))
                fratries.set(parent, [])
            fratries.get(parent).push({ id, order: ordre(id) })
        }
        for (const [parent, enfants] of fratries)
        {
            const maximum = schema.nodes[types.get(parent)].max_children
            if (maximum === null || enfants.length <= maximum)
                continue
            for (const { id } of enfants.sort(comparer_noeuds).slice(maximum))
            {
                parents.delete(id)
                ignores.set(id, 'too_many_children')
            }
            change = true
        }
    }

    const noeuds = new Map()
    const creer  = (id) => ({ id, type: types.get(id), map: carte(id) ?? null, parent: null, children: [] })
    noeuds.set(RACINE, creer(RACINE))
    for (const id of parents.keys())
        noeuds.set(id, creer(id))

    for (const [id, parent] of parents)
    {
        const noeud  = noeuds.get(id)
        noeud.parent = noeuds.get(parent)
        noeud.parent.children.push(noeud)
    }
    for (const noeud of noeuds.values())
        noeud.children.sort((a, b) => comparer_noeuds({ id: a.id, order: ordre(a.id) }, { id: b.id, order: ordre(b.id) }))

    return { root: noeuds.get(RACINE), nodes: noeuds, ignored: ignores }
}

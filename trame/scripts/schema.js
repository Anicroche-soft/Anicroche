// Lecture et vérification du schéma d'un document :
// {
//     version    : 1,
//     nodes      : { <type> : { children: [types], min_children: n, max_children: n, properties: { <nom> : propriété } } },
//     migrations : { <version> : (doc, Y) => … }
// }
// Une propriété est rich_text ({ type: rich_text, blocks: [types], max_blocks: n, marks: [types] }),
// text, number ou boolean ({ type, default }). Le schéma peut venir d'un fichier adn : les nombres
// y sont acceptés sous forme de texte

export const RACINE = 'root'

const TYPES_PROPRIETES = [ 'rich_text', 'text', 'number', 'boolean' ]
const CLEFS_RESERVEES  = [ 'id', 'type', 'parent', 'order', 'hidden', 'locked', 'children' ]

const liste = (valeur) =>
    valeur === undefined || valeur === null ? [] : (Array.isArray(valeur) ? valeur : [ valeur ]).map(String)

const nombre = (valeur, contexte, minimum = 1) =>
{
    if (valeur === undefined || valeur === null)
        return null
    const n = Number(valeur)
    if (!Number.isInteger(n) || n < minimum)
        throw new Error(`${contexte} : nombre entier ${minimum ? 'positif' : 'positif ou nul'} attendu, ${JSON.stringify(valeur)} trouvé`)
    return n
}

const lire_propriete = (brute, contexte) =>
{
    const propriete = typeof brute === 'string' ? { type: brute } : brute
    if (!propriete || !TYPES_PROPRIETES.includes(propriete.type))
        throw new Error(`${contexte} : type de propriété attendu parmi ${TYPES_PROPRIETES.join(', ')}`)

    if (propriete.type !== 'rich_text')
        return { type: propriete.type, default: propriete.default ?? null }

    const blocks = liste(propriete.blocks)
    if (!blocks.length)
        throw new Error(`${contexte} : au moins un type de bloc attendu (blocks)`)
    return {
        type       : 'rich_text',
        blocks,
        max_blocks : nombre(propriete.max_blocks, `${contexte}.max_blocks`),
        marks      : liste(propriete.marks)
    }
}

export const lire_schema = (brut) =>
{
    if (!brut || typeof brut !== 'object')
        throw new Error('Schéma attendu : { version, nodes }')

    const version = nombre(brut.version ?? 1, 'version')
    const nodes   = {}

    for (const [type, description] of Object.entries(brut.nodes ?? {}))
    {
        const contexte   = `nodes.${type}`
        const proprietes = {}
        for (const [nom, propriete] of Object.entries(description?.properties ?? {}))
        {
            if (CLEFS_RESERVEES.includes(nom))
                throw new Error(`${contexte}.properties.${nom} : nom réservé (${CLEFS_RESERVEES.join(', ')})`)
            proprietes[nom] = lire_propriete(propriete, `${contexte}.properties.${nom}`)
        }

        nodes[type] = {
            children     : liste(description?.children),
            min_children : nombre(description?.min_children, `${contexte}.min_children`, 0) ?? 0,
            max_children : nombre(description?.max_children, `${contexte}.max_children`),
            properties   : proprietes
        }
        if (nodes[type].min_children && !nodes[type].children.length)
            throw new Error(`${contexte}.min_children : le nœud n'accepte aucun enfant`)
        if (nodes[type].max_children !== null && nodes[type].min_children > nodes[type].max_children)
            throw new Error(`${contexte}.min_children : plus grand que max_children`)
    }

    if (!nodes[RACINE])
        throw new Error(`nodes.${RACINE} : le type de la racine doit être décrit`)
    for (const [type, description] of Object.entries(nodes))
        for (const enfant of description.children)
            if (!nodes[enfant])
                throw new Error(`nodes.${type}.children : type inconnu ${enfant}`)
    if (Object.values(nodes).some(description => description.children.includes(RACINE)))
        throw new Error(`nodes : la racine ne peut être l'enfant d'aucun nœud`)

    const migrations = brut.migrations ?? {}
    for (const [cible, migration] of Object.entries(migrations))
        if (typeof migration !== 'function' || nombre(cible, `migrations.${cible}`) > version)
            throw new Error(`migrations.${cible} : fonction attendue, pour une version au plus égale à ${version}`)

    return { version, nodes, migrations }
}

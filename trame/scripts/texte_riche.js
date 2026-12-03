// Texte riche : un Y.XmlFragment (celui de y-prosemirror : un Y.XmlElement par bloc, nommé
// par son type, et des Y.XmlText dont les attributs de mise en forme sont les marques). Sa
// copie JSON suit le format de ProseMirror :
// [ { type: 'paragraphe', attrs?, content: [ { type: 'text', text, marks?: [ { type, attrs? } ] } ] } ]
// La lecture respecte la propriété du schéma, quel que soit le contenu reçu : un bloc d'un
// autre type devient un bloc du premier type permis, une marque non permise disparaît, et les
// blocs au-delà de max_blocks rejoignent le dernier bloc permis

const lire_marques = (attributs, permises) =>
    Object.entries(attributs ?? {})
        .filter(([ type ]) => permises.includes(type))
        .map(([ type, valeur ]) =>
            valeur && typeof valeur === 'object' && Object.keys(valeur).length ? { type, attrs: valeur } : { type })
        .sort((a, b) => a.type < b.type ? -1 : 1)

const memes_marques = (a, b) => JSON.stringify(a.marks ?? []) === JSON.stringify(b.marks ?? [])

// Textes voisins de mêmes marques réunis, textes vides retirés
const fusionner = (contenu) =>
{
    const resultat = []
    for (const morceau of contenu)
    {
        if (!morceau.text)
            continue
        const precedent = resultat.at(-1)
        if (precedent && memes_marques(precedent, morceau))
            precedent.text += morceau.text
        else
            resultat.push({ ...morceau })
    }
    return resultat
}

const lire_texte = (Y, texte, propriete) =>
    texte.toDelta()
        .filter(operation => typeof operation.insert === 'string')
        .map(operation =>
        {
            const marks = lire_marques(operation.attributes, propriete.marks)
            return marks.length ? { type: 'text', text: operation.insert, marks } : { type: 'text', text: operation.insert }
        })

// Contenu en ligne d'un élément : ses textes, et ceux des éléments qu'il contient
const lire_en_ligne = (Y, element, propriete) =>
    element.toArray().flatMap(enfant =>
        enfant instanceof Y.XmlText ? lire_texte(Y, enfant, propriete)
      : enfant instanceof Y.XmlElement ? lire_en_ligne(Y, enfant, propriete)
      : [])

export const lire_texte_riche = (Y, fragment, propriete) =>
{
    if (!(fragment instanceof Y.XmlFragment))
        return []

    const premier = propriete.blocks[0]
    const blocs   = []

    for (const enfant of fragment.toArray())
    {
        if (enfant instanceof Y.XmlText)
        {
            blocs.push({ type: premier, content: lire_texte(Y, enfant, propriete) })
            continue
        }
        if (!(enfant instanceof Y.XmlElement))
            continue

        const permis   = propriete.blocks.includes(enfant.nodeName)
        const attributs = permis ? enfant.getAttributes() : {}
        const bloc     = { type: permis ? enfant.nodeName : premier }
        if (Object.keys(attributs).length)
            bloc.attrs = attributs
        bloc.content = lire_en_ligne(Y, enfant, propriete)
        blocs.push(bloc)
    }

    if (propriete.max_blocks !== null && blocs.length > propriete.max_blocks)
    {
        const gardes  = blocs.slice(0, propriete.max_blocks)
        const dernier = gardes.at(-1)
        for (const bloc of blocs.slice(propriete.max_blocks))
        {
            if (dernier.content.length && bloc.content.length)
                dernier.content.push({ type: 'text', text: ' ' })
            dernier.content.push(...bloc.content)
        }
        blocs.splice(0, blocs.length, ...gardes)
    }

    for (const bloc of blocs)
        bloc.content = fusionner(bloc.content)
    return blocs
}

// Remplit un fragment déjà intégré au document (les types de Yjs se remplissent une fois insérés)
export const ecrire_texte_riche = (Y, fragment, blocs, propriete) =>
{
    const premier = propriete.blocks[0]
    for (const bloc of Array.isArray(blocs) ? blocs : [])
    {
        const element = new Y.XmlElement(propriete.blocks.includes(bloc?.type) ? bloc.type : premier)
        fragment.push([ element ])
        for (const [ nom, valeur ] of Object.entries(bloc?.attrs ?? {}))
            element.setAttribute(nom, valeur)

        element.push([ new Y.XmlText() ])
        const texte = element.get(0)
        let position = 0
        for (const morceau of bloc?.content ?? [])
        {
            if (typeof morceau?.text !== 'string' || !morceau.text)
                continue
            const attributs = Object.fromEntries((morceau.marks ?? [])
                .filter(marque => propriete.marks.includes(marque.type))
                .map(marque => [ marque.type, marque.attrs ?? {} ]))
            texte.insert(position, morceau.text, attributs)
            position += morceau.text.length
        }
    }
}

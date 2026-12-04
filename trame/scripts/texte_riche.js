// Texte riche : un Y.XmlFragment (celui de y-prosemirror : un Y.XmlElement par bloc, nommé
// par son type, et des Y.XmlText dont les attributs de mise en forme sont les marques). Sa
// copie JSON suit le format de ProseMirror :
// [ { type: 'paragraphe', attrs?, content: [ { type: 'text', text, marks?: [ { type, attrs? } ] } ] },
//   { type: 'liste_puces', content: [ { type: 'element_liste', content: [ { type: 'paragraphe', … } ] } ] } ]
// Un bloc de containers contient d'autres blocs (ceux que containers lui permet), les autres un
// contenu en ligne. La lecture respecte la propriété du schéma, quel que soit le contenu reçu :
// un bloc qui n'est pas permis à son niveau devient un bloc en ligne permis (ou, s'il contient
// des blocs, laisse ses blocs à sa place), une marque non permise disparaît, et les blocs au-delà
// de max_blocks rejoignent le dernier bloc permis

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

const est_conteneur = (propriete, type) => Object.hasOwn(propriete.containers, type)

// Premier type de bloc en ligne parmi des types permis (celui que prend un bloc converti)
export const premier_en_ligne = (propriete, permis) => permis.find(type => !est_conteneur(propriete, type))

// Bloc d'un contenu en ligne à un niveau : du premier type en ligne permis, sinon enveloppé dans
// le premier conteneur permis qui y mène (un texte égaré dans une liste devient un élément)
const bloc_en_ligne = (propriete, permis, contenu, vus = new Set()) =>
{
    const en_ligne = premier_en_ligne(propriete, permis)
    if (en_ligne)
        return { type: en_ligne, content: contenu }
    for (const type of permis.filter(type => !vus.has(type)))
    {
        const interieur = bloc_en_ligne(propriete, propriete.containers[type], contenu, new Set([ ...vus, type ]))
        if (interieur)
            return { type, content: [ interieur ] }
    }
    return null
}

const lire_texte = (texte, propriete) =>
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
        enfant instanceof Y.XmlText ? lire_texte(enfant, propriete)
      : enfant instanceof Y.XmlElement ? lire_en_ligne(Y, enfant, propriete)
      : [])

const avec_attributs = (bloc, element) =>
{
    const attributs = element.getAttributes()
    return Object.keys(attributs).length ? { type: bloc.type, attrs: attributs, content: bloc.content } : bloc
}

// Blocs d'un niveau, d'après les types qui y sont permis
const lire_niveau = (Y, enfants, permis, propriete) =>
{
    const blocs = []

    for (const enfant of enfants)
    {
        if (enfant instanceof Y.XmlText)
        {
            blocs.push(bloc_en_ligne(propriete, permis, fusionner(lire_texte(enfant, propriete))))
            continue
        }
        if (!(enfant instanceof Y.XmlElement))
            continue

        const type = enfant.nodeName
        if (permis.includes(type) && est_conteneur(propriete, type))
        {
            const contenu = lire_niveau(Y, enfant.toArray(), propriete.containers[type], propriete)
            if (contenu.length)
                blocs.push(avec_attributs({ type, content: contenu }, enfant))
        }
        else if (permis.includes(type))
            blocs.push(avec_attributs({ type, content: fusionner(lire_en_ligne(Y, enfant, propriete)) }, enfant))

        // Un bloc qui n'est pas permis ici laisse à sa place les blocs qu'il contient (une liste
        // dans un titre donne ses paragraphes), sinon devient un bloc en ligne
        else if (enfant.toArray().some(petit => petit instanceof Y.XmlElement))
            blocs.push(...lire_niveau(Y, enfant.toArray(), permis, propriete))
        else
            blocs.push(bloc_en_ligne(propriete, permis, fusionner(lire_en_ligne(Y, enfant, propriete))))
    }

    return blocs
}

// Contenu en ligne d'un bloc lu, blocs imbriqués compris
const en_ligne_profond = (bloc) =>
    (bloc.content ?? []).flatMap(morceau => morceau.type === 'text' ? [ morceau ] : en_ligne_profond(morceau))

export const lire_texte_riche = (Y, fragment, propriete) =>
{
    if (!(fragment instanceof Y.XmlFragment))
        return []

    const blocs = lire_niveau(Y, fragment.toArray(), propriete.blocks, propriete)

    if (propriete.max_blocks !== null && blocs.length > propriete.max_blocks)
    {
        const gardes  = blocs.slice(0, propriete.max_blocks)
        const dernier = gardes.at(-1)
        const contenu = en_ligne_profond(dernier)
        for (const bloc of blocs.slice(propriete.max_blocks))
        {
            const suite = en_ligne_profond(bloc)
            if (contenu.length && suite.length)
                contenu.push({ type: 'text', text: ' ' })
            contenu.push(...suite)
        }
        gardes[gardes.length - 1] = bloc_en_ligne(propriete, propriete.blocks, fusionner(contenu))
        return gardes
    }
    return blocs
}

// Remplit un fragment (ou un élément) déjà intégré au document : les types de Yjs se
// remplissent une fois insérés
const ecrire_niveau = (Y, parent, blocs, permis, propriete) =>
{
    for (const recu of Array.isArray(blocs) ? blocs : [])
    {
        const bloc      = permis.includes(recu?.type) ? recu : bloc_en_ligne(propriete, permis, en_ligne_profond(recu ?? {}))
        const conteneur = est_conteneur(propriete, bloc.type)
        const type      = bloc.type
        const element   = new Y.XmlElement(type)
        parent.push([ element ])
        for (const [ nom, valeur ] of Object.entries(bloc?.attrs ?? {}))
            element.setAttribute(nom, valeur)

        if (conteneur)
        {
            ecrire_niveau(Y, element, bloc.content, propriete.containers[type], propriete)
            continue
        }

        element.push([ new Y.XmlText() ])
        const texte = element.get(0)
        let position = 0
        for (const morceau of en_ligne_profond(bloc ?? {}))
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

export const ecrire_texte_riche = (Y, fragment, blocs, propriete) =>
    ecrire_niveau(Y, fragment, blocs, propriete.blocks, propriete)

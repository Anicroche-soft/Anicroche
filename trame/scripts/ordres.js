// Indices fractionnaires : chaque ordre est un nombre de ]0, 1[ écrit en base 62 sans « 0, »
// ni zéro final (« V » vaut 0,5). Entre deux ordres, il en existe toujours un autre, ce qui
// permet d'insérer ou de déplacer un nœud sans toucher à ses voisins. L'alphabet suit l'ordre
// des codes de caractères : les ordres se comparent comme des textes

const CHIFFRES = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
const BASE     = CHIFFRES.length

export const est_ordre = (ordre) =>
    typeof ordre === 'string' && /^[0-9A-Za-z]+$/.test(ordre) && !ordre.endsWith('0')

// Ordre entre a (texte vide : 0) et b (null : 1), avec a < b. Aux bouts de la liste, il avance ou
// recule d'un chiffre plutôt que de couper l'intervalle en deux : ajouter sans cesse à la fin
// (le cas le plus courant) n'allonge l'ordre que d'un caractère toutes les trente fois environ
const milieu = (a, b) =>
{
    if (b === null)
    {
        if (!a)
            return CHIFFRES[BASE / 2]
        const chiffre = CHIFFRES.indexOf(a[0])
        return chiffre < BASE - 1 ? CHIFFRES[chiffre + 1] : CHIFFRES[BASE - 1] + milieu(a.slice(1), null)
    }

    let commun = 0
    while ((a[commun] ?? '0') === b[commun])
        commun++
    if (commun > 0)
        return b.slice(0, commun) + milieu(a.slice(commun), b.slice(commun))

    const chiffre_a = a ? CHIFFRES.indexOf(a[0]) : 0
    const chiffre_b = CHIFFRES.indexOf(b[0])
    if (!a && chiffre_b > 1)
        return CHIFFRES[chiffre_b - 1]
    if (chiffre_b - chiffre_a > 1)
        return CHIFFRES[Math.round((chiffre_a + chiffre_b) / 2)]

    // Chiffres voisins : b tronqué à son premier chiffre s'il est plus long, sinon un chiffre de plus
    if (b.length > 1)
        return b[0]
    return CHIFFRES[chiffre_a] + milieu(a.slice(1), null)
}

// Ordre strictement entre avant et apres (null : début ou fin de la liste)
export const order_between = (avant = null, apres = null) =>
{
    if (avant !== null && !est_ordre(avant))
        throw new Error(`Ordre invalide : ${avant}`)
    if (apres !== null && !est_ordre(apres))
        throw new Error(`Ordre invalide : ${apres}`)
    if (avant !== null && apres !== null && avant >= apres)
        throw new Error(`Ordres dans le désordre : ${avant} ≥ ${apres}`)
    return milieu(avant ?? '', apres)
}

// Nœuds rangés par ordre ; deux ordres égaux (insertions simultanées au même endroit) sont
// départagés par l'identifiant, un ordre invalide placé à la fin
export const comparer_noeuds = (a, b) =>
{
    const valide_a = est_ordre(a.order)
    const valide_b = est_ordre(b.order)
    if (valide_a !== valide_b)
        return valide_a ? -1 : 1
    if (valide_a && a.order !== b.order)
        return a.order < b.order ? -1 : 1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

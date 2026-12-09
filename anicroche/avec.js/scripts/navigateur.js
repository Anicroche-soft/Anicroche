import { initialiser_sculpteur, definir_variable_racine } from './sculpteur.js'
import { correspondre_motif } from './augure.js'

const historique = []

// Fonctions d origine de l historique, avant leur interception par initialiser_navigateur
let remplacer_etat = null

// Vrai pendant le retour vers l entrée précédente qui suit un remplacement par la même adresse
let retour_vers_doublon = false

// Appelée avant chaque navigation vers une nouvelle entrée de l historique, avec l adresse
// complète et sur_place (vrai pour les boutons précédent et suivant, l adresse ayant déjà
// changé) : si elle renvoie true, elle charge elle-même la page (mise à jour du site)
let charger_page = null

export const definir_chargement_page = (fonction) =>
{
    charger_page = fonction
}

// ─── Gardes de navigation ($add_navigation_guard) ────────────────────────────

// Chaque garde reçoit l adresse demandée (chemin + query + hash, ou null si elle est inconnue)
// et renvoie, ou promet, false pour empêcher la navigation
const gardes = new Set()

// Rang de l entrée actuelle de l historique, gardé dans son état (index_avec) : il donne le
// déplacement demandé par les boutons précédent et suivant du navigateur, à annuler puis à
// rejouer si les gardes l autorisent
let rang_actuel = 0

// Prochain popstate : celui d un déplacement autorisé (rejoué sans gardes), ou celui de
// l annulation d un déplacement (ignoré)
let deplacement_autorise = false
let annulation_en_cours  = null

const autoriser = async (adresse) =>
{
    for (const garde of [ ...gardes ])
    {
        try
        {
            if (await garde(adresse) === false)
                return false
        }
        catch (erreur)
        {
            console.error(`Garde de navigation :`, erreur)
        }
    }
    return true
}

const lire_rang = () => history.state?.index_avec ?? 0

const avec_rang = (etat, rang) =>
    ({ ...(etat && typeof etat === 'object' ? etat : {}), index_avec: rang })

// Adresse relative (chemin + query + hash) de l entrée précédente de l historique, ou null si
// elle est inconnue (navigateur sans API Navigation, autre origine, première entrée)
const lire_adresse_precedente = () =>
{
    const navigation = globalThis.navigation
    if (!navigation?.entries || !navigation.currentEntry)
        return null

    const entree = navigation.entries()[navigation.currentEntry.index - 1]
    if (!entree?.url)
        return null

    const url = new URL(entree.url)
    if (url.origin !== location.origin)
        return null
    return url.pathname + url.search + url.hash
}

export const initialiser_navigateur = () =>
{
    initialiser_sculpteur()

    rang_actuel = lire_rang()

    // Ajoute une garde de navigation ; renvoie la fonction qui la retire
    definir_variable_racine(`$add_navigation_guard`, (garde) => {
        gardes.add(garde)
        return () => gardes.delete(garde)
    })

    // remplacer : vrai pour remplacer l entrée actuelle de l historique au lieu d en ajouter une
    definir_variable_racine(`$navigate_to`, async (board, remplacer = false) => {
        if (board === null || board === undefined)
            return

        const url = new URL(String(board), location.origin)

        if (gardes.size && !await autoriser(url.origin === location.origin ? url.pathname + url.search + url.hash : url.href))
            return

        if (url.origin !== location.origin)
        {
            if (remplacer === true)
                location.replace(url.href)
            else
                location.href = url.href
            return
        }

        const nouvelle_url = url.pathname + url.search + url.hash
        const ancienne_url = location.pathname + location.search + location.hash

        if (nouvelle_url === ancienne_url)
            return

        if (remplacer !== true)
        {
            history.pushState({}, '', nouvelle_url)
            return
        }

        history.replaceState(history.state, '', nouvelle_url)

        // Le remplacement rend l entrée identique à la précédente (adresse /profil saisie depuis
        // /compte, puis remplacée par /compte…) : on revient plutôt à celle-ci, pour ne pas
        // laisser deux entrées de suite vers la même adresse
        if (lire_adresse_precedente() === nouvelle_url)
        {
            retour_vers_doublon = true
            history.back()
        }
    })

    // Correspondance de ~= pour les scripts : captures du motif ({ id : "42" }, {} sans
    // capture), ou null si le texte n y correspond pas
    definir_variable_racine(`$match`, (texte, motif) => correspondre_motif(texte, motif))

    definir_variable_racine(`$navigate_prev`, async () => {
        if (gardes.size)
        {
            if (!await autoriser(lire_adresse_precedente()))
                return
            deplacement_autorise = true
        }
        history.back()
    })

    definir_variable_racine(`$navigate_post`, async () => {
        if (gardes.size)
        {
            if (!await autoriser(null))
                return
            deplacement_autorise = true
        }
        history.forward()
    })

    definir_variable_racine(`$history`, (age = 0) => {
        return historique.at(-(age + 1)) ?? null
    })

    document.addEventListener('click', (e) => {
        const cible = e.target
        const lien = cible.closest('a')

        // Les liens d une zone externe (un éditeur de texte…) appartiennent à sa bibliothèque
        if (!lien || lien.closest('[data-avec-external]'))
            return

        e.target.blur()

        // Clic déjà pris en charge par un gestionnaire du modèle (onglet d'une page…)
        if (e.defaultPrevented)
            return
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0)
            return
        if (lien.hash && lien.pathname === location.pathname)
            return
        if (lien.target === '_blank')
            return
        if (lien.hasAttribute('download'))
            return
        if (lien.href.startsWith('mailto:'))
            return
        if (lien.href.startsWith('tel:'))
            return
        if (lien.origin !== location.origin)
            return

        e.preventDefault()

        const nouvelle_url = lien.pathname + lien.search + lien.hash
        const ancienne_url = location.pathname + location.search + location.hash

        if (nouvelle_url === ancienne_url)
            return

        if (!gardes.size)
        {
            history.pushState({}, '', nouvelle_url)
            return
        }

        autoriser(nouvelle_url).then(autorisee =>
        {
            if (autorisee)
                history.pushState({}, '', nouvelle_url)
        })
    })

    // Boutons précédent et suivant : l adresse a déjà changé. Avec des gardes, le déplacement
    // est annulé (retour à l entrée quittée), puis rejoué s ils l autorisent
    window.addEventListener('popstate', async () => {
        const rang   = lire_rang()
        const ecart  = rang - rang_actuel

        if (annulation_en_cours)
        {
            const terminer      = annulation_en_cours
            annulation_en_cours = null
            rang_actuel         = rang
            terminer()
            return
        }

        if (gardes.size && !deplacement_autorise && !retour_vers_doublon && ecart !== 0)
        {
            const adresse  = location.pathname + location.search + location.hash
            const annulee  = new Promise(resolve => { annulation_en_cours = resolve })
            history.go(-ecart)

            const [ autorisee ] = await Promise.all([ autoriser(adresse), annulee ])
            if (autorisee)
            {
                deplacement_autorise = true
                history.go(ecart)
            }
            return
        }

        deplacement_autorise = false
        rang_actuel          = rang

        if (charger_page?.(location.href, true) === true)
            return

        const remplacer = retour_vers_doublon
        retour_vers_doublon = false
        naviguer(location.href, remplacer)
    })

    // Chaque entrée ajoutée reçoit son rang ; une entrée remplacée garde le sien
    const push = history.pushState
    history.pushState = function (etat, ...reste)
    {
        const [ , adresse ] = reste
        if (charger_page?.(new URL(adresse ?? location.href, location.href).href, false) === true)
            return
        rang_actuel += 1
        push.call(this, avec_rang(etat, rang_actuel), ...reste)
        naviguer(location.href)
    }

    const replace = history.replaceState
    remplacer_etat = (etat, ...reste) => replace.call(history, avec_rang(etat, rang_actuel), ...reste)
    history.replaceState = function (etat, ...reste)
    {
        replace.call(this, avec_rang(etat, rang_actuel), ...reste)
        naviguer(location.href, true)
    }

    naviguer(location.href)
}

// remplacer : l entrée actuelle de l historique a été remplacée, et non ajoutée
const naviguer = (bord, remplacer = false) =>
{
    const lien = new URL(bord, location.origin)

    // La barre oblique finale est retirée sans nouvelle entrée : la navigation garde
    // sa nature (ajout ou remplacement)
    if (lien.pathname.length > 1 && lien.pathname.endsWith('/'))
    {
        lien.pathname = lien.pathname.replace(/\/+$/, '') || '/'
        remplacer_etat(history.state, '', lien.pathname + lien.search + lien.hash)
        naviguer(location.href, remplacer)
        return
    }

    const adresse = lien.pathname + lien.search + lien.hash

    if (remplacer && historique.length > 0)
        historique[historique.length - 1] = adresse
    else
        historique.push(adresse)

    initialiser_sculpteur()

    definir_variable_racine(`$path`, lien.pathname)
    definir_variable_racine(`$query`, Object.fromEntries(lien.searchParams))
    definir_variable_racine(`$hash`, lien.hash)

    console.log(`Navigation vers ${bord}`)
}

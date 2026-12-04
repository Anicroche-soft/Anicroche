import { definir_variable_racine, initialiser_sculpteur, enregistrer_nettoyage, observer_variable_racine } from './sculpteur.js'
import { creer_open_shared, clear_shared } from './tisserand.js'

// Chargée en premier par l'architecte, pour que la bannière de la console (nom et version du
// site) soit le premier affichage ; null en cas d'échec
export const charger_adn_app = async () =>
{
    try
    {
        const reponse = await fetch(`/systeme/app.adn`, {
            headers: {
                'X-AC-Composant': `true`
            }
        })

        if (!reponse.ok)
            throw new Error(`Echec du chargement de app.adn (statut : ${reponse.status})`)

        return await reponse.json()
    }
    catch (erreur)
    {
        console.error(erreur)
        return null
    }
}

const definir_variables_adn = (adn) =>
{
    if (!adn || typeof adn !== 'object' || Array.isArray(adn))
    {
        definir_variable_racine(`$app`, {})
        return
    }

    definir_variable_racine(`$app`, adn)
    Object.entries(adn).forEach(([cle, valeur]) => definir_variable_racine(`$${cle}`, valeur))
}

// $title et $description remplacent, tant qu'ils ne sont pas nuls, le name et la description
// d'app.adn ; $status ne sert qu'à la page construite par le serveur
const initialiser_entete = (config) =>
{
    definir_variable_racine(`$title`,       null)
    definir_variable_racine(`$description`, null)
    definir_variable_racine(`$status`,      null)

    const titre_defaut       = config?.name ?? document.title
    const description_defaut = config?.description ?? ``

    observer_variable_racine(`$title`, (titre) =>
    {
        document.title = titre ?? titre_defaut
    })

    observer_variable_racine(`$description`, (description) =>
    {
        let balise = document.head.querySelector(`meta[name="description"]`)
        if (!balise)
        {
            balise = document.createElement(`meta`)
            balise.setAttribute(`name`, `description`)
            document.head.append(balise)
        }
        balise.setAttribute(`content`, description ?? description_defaut)
    })
}

const _actions = {
    prior_requested: [],
    post_requested: []
}

// ─── Réponses gardées sur l'appareil ($search avec offline) ──────────────────

// Une base IndexedDB, une entrée par adresse et par profil (en-tête X-Profil, qui change la
// réponse) ; les autres en-têtes n'en changent pas le contenu
const BASE_REPONSES = 'avec-responses'
const MAGASIN       = 'responses'

const ouvrir_reponses = () => new Promise((resoudre) =>
{
    if (typeof indexedDB === 'undefined')
        return resoudre(null)
    const demande = indexedDB.open(BASE_REPONSES, 1)
    demande.onupgradeneeded = () => demande.result.createObjectStore(MAGASIN)
    demande.onsuccess = () => resoudre(demande.result)
    demande.onerror   = demande.onblocked = () => resoudre(null)
})

const operation_reponses = async (mode, agir) =>
{
    const base = await ouvrir_reponses()
    if (!base)
        return null
    return new Promise((resoudre) =>
    {
        const transaction = base.transaction(MAGASIN, mode)
        const demande     = agir(transaction.objectStore(MAGASIN))
        transaction.oncomplete = () => { base.close(); resoudre(demande?.result ?? null) }
        transaction.onerror    = transaction.onabort = () => { base.close(); resoudre(null) }
    })
}

const clef_reponse  = (options) => JSON.stringify([ String(options.url), options.headers?.['X-Profil'] ?? null ])
const lire_reponse   = (clef)         => operation_reponses('readonly',  magasin => magasin.get(clef))
const garder_reponse = (clef, donnee) => operation_reponses('readwrite', magasin => magasin.put(donnee, clef))
const vider_reponses = ()             => operation_reponses('readwrite', magasin => magasin.clear())

const executer_actions_http = async (cas, option, contexte = undefined) =>
{
    const actions = _actions[cas]
    if (!Array.isArray(actions) || actions.length === 0)
        return option

    for (const action of [...actions])
    {
        const retour = await action(option, contexte)
        if (retour && typeof retour === 'object' && !Array.isArray(retour))
            Object.assign(option, retour)
    }

    return option
}

// adn : la configuration déjà chargée par charger_adn_app, sinon chargée ici
export const initialiser_heraut = async (adn_charge) =>
{
    initialiser_sculpteur()

    definir_variable_racine(`$add_action`, (cas, fn) =>
    {
        if (!Array.isArray(_actions[cas]))
            throw new Error(`Cas d'action invalide : ${cas}`)
        if (typeof fn !== 'function')
            throw new Error(`Action invalide pour ${cas}`)

        _actions[cas].push(fn)

        const nettoyage = () =>
        {
            const actions = _actions[cas]
            const index = actions.indexOf(fn)
            if (index !== -1)
                actions.splice(index, 1)
        }

        enregistrer_nettoyage(nettoyage)
        return nettoyage
    })

    const adn = adn_charge === undefined ? await charger_adn_app() : adn_charge
    definir_variables_adn(adn)
    initialiser_entete(adn?.config)
    const api_url = adn?.api_url || `http://localhost:5030`

    const construire_url_api = (resource, params) =>
    {
        let base = api_url.endsWith(`/`) ? api_url : `${api_url}/`
        
        // Remplacer localhost par le hostname de la page actuelle
        if (base.includes('localhost')) {
            base = base.replace('localhost', window.location.hostname)
        }
        
        const url = new URL(String(resource), base)

        if (params)
            Object.entries(params).forEach(([cle, valeur]) => url.searchParams.set(cle, valeur))

        return url
    }

    definir_variable_racine(`$open_shared`, creer_open_shared(construire_url_api))
    definir_variable_racine(`$clear_offline`, async () =>
    {
        await Promise.all([ clear_shared(), vider_reponses() ])
    })

    // Une requête qui n'atteint pas l'API (hors connexion) donne une erreur de code 0 ; avec
    // offline, un GET réussi est gardé sur l'appareil, et sa copie reprise sans réseau
    const requeter = async (options, offline = false) =>
    {
        await executer_actions_http('prior_requested', options)

        const clef = offline ? clef_reponse(options) : null
        let data
        try
        {
            const reponse = await fetch(options.url, {
                method: options.method,
                credentials: 'include',
                headers: options.headers,
                body: options.body
            })
            data = await reponse.json()
        }
        catch (erreur)
        {
            if (!(erreur instanceof TypeError))
                throw erreur
            const copie = clef ? await lire_reponse(clef) : null
            data = copie ? { ...copie, offline: true } : { code: 0, error: `Hors connexion`, data: null, offline: true }
        }

        if (clef && !data.offline && !data.error)
            await garder_reponse(clef, data)
        await executer_actions_http('post_requested', data, options)
        return data
    }

    definir_variable_racine(`$create`, (resource, genes) => requeter({
        url: construire_url_api(resource),
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(genes)
    }))

    definir_variable_racine(`$search`, (resource, params, reglages = {}) => requeter({
        url: construire_url_api(resource, params),
        method: 'GET',
        headers: {},
        body: undefined
    }, reglages?.offline === true))

    definir_variable_racine(`$update`, (resource, genes, params) => requeter({
        url: construire_url_api(resource, params),
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(genes)
    }))

    // Un corps n est envoyé que s il est donné (confirmation par clef, par exemple)
    definir_variable_racine(`$delete`, (resource, params, genes) => requeter({
        url: construire_url_api(resource, params),
        method: 'DELETE',
        headers: genes === undefined ? {} : { 'Content-Type': 'application/json' },
        body: genes === undefined ? undefined : JSON.stringify(genes)
    }))
}

export const charger_modele = async (nom, connus = []) =>
{
    try
    {
        const reponse = await fetch(`/systeme/modeles/${nom}.avec`, {
            headers: {
                'X-AC-Composant': `true`,
                'X-AC-Connus': connus.join(',')
            }
        })
        if (!reponse.ok)
        {
            throw new Error(`Echec du chargement du modèle « ${nom} » (statut : ${reponse.status})`)
        }
        const modele = await reponse.json()
        console.log(`Modèle « ${nom} » chargé avec succès`)
        return modele
    }
    catch (erreur)
    {
        console.error(erreur)
        return null
    }
}

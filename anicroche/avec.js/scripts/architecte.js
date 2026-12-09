import {initialiser_navigateur, definir_chargement_page} from './navigateur.js'
import {initialiser_heraut, charger_adn_app} from './heraut.js'
import {initialiser_batisseur} from './batisseur.js'
import {lire_variable_racine} from './sculpteur.js'

/**
 * Enregistrement du Service Worker
 * Permet le caching et le mode hors-ligne
 */
const SCRIPT_SERVICE_WORKER = '/systeme/scripts/service-worker.js'

// Un service worker resté d'un ancien contenu du domaine (autre script ou autre portée)
// servirait d'anciennes pages : il est désinscrit, et la page rechargée s'il la contrôlait. Le
// nôtre couvre tout le site (portée /, permise par l'en-tête Service-Worker-Allowed)
const desinscrire_service_workers_etrangers = async () =>
{
    const attendu         = new URL(SCRIPT_SERVICE_WORKER, location.origin).href
    const portee          = new URL('/', location.origin).href
    const inscriptions    = await navigator.serviceWorker.getRegistrations()
    let controle_etranger = false

    for (const inscription of inscriptions)
    {
        const travailleur = inscription.active ?? inscription.waiting ?? inscription.installing
        if (travailleur?.scriptURL === attendu && inscription.scope === portee)
            continue
        console.log(`✗ Service worker étranger désinscrit : ${travailleur?.scriptURL} (${inscription.scope})`)
        if (navigator.serviceWorker.controller
         && navigator.serviceWorker.controller.scriptURL === travailleur?.scriptURL)
            controle_etranger = true
        await inscription.unregister()
    }

    // Un seul rechargement : la page suivante ne passe plus par le service worker désinscrit
    if (controle_etranger && !sessionStorage.getItem('avec-sw-nettoye'))
    {
        sessionStorage.setItem('avec-sw-nettoye', '1')
        location.reload()
    }
}

// ─── Mises à jour du site ─────────────────────────────────────────────────────
// Une nouvelle version du service worker attend (voir service-worker.js) : la page garde sa
// version jusqu'à la navigation suivante, qui active la nouvelle puis charge la page à nouveau,
// toute entière de la nouvelle version, au lieu de mêler les fichiers des deux

// Service worker installé qui attend d'être activé
let en_attente = null

// La page n'est plus de la version du service worker qui la contrôle (activé par un autre
// onglet) : la navigation suivante la charge à nouveau
let perimee = false

let controleur = null

const suivre_installation = (travailleur) =>
{
    const noter = () =>
    {
        // Sans contrôleur, c'est la première installation : rien à remplacer
        if (travailleur.state === 'installed' && navigator.serviceWorker.controller)
        {
            en_attente = travailleur
            console.log('✓ Mise à jour du site prête, appliquée à la prochaine navigation')
        }
        else if (travailleur.state !== 'installed' && en_attente === travailleur)
            en_attente = null
    }
    noter()
    travailleur.addEventListener('statechange', noter)
}

// Active la version en attente, puis appelle charger une fois qu'elle contrôle la page
// (ou au bout de trois secondes, si elle ne répond pas)
const activer_mise_a_jour = (charger) =>
{
    let fait = false
    const une_fois = () =>
    {
        if (fait)
            return
        fait = true
        charger()
    }
    navigator.serviceWorker.addEventListener('controllerchange', une_fois, { once: true })
    setTimeout(une_fois, 3000)
    en_attente.postMessage({ type: 'activer' })
}

// Appelée par le navigateur avant chaque navigation (voir definir_chargement_page)
const charger_mise_a_jour = (adresse, sur_place) =>
{
    if (!en_attente && !perimee)
        return false
    const charger = () => sur_place ? location.reload() : location.assign(adresse)
    if (en_attente)
        activer_mise_a_jour(charger)
    else
        charger()
    return true
}

const enregistrer_service_worker = async () => {
    if ('serviceWorker' in navigator) {
        try {
            await desinscrire_service_workers_etrangers()
            const registration = await navigator.serviceWorker.register(SCRIPT_SERVICE_WORKER, { scope: '/' })
            console.log('✓ Service Worker enregistré')

            controleur = navigator.serviceWorker.controller
            navigator.serviceWorker.addEventListener('controllerchange', () =>
            {
                if (controleur)
                    perimee = true
                controleur = navigator.serviceWorker.controller
            })

            // Écouter les mises à jour disponibles
            if (registration.waiting)
                suivre_installation(registration.waiting)
            if (registration.installing)
                suivre_installation(registration.installing)
            registration.addEventListener('updatefound', () => {
                if (registration.installing)
                    suivre_installation(registration.installing)
            })

            // Application installée : elle reste souvent ouverte en arrière-plan, sans navigation
            // qui ferait vérifier le service worker. Elle le vérifie quand elle revient à l'écran
            document.addEventListener('visibilitychange', () =>
            {
                if (document.visibilityState === 'visible')
                    registration.update().catch(() => {})
            })

            definir_chargement_page(charger_mise_a_jour)

            // Une version attendait déjà (installée lors d'une visite précédente) : elle est
            // activée avant de construire la page, qui est chargée à nouveau
            if (en_attente && !sessionStorage.getItem('avec-mise-a-jour'))
            {
                sessionStorage.setItem('avec-mise-a-jour', '1')
                const avant = navigator.serviceWorker.controller
                await new Promise(resolve => activer_mise_a_jour(() =>
                {
                    if (navigator.serviceWorker.controller !== avant)
                        location.reload()
                    else
                        resolve()
                }))
            }
            sessionStorage.removeItem('avec-mise-a-jour')
        } catch (err) {
            console.error('✗ Enregistrement Service Worker échoué:', err)
        }
    }
}

// Bannière de la console, avec le nom et la version complète du site s'ils sont connus
const afficher_banniere = (adn) =>
{
    const details = [adn?.config?.name, adn?.app_version].filter(Boolean).join(` `)
    console.log(`\
╔══════╗
║ AVEC ║${details ? ` ${details}` : ``}
╚══════╝`)
}

// Application installée (manifeste : launch_handler focus-existing) : un lien du site ouvert
// ailleurs arrive dans sa fenêtre déjà ouverte, qui y navigue sans se recharger ; sur la même
// page, seul le fragment change (hashchange)
const recevoir_liens = () =>
{
    window.launchQueue?.setConsumer(({ targetURL }) =>
    {
        if (!targetURL)
            return
        const adresse = new URL(targetURL)
        if (adresse.origin !== location.origin)
            return
        if (adresse.pathname === location.pathname && adresse.search === location.search)
            location.hash = adresse.hash
        else
            lire_variable_racine(`$navigate_to`)?.(adresse.pathname + adresse.search + adresse.hash)
    })
}

// La configuration est chargée avant tout le reste : la bannière est le premier affichage
const initialiser = async () => {
    const adn = await charger_adn_app()
    afficher_banniere(adn)
    await enregistrer_service_worker()
    initialiser_navigateur()
    await initialiser_heraut(adn)
    initialiser_batisseur()
    recevoir_liens()
}

document.addEventListener("DOMContentLoaded", initialiser)

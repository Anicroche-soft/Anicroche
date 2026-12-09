/**
 * Service Worker pour Anicroche
 * Gère le caching et le mode hors-ligne
 */

// Insérée par le serveur (composants.js) : version du site, `version` de `config` dans app.adn
const VERSION = '__VERSION__'
const CACHE_ASSETS = `${VERSION}-assets`

const ASSETS_A_CACHER = [
    '/',
    '/systeme/scripts/architecte.js',
    '/systeme/scripts/navigateur.js',
    '/systeme/scripts/heraut.js',
    '/systeme/scripts/batisseur.js',
    '/systeme/scripts/augure.js',
    '/systeme/scripts/decorateur.js',
    '/systeme/scripts/sculpteur.js',
    '/systeme/scripts/scribe.js',
    '/systeme/scripts/tisserand.js',
    '/systeme/images/favicon.svg',
    '/systeme/images/favicon.ico',
    '/systeme/app.webmanifest'
]

/**
 * Installation du Service Worker
 * Pré-cache les assets essentiels, demandés au serveur sans passer par le cache HTTP
 *
 * Une nouvelle version ne prend pas la place de l'ancienne d'elle-même : une page ouverte
 * garderait ses fichiers déjà chargés, en recevrait d'autres de la nouvelle version (modèles,
 * app.adn…) et mêlerait les deux. Elle attend que la page la demande (message `activer`,
 * envoyé par l'architecte à la navigation suivante, juste avant de charger la page à nouveau)
 */
self.addEventListener('install', event => {
    console.log(`[SW] Installation (${VERSION})`)

    event.waitUntil(
        caches.open(CACHE_ASSETS)
            .then(cache => {
                console.log(`[SW] Caching ${ASSETS_A_CACHER.length} assets`)
                return cache.addAll(ASSETS_A_CACHER.map(adresse => new Request(adresse, { cache: 'reload' })))
            })
            .catch(err => console.error('[SW] Installation échouée:', err))
    )
})

self.addEventListener('message', event => {
    if (event.data?.type === 'activer')
        self.skipWaiting()
})

/**
 * Activation du Service Worker
 * Nettoie les anciens caches
 */
self.addEventListener('activate', event => {
    console.log('[SW] Activation')
    
    event.waitUntil(
        caches.keys().then(names => {
            return Promise.all(
                names
                    .filter(name => {
                        const isOld = name !== CACHE_ASSETS
                        if (isOld) console.log(`[SW] Suppression du cache: ${name}`)
                        return isOld
                    })
                    .map(name => caches.delete(name))
            )
        }).then(() => {
            console.log('[SW] Prise de contrôle des clients')
            return self.clients.claim()
        })
    )
})

/**
 * Stratégie de fetch
 * - Autres origines (dont l'API) : jamais interceptées ni mises en cache
 * - Pages (navigations) : réseau d'abord, jamais mises en cache ; hors ligne, la page '/' du cache
 * - Assets: cache-first (cache d'abord, réseau en fallback)
 */
self.addEventListener('fetch', event => {
    const { request } = event
    const url = new URL(request.url)

    // Ignorer les requêtes non-GET
    if (request.method !== 'GET') {
        return
    }

    // Ignorer les requêtes vers une autre origine (l'API notamment) :
    // leurs réponses dépendent de la session et ne doivent pas être mises en cache
    if (url.origin !== self.location.origin) {
        return
    }

    // Pages : réseau d'abord, jamais mises en cache. Le serveur peut renvoyer une page
    // construite pour cette adresse : une copie gardée finirait par être périmée.
    // Hors ligne, la page de l'application mise en cache à l'installation prend le relais
    if (request.mode === 'navigate') {
        event.respondWith(
            fetch(request).catch(() => caches.match('/'))
        )
        return
    }

    // Static assets: cache-first strategy
    event.respondWith(
        caches.match(request)
            .then(response => {
                if (response) {
                    return response
                }
                // Sans le cache HTTP, qui pourrait garder un fichier d'une version précédente
                return fetch(request, { cache: 'no-cache' })
                    .then(response => {
                        // Cacher les réponses réussies
                        if (response.ok && request.method === 'GET') {
                            const clonedResponse = response.clone()
                            caches.open(CACHE_ASSETS).then(cache => {
                                cache.put(request, clonedResponse)
                            })
                        }
                        return response
                    })
            })
            .catch(() => {
                // Page de fallback si offline et pas en cache
                return caches.match('/')
            })
    )
})

import http                  from "http"
import { randomUUID }        from "crypto"
import { WebSocketServer }   from "ws"
import { lire_ip, regrouper_ip } from "./limiteur.js"
import { correspondre_chemin }   from "./chemins.js"

// ─── Prises et salons ─────────────────────────────────────────────────────────

const prises  = new Set()
const salons  = new Map()

const OUVERTE = 1

const vers_message = (donnees) =>
    donnees instanceof Uint8Array || typeof donnees === 'string' ? donnees : JSON.stringify(donnees)

const quitter_salon = (prise, salon) =>
{
    const membres = salons.get(salon)
    if (!membres)
        return
    membres.delete(prise)
    if (!membres.size)
        salons.delete(salon)
}

// Une prise existe dès l'ouverture demandée : la fonction open peut déjà rejoindre un salon et
// envoyer des messages, gardés jusqu'à l'établissement de la connexion
export const creer_prise = (params, request, context) =>
{
    let ws           = null
    let vivante      = true
    let fermeture    = null
    const en_attente = []
    const rooms      = new Set()

    const prise = {
        id      : randomUUID(),
        params,
        request,
        context,
        rooms,

        send : (donnees) =>
        {
            const message = vers_message(donnees)
            if (ws?.readyState === OUVERTE)
                ws.send(message)
            else if (!ws && !fermeture)
                en_attente.push(message)
        },

        close : (code = 1000, raison = '') =>
        {
            if (ws)
                ws.close(code, raison)
            else
                fermeture ??= { code, raison }
        },

        join : (salon) =>
        {
            rooms.add(salon)
            if (!salons.has(salon))
                salons.set(salon, new Set())
            salons.get(salon).add(prise)
        },

        leave : (salon) =>
        {
            rooms.delete(salon)
            quitter_salon(prise, salon)
        }
    }

    // Réservé au standardiste
    Object.defineProperties(prise, {
        attacher : { value: (socket) =>
        {
            ws = socket
            prises.add(prise)
            socket.on('pong', () => { vivante = true })
            for (const message of en_attente.splice(0))
                socket.send(message)
            if (fermeture)
                socket.close(fermeture.code, fermeture.raison)
        } },
        battre : { value: () =>
        {
            if (!vivante)
                return ws.terminate()
            vivante = false
            ws.ping()
        } },
        retirer : { value: () =>
        {
            prises.delete(prise)
            for (const salon of rooms)
                quitter_salon(prise, salon)
            rooms.clear()
        } }
    })

    return prise
}

// Fonctions disponibles dans tous les scripts
export const fonctions_sockets = {
    $sockets : (salon = null) =>
        [ ...(salon === null ? prises : salons.get(salon) ?? []) ],

    $broadcast : (salon, donnees, sauf = null) =>
    {
        const message = vers_message(donnees)
        let nombre    = 0
        for (const prise of salons.get(salon) ?? [])
            if (prise !== sauf)
            {
                prise.send(message)
                nombre++
            }
        return nombre
    },

    $close_sockets : (filtre, code = 1008, raison = '') =>
    {
        const fermees = [ ...prises ].filter(prise => filtre(prise))
        for (const prise of fermees)
            prise.close(code, raison)
        return fermees.length
    }
}

// ─── Poignée de main ──────────────────────────────────────────────────────────

const refuser = (socket, statut, message) =>
{
    if (socket.destroyed)
        return
    const corps = JSON.stringify({ code: statut, error: message, data: {} })
    const lignes = [
        `HTTP/1.1 ${statut} ${http.STATUS_CODES[statut] ?? ''}`,
        'Content-Type: application/json; charset=utf-8',
        `Content-Length: ${Buffer.byteLength(corps)}`,
        'Connection: close'
    ]
    socket.end(`${lignes.join('\r\n')}\r\n\r\n${corps}`)
}

// Longueur maximale de la raison d'une fermeture, en octets
const RAISON_MAX = 123

const tronquer_raison = (raison) =>
{
    let resultat = ''
    for (const caractere of String(raison ?? ''))
    {
        if (Buffer.byteLength(resultat + caractere) > RAISON_MAX)
            break
        resultat += caractere
    }
    return resultat
}

// Un navigateur ne lit pas le statut d'une réponse qui refuse une WebSocket (il ne voit qu'un
// échec, comme une coupure) : la connexion est acceptée puis fermée aussitôt, avec le code
// 4000 + statut et le message pour raison
const refuser_ouverte = (wss, req, socket, tete, statut, message) =>
{
    if (socket.destroyed)
        return
    wss.handleUpgrade(req, socket, tete, (ws) => ws.close(4000 + statut, tronquer_raison(message)))
}

// entrees : [{ chemin, compile, accueillir(req, params) }], accueillir renvoyant
// { refus: { statut, message } } ou { prise, entetes, recevoir(message), fermer(code) }
export const brancher_sockets = (serveur, entrees, limiter, options) =>
{
    const wss         = new WebSocketServer({ noServer: true, maxPayload: options.taille_message })
    const supplements = new WeakMap()
    const par_ip      = new Map()

    wss.on('headers', (entetes, req) => entetes.push(...(supplements.get(req) ?? [])))

    setInterval(() =>
    {
        for (const prise of prises)
            prise.battre()
    }, options.ping).unref()

    serveur.on('upgrade', async (req, socket, tete) =>
    {
        socket.on('error', () => socket.destroy())

        const url   = req.url.split('?')[0]
        let params  = null
        const entree = entrees.find(entree => (params = correspondre_chemin(entree.compile, url)))
        if (!entree || String(req.headers.upgrade ?? '').toLowerCase() !== 'websocket')
            return refuser(socket, 404, 'Route introuvable')

        const attente = limiter(req, entree)
        if (attente)
            return refuser_ouverte(wss, req, socket, tete, 429, 'Trop de requêtes')

        // La place est prise avant open, qui est asynchrone
        const groupe = regrouper_ip(lire_ip(req))
        if ((par_ip.get(groupe) ?? 0) >= options.connexions_par_ip)
            return refuser_ouverte(wss, req, socket, tete, 429, 'Trop de connexions')
        par_ip.set(groupe, (par_ip.get(groupe) ?? 0) + 1)
        const liberer = () =>
        {
            const reste = par_ip.get(groupe) - 1
            if (reste > 0)
                par_ip.set(groupe, reste)
            else
                par_ip.delete(groupe)
        }

        const accueil = await entree.accueillir(req, params)
        if (accueil.refus)
        {
            liberer()
            return refuser_ouverte(wss, req, socket, tete, accueil.refus.statut, accueil.refus.message)
        }
        if (socket.destroyed)
        {
            liberer()
            await accueil.fermer(1006)
            accueil.prise.retirer()
            return
        }

        supplements.set(req, accueil.entetes)
        wss.handleUpgrade(req, socket, tete, (ws) =>
        {
            const { prise, recevoir, fermer } = accueil
            prise.attacher(ws)

            // Les messages d'une prise sont traités l'un après l'autre, dans leur ordre d'arrivée
            let file = Promise.resolve()
            ws.on('message', (donnees, binaire) =>
            {
                const message = binaire ? donnees : donnees.toString()
                file = file.then(() => recevoir(message))
            })

            ws.on('close', (code) =>
            {
                liberer()
                file = file.then(() => fermer(code)).finally(() => prise.retirer())
            })
        })
    })
}

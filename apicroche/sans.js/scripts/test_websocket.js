// Test provisoire des WebSockets derrière le mandataire (HAProxy) : /test-websocket accepte
// des connexions que le serveur ne relance jamais, pour mesurer au bout de combien de temps le
// mandataire coupe une connexion inactive ; un message « ping » du client reçoit « pong »
import { WebSocketServer } from "ws"

const CHEMIN          = '/test-websocket'
const MAX_CONNEXIONS  = 20
const DUREE_MAXIMALE  = 2 * 60 * 60 * 1000

const serveur_ws = new WebSocketServer({ noServer: true, maxPayload: 1024 })

export const brancher_test_websocket = (serveur) =>
{
    serveur.on('upgrade', (req, socket, tete) =>
    {
        if (req.url.split('?')[0] !== CHEMIN || serveur_ws.clients.size >= MAX_CONNEXIONS)
        {
            socket.end('HTTP/1.1 404 Not Found\r\n\r\n')
            return
        }

        serveur_ws.handleUpgrade(req, socket, tete, (ws) =>
        {
            const debut = Date.now()
            const arret = setTimeout(() => ws.close(4000, 'Durée maximale du test atteinte'), DUREE_MAXIMALE)

            ws.send(JSON.stringify({
                type          : 'accueil',
                mandataire    : !!req.headers['x-forwarded-for'],
                protocole     : req.headers['x-forwarded-proto'] ?? null,
                compression   : !!req.headers['sec-websocket-extensions']
            }))

            ws.on('message', (message) =>
            {
                if (String(message) === 'ping')
                    ws.send('pong')
            })

            ws.on('close', (code) =>
            {
                clearTimeout(arret)
                console.log(`  WS   test fermé après ${Math.round((Date.now() - debut) / 1000)} s (code ${code})`)
            })
        })
    })
}

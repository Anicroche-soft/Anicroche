// Documents partagés de l'API (champs shared de sans.js) : ouverture par y-websocket, trame
// liée au document, annulation des seules modifications locales, présence des autres
// (awareness). Les dépendances ne sont chargées qu'à la première ouverture

import { enregistrer_nettoyage } from './sculpteur.js'

// Fermetures envoyées par l'API : le document ne se rouvre pas de lui-même
const FERMETURES_DEFINITIVES = {
    4409 : 'closed',
    4413 : 'too_large'
}

let dependances = null

const charger_dependances = () => dependances ??= Promise.all([
    import('yjs'),
    import('y-websocket'),
    import('trame')
]).then(([ Y, { WebsocketProvider }, { create_trame } ]) => ({ Y, WebsocketProvider, create_trame }))

// construire_url : adresse de l'API d'une ressource (celle des requêtes, voir heraut.js)
export const creer_open_shared = (construire_url) => (ressource, options = {}) =>
{
    if (!options.schema)
        throw new Error(`$open_shared : schéma attendu (options.schema)`)

    // Le nettoyage s'enregistre pendant l'exécution du script du modèle, avant toute attente
    const ouverture = { document: null, abandonne: false }
    enregistrer_nettoyage(() =>
    {
        ouverture.abandonne = true
        ouverture.document?.close()
    })

    return ouvrir(construire_url, ressource, options, ouverture)
}

const ouvrir = async (construire_url, ressource, options, ouverture) =>
{
    // Une préparation (créer la ligne du document…) passe avant la connexion ; l appel à
    // $open_shared reste synchrone, ce qui rattache sa fermeture au bon modèle
    if (options.prepare && await options.prepare() === false)
        return null
    if (ouverture.abandonne)
        return null

    const { Y, WebsocketProvider, create_trame } = await charger_dependances()

    // y-websocket ajoute le nom de la « salle » à l'adresse : c'est le dernier segment
    const adresse = construire_url(ressource)
    adresse.protocol = adresse.protocol === 'https:' ? 'wss:' : 'ws:'
    const segments = adresse.pathname.split('/')
    const salle    = segments.pop()
    const base     = `${adresse.origin}${segments.join('/')}`

    const trame = create_trame(Y, options.schema)
    const doc   = new Y.Doc()
    const params = Object.fromEntries(Object.entries({ version: trame.version, ...options.params })
        .filter(([ , valeur ]) => valeur !== undefined && valeur !== null)
        .map(([ clef, valeur ]) => [ clef, String(valeur) ]))
    const fournisseur = new WebsocketProvider(base, salle, doc, { params })

    const annulation = new Y.UndoManager([ doc.getMap('nodes') ], { captureTimeout: 500 })

    const document = {
        doc,
        trame,
        provider     : fournisseur,
        awareness    : fournisseur.awareness,
        undo_manager : annulation,
        status       : 'connecting',
        synced       : false,
        closed       : null,

        resolve : ()          => trame.resolve(doc),
        to_json : ()          => trame.to_json(doc),
        add     : (noeud)     => trame.add(doc, noeud),
        move    : (...args)   => trame.move(doc, ...args),
        remove  : (id)        => trame.remove(doc, id),

        undo     : () => annulation.undo(),
        redo     : () => annulation.redo(),
        can_undo : () => annulation.canUndo(),
        can_redo : () => annulation.canRedo(),

        // Origine d'un autre outil dont les modifications s'annulent aussi (y-prosemirror…)
        track_origin : (origine) => annulation.addTrackedOrigin(origine),

        set_presence : (champs) =>
        {
            for (const [ clef, valeur ] of Object.entries(champs ?? {}))
                fournisseur.awareness.setLocalStateField(clef, valeur)
        },
        presence : () => [ ...fournisseur.awareness.getStates() ]
            .filter(([ client ]) => client !== doc.clientID)
            .map(([ client, etat ]) => ({ client, ...etat })),

        close : () =>
        {
            if (document.status === 'closed')
                return
            document.status = 'closed'
            annulation.destroy()
            fournisseur.destroy()
            doc.destroy()
            signaler()
        }
    }

    // Les modifications arrivent par rafales : une notification par image au plus
    let prevu = false
    const signaler = () =>
    {
        if (prevu)
            return
        prevu = true
        requestAnimationFrame(() =>
        {
            prevu = false
            options.on_change?.(document)
        })
    }

    doc.on('update', signaler)
    fournisseur.awareness.on('change', signaler)
    annulation.on('stack-item-added', signaler)
    annulation.on('stack-item-popped', signaler)

    fournisseur.on('status', ({ status }) =>
    {
        if (document.status === 'closed')
            return
        document.status = status
        signaler()
    })
    fournisseur.on('sync', (synchronise) =>
    {
        document.synced = synchronise
        signaler()
    })
    fournisseur.on('connection-close', (evenement) =>
    {
        const raison = FERMETURES_DEFINITIVES[evenement?.code]
        if (!raison)
            return
        document.closed = raison
        fournisseur.disconnect()
        document.status = 'disconnected'
        signaler()
    })

    if (options.presence)
        document.set_presence(options.presence)

    // Fermé avec le modèle qui l'a ouvert, même pendant le chargement
    ouverture.document = document
    if (ouverture.abandonne)
        document.close()
    return document
}

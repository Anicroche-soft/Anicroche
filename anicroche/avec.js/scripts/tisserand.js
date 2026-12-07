// Documents partagés de l'API (champs shared de sans.js) : ouverture par y-websocket, trame
// liée au document, annulation des seules modifications locales, présence des autres
// (awareness), et copie locale (y-indexeddb) pour le travail hors connexion. Les dépendances
// ne sont chargées qu'à la première ouverture

import { enregistrer_nettoyage } from './sculpteur.js'

// Fermetures envoyées par l'API : le document ne se rouvre pas de lui-même
const FERMETURES_DEFINITIVES = {
    4410 : 'closed',
    4413 : 'too_large'
}

// Une ouverture refusée est fermée par l'API avec le code 4000 + statut. Un refus 4xx est
// définitif, sauf 408 et 429 qui, comme un 5xx, laissent y-websocket réessayer
const fermeture_definitive = (evenement) =>
{
    const code = evenement?.code
    if (FERMETURES_DEFINITIVES[code])
        return { closed: FERMETURES_DEFINITIVES[code], refusal: null }
    if (code >= 4400 && code < 4500 && code !== 4408 && code !== 4429)
        return { closed: 'refused', refusal: { status: code - 4000, message: evenement.reason ?? '' } }
    return null
}

// Copies locales : une base IndexedDB par document, nommée d'après sa ressource, et notée dans
// le localStorage pour les navigateurs qui ne savent pas lister leurs bases
const PREFIXE_LOCAL  = 'avec-shared:'
const REGISTRE_LOCAL = 'avec-shared'

// Attente de l'instance du serveur avant d'afficher la copie locale (hors connexion)
const DELAI_SONDE = 1500

let dependances = null

// Demande à l'API de prévenir quand tout ce qui a été envoyé est enregistré, et sa réponse ;
// annonce de l'API sur ce qui change autour du document (voir on_notify)
const MESSAGE_ENREGISTRE = 100
const MESSAGE_ANNONCE    = 101

const charger_dependances = () => dependances ??= Promise.all([
    import('yjs'),
    import('y-websocket'),
    import('trame'),
    import('lib0/encoding'),
    import('lib0/decoding')
]).then(([ Y, { WebsocketProvider }, { create_trame }, encoding, decoding ]) => ({ Y, WebsocketProvider, create_trame, encoding, decoding }))

const lire_registre = () =>
{
    try
    {
        return new Set(JSON.parse(localStorage.getItem(REGISTRE_LOCAL) ?? '[]'))
    }
    catch
    {
        return new Set()
    }
}

const noter_copie = (nom) =>
{
    const noms = lire_registre()
    noms.add(nom)
    localStorage.setItem(REGISTRE_LOCAL, JSON.stringify([ ...noms ]))
}

const supprimer_base = (nom) => new Promise((resoudre) =>
{
    const demande = indexedDB.deleteDatabase(nom)
    demande.onsuccess = demande.onerror = demande.onblocked = () => resoudre()
})

// Efface toutes les copies locales (voir $clear_offline de heraut.js)
export const clear_shared = async () =>
{
    if (typeof indexedDB === 'undefined')
        return
    const noms = lire_registre()
    if (indexedDB.databases)
        for (const base of await indexedDB.databases())
            if (base.name?.startsWith(PREFIXE_LOCAL))
                noms.add(base.name)
    await Promise.all([ ...noms ].map(supprimer_base))
    localStorage.removeItem(REGISTRE_LOCAL)
}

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

// Copie locale d'un document, lue à part : { instance, etat } ou null
const lire_copie_locale = async (Y, trame, nom) =>
{
    const { IndexeddbPersistence } = await import('y-indexeddb')
    const doc     = new Y.Doc()
    const lecture = new IndexeddbPersistence(nom, doc)
    await lecture.whenSynced
    const instance = trame.instance(doc)
    const etat     = instance ? Y.encodeStateAsUpdate(doc) : null
    await lecture.destroy()
    doc.destroy()
    return instance ? { instance, etat } : null
}

const ouvrir = async (construire_url, ressource, options, ouverture) =>
{
    // Une préparation (créer la ligne du document…) passe avant la connexion ; l appel à
    // $open_shared reste synchrone, ce qui rattache sa fermeture au bon modèle
    if (options.prepare && await options.prepare() === false)
        return null
    if (ouverture.abandonne)
        return null

    const { Y, WebsocketProvider, create_trame, encoding, decoding } = await charger_dependances()

    // y-websocket ajoute le nom de la « salle » à l'adresse : c'est le dernier segment
    const situer = (ressource) =>
    {
        const adresse = construire_url(ressource)
        adresse.protocol = adresse.protocol === 'https:' ? 'wss:' : 'ws:'
        const segments = adresse.pathname.split('/')
        const salle    = segments.pop()
        return { adresse, salle, base: `${adresse.origin}${segments.join('/')}` }
    }
    const { adresse, salle, base } = situer(ressource)

    const trame  = create_trame(Y, options.schema)
    const params = Object.fromEntries(Object.entries({ version: trame.version, ...options.params })
        .filter(([ , valeur ]) => valeur !== undefined && valeur !== null)
        .map(([ clef, valeur ]) => [ clef, String(valeur) ]))

    const hors_ligne = options.offline === true && typeof indexedDB !== 'undefined'
    const nom_local  = `${PREFIXE_LOCAL}${options.offline_key ?? adresse.pathname}`
    const copie      = hors_ligne ? await lire_copie_locale(Y, trame, nom_local) : null
    if (ouverture.abandonne)
        return null

    // Avec une copie locale, la connexion attend que l'instance du serveur soit connue
    const doc         = new Y.Doc()
    const fournisseur = new WebsocketProvider(base, salle, doc, { params, connect: !copie })
    const annulation  = new Y.UndoManager([ doc.getMap('nodes') ], { captureTimeout: 500 })

    // Le gestionnaire d annulation est celui du document entier : un outil qui le reçoit
    // (yUndoPlugin de y-prosemirror le détruit avec son éditeur) ne doit pas l arrêter. Seule la
    // fermeture du document le détruit
    const detruire_annulation = annulation.destroy.bind(annulation)
    annulation.destroy = () => {}
    let persistance   = null
    let sonde         = null

    const document = {
        doc,
        trame,
        provider     : fournisseur,
        awareness    : fournisseur.awareness,
        undo_manager : annulation,
        status       : 'connecting',
        synced       : false,
        saved        : true,
        ready        : false,
        closed       : null,
        refusal      : null,

        resolve : ()          => trame.resolve(doc),
        to_json : ()          => trame.to_json(doc),
        add     : (noeud)     => trame.add(doc, noeud),
        move    : (...args)   => trame.move(doc, ...args),
        remove  : (id)        => trame.remove(doc, id),

        list_insert : (...args) => trame.list_insert(doc, ...args),
        list_update : (...args) => trame.list_update(doc, ...args),
        list_remove : (...args) => trame.list_remove(doc, ...args),
        list_move   : (...args) => trame.list_move(doc, ...args),

        undo     : () => annulation.undo(),
        redo     : () => annulation.redo(),
        can_undo : () => annulation.canUndo(),
        can_redo : () => annulation.canRedo(),

        // Origine d'un autre outil dont les modifications s'annulent aussi (y-prosemirror…)
        track_origin : (origine) => annulation.addTrackedOrigin(origine),

        // Nouvelle adresse du même document (entrée ordonnée déplacée) : la connexion ouverte
        // continue, les suivantes s'y font
        relocate : (ressource) =>
        {
            const situe = situer(ressource)
            fournisseur.serverUrl = situe.base
            fournisseur.roomname  = situe.salle
            signaler()
        },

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
            window.removeEventListener('offline', sur_hors_ligne)
            window.removeEventListener('online', sur_en_ligne)
            sonde?.destroy()
            persistance?.destroy()
            detruire_annulation()
            fournisseur.destroy()
            doc.destroy()
            signaler()
        }
    }

    // Enregistrement : chaque modification qui ne vient pas de l'API attend d'être enregistrée ;
    // une demande numérotée suit ses envois (une par image au plus, et une à chaque
    // synchronisation, qui renvoie ce que l'API n'a pas reçu)
    let attendue  = 0
    let demandee  = 0
    let confirmee = 0

    const demander_enregistrement = () =>
    {
        if (attendue === confirmee || !fournisseur.wsconnected || !document.synced)
            return
        const encodeur = encoding.createEncoder()
        encoding.writeVarUint(encodeur, MESSAGE_ENREGISTRE)
        encoding.writeVarUint(encodeur, attendue)
        fournisseur.ws.send(encoding.toUint8Array(encodeur))
        demandee = attendue
    }

    fournisseur.messageHandlers[MESSAGE_ENREGISTRE] = (_encodeur, decodeur) =>
    {
        confirmee      = Math.max(confirmee, decoding.readVarUint(decodeur))
        document.saved = confirmee === attendue
        signaler()
    }

    fournisseur.messageHandlers[MESSAGE_ANNONCE] = (_encodeur, decodeur) =>
    {
        let donnees = null
        try
        {
            donnees = JSON.parse(decoding.readVarString(decodeur))
        }
        catch
        {
            return
        }
        options.on_notify?.(donnees, document)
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
            if (demandee !== attendue)
                demander_enregistrement()
            options.on_change?.(document)
        })
    }

    doc.on('update', (_mise_a_jour, origine) =>
    {
        if (origine !== fournisseur)
        {
            attendue      += 1
            document.saved = false
        }
        signaler()
    })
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
        document.ready ||= synchronise
        if (synchronise)
            demander_enregistrement()
        signaler()
    })
    const fermer_definitivement = (fermeture) =>
    {
        document.closed  = fermeture.closed
        document.refusal = fermeture.refusal
        fournisseur.disconnect()
        document.status = 'disconnected'
        signaler()
    }

    fournisseur.on('connection-close', (evenement) =>
    {
        const fermeture = fermeture_definitive(evenement)
        if (fermeture)
            fermer_definitivement(fermeture)
    })

    // Une WebSocket ouverte survit à la perte du réseau jusqu'à l'échec d'un ping (et à la mise
    // hors ligne des outils de développement, qui peuvent même laisser s'en ouvrir de nouvelles) :
    // la connexion s'arrête dès que le navigateur se sait hors ligne, sans nouvel essai, et
    // reprend aussitôt à son retour
    let coupe = false
    const sur_hors_ligne = () =>
    {
        if (!fournisseur.shouldConnect)
            return
        coupe = true
        fournisseur.disconnect()
    }
    const sur_en_ligne = () =>
    {
        if (!coupe || document.closed || document.status === 'closed')
            return
        coupe = false
        fournisseur.connect()
    }
    window.addEventListener('offline', sur_hors_ligne)
    window.addEventListener('online', sur_en_ligne)

    if (options.presence)
        document.set_presence(options.presence)

    // ─── Copie locale ────────────────────────────────────────────────────────

    // La copie locale suit le document dès qu'il est sûr de venir de la même instance
    const garder_localement = async (effacer = false) =>
    {
        if (effacer)
            await supprimer_base(nom_local)
        if (document.status === 'closed')
            return
        const { IndexeddbPersistence } = await import('y-indexeddb')
        persistance = new IndexeddbPersistence(nom_local, doc)
        noter_copie(nom_local)
    }

    // Instance du serveur, lue par une connexion à part qui ne montre aucune présence ; la
    // promesse attend le retour de la connexion s'il le faut. Un refus de l'API donne
    // { fermeture } à la place
    const sonder = () => new Promise((resoudre) =>
    {
        const doc_sonde = new Y.Doc()
        sonde = new WebsocketProvider(base, salle, doc_sonde, { params })
        sonde.awareness.setLocalState(null)
        const terminer = (resultat) =>
        {
            sonde.destroy()
            sonde = null
            doc_sonde.destroy()
            resoudre(resultat)
        }
        sonde.on('sync', (synchronise) =>
        {
            if (synchronise)
                terminer(trame.instance(doc_sonde))
        })
        sonde.on('connection-close', (evenement) =>
        {
            const fermeture = fermeture_definitive(evenement)
            if (fermeture)
                terminer({ fermeture })
        })
    })

    if (hors_ligne && !copie)
        fournisseur.once('sync', () => garder_localement(true))

    if (copie)
    {
        const instance_serveur = sonder()
        const reponse = await Promise.race([
            instance_serveur,
            new Promise(resoudre => setTimeout(() => resoudre(undefined), DELAI_SONDE))
        ])

        // Ouverture refusée : la copie ne s'affiche pas (elle reste pour une prochaine ouverture)
        if (reponse?.fermeture)
            fermer_definitivement(reponse.fermeture)

        // Le serveur a répondu : la copie ne se fusionne qu'avec la même instance (sinon, le
        // document a été reconstruit et ses éléments ne sont plus les mêmes)
        else if (reponse !== undefined)
        {
            if (reponse === copie.instance)
                Y.applyUpdate(doc, copie.etat, 'copie-locale')
            await garder_localement(reponse !== copie.instance)
            fournisseur.connect()
        }

        // Hors connexion : la copie s'affiche, et ce qui y est fait reste sur l'appareil ; au
        // retour de la connexion, une autre instance ferme le document plutôt que de doubler
        // son contenu
        else
        {
            Y.applyUpdate(doc, copie.etat, 'copie-locale')
            await garder_localement()
            document.ready  = true
            document.status = 'disconnected'
            signaler()
            instance_serveur.then(async (instance) =>
            {
                if (document.status === 'closed')
                    return
                if (instance?.fermeture)
                    return fermer_definitivement(instance.fermeture)
                if (instance === copie.instance)
                    return fournisseur.connect()
                persistance?.destroy()
                persistance = null
                await supprimer_base(nom_local)
                document.closed = 'replaced'
                document.status = 'disconnected'
                signaler()
            })
        }
    }

    // Fermé avec le modèle qui l'a ouvert, même pendant le chargement
    ouverture.document = document
    if (ouverture.abandonne)
        document.close()
    return document
}

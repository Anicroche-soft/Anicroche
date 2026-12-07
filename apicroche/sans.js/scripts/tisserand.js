import * as Y         from "yjs"
import * as sync      from "y-protocols/sync"
import * as presence  from "y-protocols/awareness"
import * as encoding  from "lib0/encoding"
import * as decoding  from "lib0/decoding"
import { create_trame } from "trame"

// Documents partagés (champs binary avec shared) : chaque document ouvert est tenu en mémoire,
// synchronisé avec ses connexions par le protocole de y-websocket, et enregistré quelques
// secondes après chaque modification, à la dernière déconnexion et à l'arrêt du serveur. Un
// document qui n'a eu que des connexions en lecture seule n'écrit jamais rien : ses corrections
// (document neuf, migration, réparation) restent en mémoire. Une connexion peut demander à être
// prévenue quand tout ce qu'elle a envoyé est enregistré (MESSAGE_ENREGISTRE) ; l'API annonce aux
// connexions d'un document ce qui change autour de lui (MESSAGE_ANNONCE, voir $notify_shared)

const MESSAGE_SYNC       = 0
const MESSAGE_AWARENESS  = 1
const MESSAGE_ENREGISTRE = 100
const MESSAGE_ANNONCE    = 101

const DELAI_ENREGISTREMENT = 2 * 1000
const DELAI_MAXIMAL        = 10 * 1000
const DELAI_NOUVEL_ESSAI   = 30 * 1000

export const FERMETURE_TROP_GRAND = 4413
export const FERMETURE_DOCUMENT   = 4410

const documents = new Map()
const trames    = new Map()

// Une trame par schéma, réutilisée par tous les documents de même format
const trame_de = (schema) =>
{
    const clef = JSON.stringify(schema)
    if (!trames.has(clef))
        trames.set(clef, create_trame(Y, schema))
    return trames.get(clef)
}

// Document qui ne peut pas s'ouvrir tel qu'il est enregistré (refus 409)
const illisible = (message) => Object.assign(new Error(message), { code: 'DOCUMENT_ILLISIBLE' })

const message = (ecrire) =>
{
    const encodeur = encoding.createEncoder()
    ecrire(encodeur)
    return encoding.toUint8Array(encodeur)
}

const message_presence = (document, clients) => message(encodeur =>
{
    encoding.writeVarUint(encodeur, MESSAGE_AWARENESS)
    encoding.writeVarUint8Array(encodeur, presence.encodeAwarenessUpdate(document.awareness, clients))
})

// ─── Enregistrement ───────────────────────────────────────────────────────────

const programmer = (document) =>
{
    document.sale = true
    document.premier_changement ??= Date.now()
    clearTimeout(document.minuteur)
    const reste = document.premier_changement + DELAI_MAXIMAL - Date.now()
    document.minuteur = setTimeout(() => enregistrer(document), Math.max(0, Math.min(DELAI_ENREGISTREMENT, reste)))
}

// Les messages d'une connexion arrivent dans l'ordre : une demande (son numéro) couvre tout ce
// qu'elle a envoyé avant, donc tout enregistrement qui commence après sa réception
const demandes = (document) =>
    [ ...document.prises ].filter(([ , suivi ]) => suivi.demande !== null).map(([ prise, suivi ]) => [ prise, suivi.demande ])

const confirmer = (document, liste) =>
{
    for (const [ prise, numero ] of liste)
        if (document.prises.has(prise))
            prise.send(message(encodeur =>
            {
                encoding.writeVarUint(encodeur, MESSAGE_ENREGISTRE)
                encoding.writeVarUint(encodeur, numero)
            }))
}

// Les enregistrements d'un document se suivent : jamais deux écritures à la fois
const enregistrer = (document) => document.file = document.file.then(async () =>
{
    clearTimeout(document.minuteur)
    document.minuteur = null
    if (document.detruit || !document.ecrit)
        return
    if (!document.sale)
        return confirmer(document, demandes(document))

    document.trame.repair(document.doc)
    document.sale               = false
    document.premier_changement = null

    const etat  = Buffer.from(Y.encodeStateAsUpdate(document.doc))
    const copie = JSON.stringify(document.trame.to_json(document.doc))
    const liste = demandes(document)
    document.taille = etat.length

    try
    {
        await document.enregistrer(etat, copie)
        confirmer(document, liste)
    }
    catch (err)
    {
        console.log(`/!\\ document ${document.clef} non enregistré : ${err.message}`)
        document.sale = true
        clearTimeout(document.minuteur)
        document.minuteur = setTimeout(() => enregistrer(document), DELAI_NOUVEL_ESSAI)
    }
})

// ─── Chargement ───────────────────────────────────────────────────────────────

const creer_document = ({ clef, entree, table, valeurs_pk, schema, enregistrer: ecrire, taille_max }) =>
{
    const doc       = new Y.Doc()
    const awareness = new presence.Awareness(doc)
    awareness.setLocalState(null)

    return {
        clef, entree, table, valeurs_pk, doc, awareness,
        trame              : trame_de(schema),
        prises             : new Map(),
        enregistrer        : ecrire,
        taille_max,
        taille             : 0,
        sale               : false,
        premier_changement : null,
        ecrit              : false,
        minuteur           : null,
        file               : Promise.resolve(),
        detruit            : false
    }
}

// L'état enregistré, sinon la copie JSON (version figée dont part un nouveau brouillon), sinon
// un document neuf. Une copie qui n'est pas du JSON n'est jamais écrasée : le document est refusé
const charger = async (document, lire) =>
{
    const { doc, trame, awareness } = document
    const { etat, copie } = await lire()

    if (etat?.length)
        Y.applyUpdate(doc, etat)

    doc.on('update', (mise_a_jour, origine) =>
    {
        document.taille += mise_a_jour.length
        const envoi = message(encodeur =>
        {
            encoding.writeVarUint(encodeur, MESSAGE_SYNC)
            sync.writeUpdate(encodeur, mise_a_jour)
        })
        for (const prise of document.prises.keys())
            if (prise !== origine)
                prise.send(envoi)
        programmer(document)
    })

    awareness.on('update', ({ added, updated, removed }, origine) =>
    {
        const suivis = document.prises.get(origine)?.clients
        added.forEach(client => suivis?.add(client))
        removed.forEach(client => suivis?.delete(client))
        const envoi = message_presence(document, [ ...added, ...updated, ...removed ])
        for (const prise of document.prises.keys())
            prise.send(envoi)
    })

    if (!etat?.length)
    {
        let json = null
        if (copie)
        {
            try   { json = JSON.parse(copie) }
            catch { throw illisible('Copie du document illisible : à convertir avant de l\'ouvrir') }
        }
        if (json?.root)
            trame.from_json(doc, json)
        else
            trame.init(doc)
    }
    else
        trame.init(doc)

    if (!trame.migrate(doc))
        throw illisible('Document plus récent que son schéma')
    trame.repair(doc)
    document.taille = Y.encodeStateAsUpdate(doc).length
}

// ─── Connexions ───────────────────────────────────────────────────────────────

// Ouvre (ou retrouve) un document et y ajoute une connexion, en écriture ou en lecture seule ;
// lire renvoie { etat, copie } depuis la base, enregistrer(etat, copie) les y écrit
export const rejoindre_document = async (options, prise, ecriture) =>
{
    for (;;)
    {
        let document = documents.get(options.clef)
        if (!document)
        {
            document = creer_document(options)
            documents.set(options.clef, document)
            document.pret = charger(document, options.lire)
            document.pret.catch(() =>
            {
                if (documents.get(options.clef) === document)
                    documents.delete(options.clef)
                document.doc.destroy()
            })
        }
        await document.pret

        // Déchargé entre-temps (dernière connexion fermée) : recommencer
        if (document.detruit)
            continue

        document.prises.set(prise, { ecriture, clients: new Set(), demande: null })
        if (ecriture)
            document.ecrit = true
        prise.send(message(encodeur =>
        {
            encoding.writeVarUint(encodeur, MESSAGE_SYNC)
            sync.writeSyncStep1(encodeur, document.doc)
        }))
        const presents = [ ...document.awareness.getStates().keys() ]
        if (presents.length)
            prise.send(message_presence(document, presents))
        return document
    }
}

const trop_grand = (document, octets) =>
{
    if (document.taille_max === null || document.taille + octets <= document.taille_max)
        return false
    document.taille = Y.encodeStateAsUpdate(document.doc).length
    return document.taille + octets > document.taille_max
}

export const recevoir_message = (document, prise, donnees) =>
{
    const suivi = document.prises.get(prise)
    if (!suivi || typeof donnees === 'string')
        return

    try
    {
        const decodeur = decoding.createDecoder(new Uint8Array(donnees))
        const type     = decoding.readVarUint(decodeur)

        if (type === MESSAGE_SYNC)
        {
            // Une connexion en lecture seule peut demander l'état, pas le modifier
            if (decoding.peekVarUint(decodeur) !== sync.messageYjsSyncStep1)
            {
                if (!suivi.ecriture)
                    return
                if (trop_grand(document, donnees.length))
                    return prise.close(FERMETURE_TROP_GRAND, 'Document trop volumineux')
            }
            const encodeur = encoding.createEncoder()
            encoding.writeVarUint(encodeur, MESSAGE_SYNC)
            sync.readSyncMessage(decodeur, encodeur, document.doc, prise)
            if (encoding.length(encodeur) > 1)
                prise.send(encoding.toUint8Array(encodeur))
        }
        else if (type === MESSAGE_AWARENESS)
            presence.applyAwarenessUpdate(document.awareness, decoding.readVarUint8Array(decodeur), prise)
        // Déjà enregistré : la réponse suit l'enregistrement en cours, s'il y en a un
        else if (type === MESSAGE_ENREGISTRE && suivi.ecriture)
        {
            suivi.demande = decoding.readVarUint(decodeur)
            if (!document.sale)
                enregistrer(document)
        }
    }
    catch (err)
    {
        console.log(`/!\\ document ${document.clef} : message illisible (${err.message})`)
        prise.close(1003, 'Message illisible')
    }
}

// Une connexion fermée retire sa présence ; la dernière fait enregistrer et décharger le document
export const quitter_document = async (document, prise) =>
{
    const suivi = document.prises.get(prise)
    if (!suivi)
        return
    document.prises.delete(prise)
    presence.removeAwarenessStates(document.awareness, [ ...suivi.clients ], null)

    if (document.prises.size)
        return
    await enregistrer(document)
    if (document.prises.size || document.detruit)
        return
    document.detruit = true
    if (documents.get(document.clef) === document)
        documents.delete(document.clef)
    document.awareness.destroy()
    document.doc.destroy()
}

// ─── Fonctions des scripts ────────────────────────────────────────────────────

// Documents d'une entrée (ou table) dont la clef contient les valeurs données
const trouver = (entree, valeurs = {}) =>
    [ ...documents.values() ].filter(document =>
        (document.entree === entree || document.table === entree)
        && Object.entries(valeurs).every(([ nom, valeur ]) => String(document.valeurs_pk[nom]) === String(valeur)))

export const fonctions_partages = {
    // Enregistre les documents visés, puis ferme leurs connexions ; renvoie leur nombre
    $close_shared : async (entree, valeurs = {}) =>
    {
        const vises = trouver(entree, valeurs)
        for (const document of vises)
        {
            await document.pret.catch(() => {})
            await enregistrer(document)
            for (const prise of document.prises.keys())
                prise.close(FERMETURE_DOCUMENT, 'Document fermé')
        }
        return vises.length
    },

    // Envoie des données (JSON) à toutes les connexions des documents visés ; renvoie le nombre
    // de connexions prévenues
    $notify_shared : (entree, valeurs = {}, donnees = null) =>
    {
        const envoi = message(encodeur =>
        {
            encoding.writeVarUint(encodeur, MESSAGE_ANNONCE)
            encoding.writeVarString(encodeur, JSON.stringify(donnees))
        })
        let prevenues = 0
        for (const document of trouver(entree, valeurs))
            for (const prise of document.prises.keys())
            {
                prise.send(envoi)
                prevenues++
            }
        return prevenues
    }
}

export const enregistrer_documents = () =>
    Promise.all([ ...documents.values() ].map(document => enregistrer(document)))

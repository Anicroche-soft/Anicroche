import "./environnement.js"

import http from "http"
import path from "path"
import fs   from "fs"

import {generer_adn}      from "./analyseur_adn.js"
import {charger_modeles}  from "./analyseur_sans.js"
import {construire_base}  from "./scripts/batisseur.js"
import {construire_routes, appliquer_cors, analyser_taille_corps, convertir_duree_en_secondes} from "./scripts/routeur.js"
import { brancher_sockets } from "./scripts/standardiste.js"
import { enregistrer_documents } from "./scripts/tisserand.js"
import { demarrer_taches_periodiques, executer_actions_prior_run } from "./scripts/planificateur.js"
import { construire_limites } from "./scripts/limiteur.js"
import { correspondre_chemin } from "./scripts/chemins.js"
import { definir_app } from "./scripts/app.js"

console.log(`\
╔══════╗
║ SANS ║
╚══════╝`)

const adn     = generer_adn()
definir_app(adn)
const schemas = charger_modeles("adn/modeles")

const afficher_schemas = ({ tables, relations }) =>
{
    const pad = (str, n) => str + ' '.repeat(Math.max(0, n - str.length))

    const formater_type = (champ) =>
    {
        const { type, min, max } = champ
        if (min === null && max === null)
            return type
        if (min === max)
            return `${type}(${min})`
        return `${type}(${min}, ${max})`
    }

    console.log(`\nSchéma — ${tables.length} table(s), ${relations.length} relation(s)\n`)

    for (const table of tables)
    {
        const titre = table.entry_name
            ? `TABLE ${table.name}  (entrée : ${table.entry_name})`
            : `TABLE ${table.name}`
        console.log(titre)

        if (table.primary.length > 0)
            console.log(`  Clef primaire : ${table.primary.join(', ')}`)

        if (table.unique.length > 0)
        {
            for (const contrainte of table.unique)
                console.log(`  Contrainte unique : [ ${contrainte.join(', ')} ]`)
        }

        if (table.fields.length > 0)
        {
            console.log('  Champs :')
            const largeur_nom  = Math.max(...table.fields.map(f => f.nullable ? f.name.length + 2 : f.name.length))
            const largeur_type = Math.max(...table.fields.map(f => formater_type(f).length))

            for (const champ of table.fields)
            {
                const nom_affiche = champ.nullable ? `(${champ.name})` : champ.name
                let ligne = `    ${pad(nom_affiche, largeur_nom)}  ${pad(formater_type(champ), largeur_type)}`
                if (champ.treatment)
                    ligne += `  → ${champ.treatment}`
                if (champ.values)
                    ligne += `  [ ${champ.values.join(' | ')} ]`
                console.log(ligne)
            }
        }
        console.log('')
    }

    if (relations.length > 0)
    {
        console.log('Relations :')
        for (const rel of relations)
        {
            let ligne = `  ${rel.table_source}.${rel.champ_source} → ${rel.table_cible}  [${rel.count}]`
            if (rel.cle_etrangere)
                ligne += `  (FK : ${rel.cle_etrangere})`
            if (rel.table_jonction)
                ligne += `  (jonction : ${rel.table_jonction})`
            if (rel.proprietaire)
                ligne += `  (as : ${rel.proprietaire.colonne}, ${rel.proprietaire.colonne_type} = ${rel.proprietaire.valeur})`
            else if (rel.correspondance)
                ligne +=`  (on : ${rel.correspondance.map(({ champ, morceaux }) =>
                    `${champ} ~ ${morceaux.map(m => m.joker ? '*' : m.champ ? `<${m.champ}>` : m.texte).join('')}`
                ).join(', ')})`
            console.log(ligne)
        }
        console.log('')
    }
}

afficher_schemas(schemas)

await construire_base(schemas)
await executer_actions_prior_run(schemas)

const taches_periodiques = demarrer_taches_periodiques(schemas)

const { routes, sockets } = construire_routes(schemas, schemas.index, {
    body_limit   : adn.body_limit,
    cors_headers : adn.cors_headers
})
const limiter  = construire_limites(schemas.index?.limits, [...routes, ...sockets])

// Répond 429 et retourne vrai si la requête dépasse une limite
const refuser_si_limite = (req, rep, route = null) =>
{
    const attente = limiter(req, route)
    if (!attente)
        return false
    rep.setHeader("Retry-After", String(attente))
    repondre_json(rep, 429, "Trop de requêtes")
    return true
}

const types_mime = {
    ".json":  "application/json",
    ".txt":   "text/plain",
    ".pdf":   "application/pdf",

    ".ico":   "image/x-icon",
    ".png":   "image/png",
    ".jpg":   "image/jpeg",
    ".jpeg":  "image/jpeg",
    ".svg":   "image/svg+xml",

    ".mp3":   "audio/mpeg",
    ".mp4":   "video/mp4",

    ".ttf":   "font/ttf",
    ".otf":   "font/otf",
    ".woff":  "font/woff",
    ".woff2": "font/woff2"
}

const types_utf8 = [
    ".json",
    ".txt"
]

const composants = {
    "/depot": {
        chemin: "depot",
        recursif: true
    },
    "/systeme/images": {
        chemin: "adn/images",
        recursif: true
    },
    "/systeme/fontes": {
        chemin: "adn/fontes",
        recursif: true
    }
}

const rechercher_fichier = (dossier, nom, recursif) =>
{
    const fichiers = fs.readdirSync(dossier, {withFileTypes: true})

    for (const fichier of fichiers)
    {
        const chemin_complet = path.join(dossier, fichier.name)
        if (fichier.isFile() && fichier.name === nom)
            return (chemin_complet)
        if (fichier.isDirectory() && recursif)
        {
            const trouve = rechercher_fichier(chemin_complet, nom, recursif)
            if (trouve)
                return trouve
        }
    }
    return (false)
}

const repondre_json = (rep, statut, message, data) =>
{
    const succes = statut >= 200 && statut < 300
    const reponse = {
        code: statut,
        [succes ? 'message' : 'error']: message,
        data: data !== undefined ? data : {}
    }
    rep.writeHead(statut, {"Content-Type": "application/json; charset=utf-8"})
    rep.end(JSON.stringify(reponse))
}

const est_reponse_deja = (erreur) =>
    erreur && typeof erreur === 'object' && erreur.message === 'reponse_deja_envoyee'

const serveur = http.createServer(async (req, rep) =>
    {
        const url     = req.url.split('?')[0]
        const methode = req.method.toUpperCase()

        appliquer_cors(req, rep)

        if (methode === "OPTIONS")
        {
            rep.writeHead(204)
            rep.end()
            return
        }

        // Routes des modèles
        for (const route of routes)
        {
            const params = route.methode === methode ? correspondre_chemin(route.compile, url) : null
            if (params)
            {
                if (refuser_si_limite(req, rep, route))
                    return
                try
                {
                    req.params = params
                    await route.handler(req, rep)
                }
                catch (erreur)
                {
                    if (est_reponse_deja(erreur))
                        return

                    console.log(`/!\\ erreur ${methode} ${url} : ${erreur?.message ?? erreur}`)
                    if (!rep.headersSent)
                        repondre_json(rep, 500, "Erreur interne")
                }
                return
            }
        }

        for (const prefixe in composants)
        {
            if (url.startsWith(`${prefixe}/`))
            {
                const infos = composants[prefixe]
                const chemin = path.join("./", `${infos.chemin}${decodeURIComponent(url.slice(prefixe.length))}`)
                if (!path.resolve(chemin).startsWith(path.resolve(infos.chemin) + path.sep))
                {
                    repondre_json(rep, 404, "Fichier introuvable")
                    return
                }
                const dossier = path.dirname(chemin)
                const fichier = path.basename(chemin)
                const chemin_reel = fs.existsSync(dossier) && rechercher_fichier(dossier, fichier, infos.recursif)

                if (chemin_reel)
                {
                    const ext = path.extname(fichier).toLowerCase()
                    let contenu
                    if (types_utf8.includes(ext))
                        contenu = fs.readFileSync(chemin_reel, "utf-8")
                    else
                        contenu = fs.readFileSync(chemin_reel)
                    let type = types_mime[ext] || "application/octet-stream"
                    if (types_utf8.includes(ext))
                        type += "; charset=utf-8"
                    rep.writeHead(200, {"Content-Type": type})
                    rep.end(contenu)
                }
                else
                {
                    repondre_json(rep, 404, "Fichier introuvable")
                }
                return
            }
        }

        const mode_dev = (process.env.mode || 'prod') === 'dev'
        if (url === '/' && mode_dev)
        {
            const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf-8')
            rep.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'})
            rep.end(html)
            return
        }

        if (url === '/')
        {
            repondre_json(rep, 200, `Bienvenue sur l'API ${adn.nom || "sans.js"}`)
            return
        }

        if (refuser_si_limite(req, rep))
            return

        repondre_json(rep, 404, "Route introuvable")
    }
)

// HAProxy coupe une WebSocket après 60 s d'inactivité : le ping par défaut passe bien avant
const options_sockets = adn.sockets ?? {}
brancher_sockets(serveur, sockets, limiter, {
    ping              : convertir_duree_en_secondes(options_sockets.ping, '25s') * 1000,
    taille_message    : analyser_taille_corps(options_sockets.message_limit ?? '1mb'),
    connexions_par_ip : Number(options_sockets.connections_per_ip ?? 20)
})

// Un arrêt (redémarrage par PM2 ou nodemon) enregistre d'abord les documents partagés ouverts
const arreter = async () =>
{
    await enregistrer_documents().catch(err => console.log(`/!\\ documents non enregistrés à l'arrêt : ${err.message}`))
    process.exit(0)
}
for (const signal of [ 'SIGINT', 'SIGTERM', 'SIGUSR2' ])
    process.once(signal, arreter)

serveur.listen(adn.port, () =>
    {
        console.log(`Serveur en route sur le port ${adn.port}`)
    }
)

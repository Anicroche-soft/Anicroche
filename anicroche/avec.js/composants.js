import path from "path"
import fs   from "fs"

import {analyser_adn}  from "./analyseur_adn.js"
import {analyser_avec} from "./analyseur_avec.js"

// Version du site, lue à chaque demande du service worker : la variable d'environnement
// `app_version`, sinon la clef `version` de `config` dans app.adn, sinon l'heure de démarrage
// du serveur (le cache est alors renouvelé à chaque démarrage). En mode dev, un suffixe tiré
// des dates de modification de adn/ et avec.js/ la change à chaque modification d'un fichier
const DEMARRAGE = `demarrage-${Date.now()}`

const lire_version_configuree = () =>
{
    if (process.env.app_version)
        return process.env.app_version
    try
    {
        const version = analyser_adn(fs.readFileSync("adn/app.adn", "utf8"))?.config?.version
        if (version !== undefined && version !== null && String(version).length > 0)
            return String(version)
    }
    catch (erreur)
    {
    }
    return DEMARRAGE
}

// Date de modification la plus récente et nombre de fichiers d'un dossier (récursivement)
const parcourir_modifications = (dossier, etat = {date: 0, nombre: 0}) =>
{
    for (const entree of fs.readdirSync(dossier, {withFileTypes: true}))
    {
        const chemin = path.join(dossier, entree.name)
        if (entree.isDirectory() && entree.name !== "node_modules")
            parcourir_modifications(chemin, etat)
        else if (entree.isFile())
        {
            etat.date = Math.max(etat.date, fs.statSync(chemin).mtimeMs)
            etat.nombre++
        }
    }
    return etat
}

const suffixe_dev = () =>
{
    if ((process.env.mode || `prod`) !== `dev`)
        return ``
    try
    {
        const adn    = parcourir_modifications("adn")
        const moteur = parcourir_modifications("avec.js")
        // trame, dépendance locale servie au navigateur, change aussi en développement
        const trame  = fs.existsSync("node_modules/trame")
            ? parcourir_modifications(fs.realpathSync("node_modules/trame"))
            : {date: 0, nombre: 0}
        const empreinte = Math.round(Math.max(adn.date, moteur.date, trame.date)).toString(36)
            + (adn.nombre + moteur.nombre + trame.nombre).toString(36)
        return `-dev.${empreinte}`
    }
    catch (erreur)
    {
        return `-dev`
    }
}

const lire_version = () => lire_version_configuree() + suffixe_dev()

// Le navigateur installe un nouveau service worker dès que son fichier change :
// la version du site y est insérée à la place de la marque __VERSION__
const inserer_version = (contenu, fichier) =>
    fichier === "service-worker.js"
        ? contenu.replaceAll("__VERSION__", lire_version())
        : contenu

// Préfixes servis tels quels ; ceux marqués « composant » ne le sont qu'aux requêtes
// portant l'en-tête X-AC-Composant (les autres reçoivent la page)
const composants = {
    "/robots.txt": {
        chemin: "adn/robots.txt",
    },
    // Adresses habituelles d'anciens service workers (Workbox…) : un service worker qui se
    // désinscrit y remplace celui qu'un ancien contenu du domaine aurait laissé
    "/sw.js": {
        chemin: "avec.js/scripts/retrait-service-worker.js",
    },
    "/service-worker.js": {
        chemin: "avec.js/scripts/retrait-service-worker.js",
    },
    "/systeme/app.adn": {
        chemin: "adn/app.adn",
        composant: true,
        script: analyser_adn,
        ext: ".json",
        env_supp: ['api_url', 'app_url'],
        version: true
    },
    "/systeme/scripts": {
        chemin: "avec.js/scripts",
        script: inserer_version
    },
    "/systeme/modeles": {
        chemin: "adn/modeles",
        recursif: true,
        composant: true,
        script: analyser_avec,
        ext: ".json"
    },
    "/systeme/images": {
        chemin: "adn/images",
        recursif: true
    },
    "/systeme/fontes": {
        chemin: "adn/fontes",
        recursif: true
    },
    "/systeme/app.webmanifest": {
        chemin: "adn/app.webmanifest"
    }
}

const types_mime = {
    ".html":  "text/html",
    ".css":   "text/css",
    ".js":    "application/javascript",
    ".mjs":   "application/javascript",
    ".json":  "application/json",
    ".txt":   "text/plain",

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
    ".html",
    ".css",
    ".js",
    ".mjs",
    ".json",
    ".txt"
]

// ─── Modules (dépendances du site) ────────────────────────────────────────────

// Les dépendances de package.json, et les leurs, sont servies au navigateur sous
// /systeme/modules/<paquet>/<fichier> ; la carte d'import (insérée dans la page) y fait
// correspondre leurs noms (`import * as Y from "yjs"`), selon le champ exports de chaque paquet
const PREFIXE_MODULES  = "/systeme/modules"
const CONDITIONS       = ["browser", "import", "module", "default"]

const lire_paquet = (nom) =>
{
    try
    {
        return JSON.parse(fs.readFileSync(path.join("node_modules", nom, "package.json"), "utf8"))
    }
    catch (erreur)
    {
        return null
    }
}

// Cible d'une entrée de exports pour un navigateur : texte, liste, ou conditions imbriquées
const choisir_cible = (cible) =>
{
    if (typeof cible === "string")
        return cible
    if (Array.isArray(cible))
        return cible.map(choisir_cible).find(Boolean) ?? null
    if (cible && typeof cible === "object")
        for (const condition of CONDITIONS)
            if (condition in cible)
                return choisir_cible(cible[condition])
    return null
}

const sans_point = (chemin) => chemin.replace(/^\.\//, "")

// Correspondances d'un paquet : son nom, ses sous-chemins exportés, et tout autre fichier
// par son chemin (« paquet/fichier.js »)
const correspondances_paquet = (nom, paquet) =>
{
    const base    = `${PREFIXE_MODULES}/${nom}/`
    const imports = {[`${nom}/`]: base}
    let exports   = paquet.exports

    if (exports === undefined)
    {
        imports[nom] = base + sans_point(paquet.module ?? paquet.main ?? "index.js")
        return imports
    }
    if (typeof exports === "string" || Array.isArray(exports)
     || !Object.keys(exports).some(clef => clef.startsWith(".")))
        exports = {".": exports}

    for (const [clef, valeur] of Object.entries(exports))
    {
        const cible = choisir_cible(valeur)
        if (!cible || !/\.m?js$|\/\*$/.test(cible))
            continue
        if (clef === ".")
            imports[nom] = base + sans_point(cible)
        else if (clef.endsWith("/*") && cible.endsWith("/*"))
            imports[`${nom}/${sans_point(clef).slice(0, -1)}`] = base + sans_point(cible).slice(0, -1)
        else if (!clef.includes("*"))
            imports[`${nom}/${sans_point(clef)}`] = base + sans_point(cible)
    }
    return imports
}

// Paquets servis : les dépendances de package.json, puis les leurs, présentes dans node_modules
const lister_paquets = () =>
{
    const racine = JSON.parse(fs.readFileSync("package.json", "utf8"))
    const a_voir = Object.keys(racine.dependencies ?? {})
    const vus    = new Map()
    while (a_voir.length)
    {
        const nom = a_voir.shift()
        if (vus.has(nom))
            continue
        const paquet = lire_paquet(nom)
        if (!paquet)
            continue
        vus.set(nom, paquet)
        a_voir.push(...Object.keys(paquet.dependencies ?? {}), ...Object.keys(paquet.peerDependencies ?? {}))
    }
    return vus
}

const paquets = (() =>
{
    try
    {
        return lister_paquets()
    }
    catch (erreur)
    {
        return new Map()
    }
})()

export const carte_import = () =>
{
    const imports = {}
    for (const [nom, paquet] of paquets)
        Object.assign(imports, correspondances_paquet(nom, paquet))
    return {imports}
}

// Fichier d'un paquet servi, ou null : seulement à l'intérieur du dossier du paquet
const resoudre_module = (url) =>
{
    const chemin = decodeURIComponent(url.split("?")[0].slice(PREFIXE_MODULES.length + 1))
    const nom    = [...paquets.keys()]
        .filter(paquet => chemin.startsWith(`${paquet}/`))
        .sort((a, b) => b.length - a.length)[0]
    if (!nom)
        return null

    const dossier = path.resolve("node_modules", nom)
    const fichier = path.resolve(dossier, chemin.slice(nom.length + 1))
    if (!fichier.startsWith(dossier + path.sep) || !fs.existsSync(fichier) || !fs.statSync(fichier).isFile())
        return null
    return fichier
}

export const rechercher_fichier = (dossier, nom, recursif) =>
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

// Ajoute à un composant JSON les variables d'environnement demandées par `env_supp`
const completer_environnement = (contenu, clefs) =>
{
    let json = contenu
    if (typeof contenu === "string")
    {
        try
        {
            json = JSON.parse(contenu)
        }
        catch (erreur)
        {
            return contenu
        }
    }
    if (!json || typeof json !== "object" || Array.isArray(json) || Buffer.isBuffer(json))
        return contenu

    for (const clef of clefs)
    {
        if (typeof clef === "string" && clef.length > 0 && process.env[clef] !== undefined)
            json[clef] = process.env[clef]
    }
    return json
}

// Résout une requête vers un fichier du projet.
// Renvoie { page: true } si l'adresse correspond à une page de l'application,
// { statut: 500 } si le fichier n'existe pas, sinon { statut: 200, type, contenu }
export const resoudre_composant = (url, entetes = {}) =>
{
    if (url.startsWith(`${PREFIXE_MODULES}/`))
    {
        const fichier = resoudre_module(url)
        if (!fichier)
            return {statut: 404}
        const ext = path.extname(fichier).toLowerCase()
        let type  = types_mime[ext] || "application/octet-stream"
        if (types_utf8.includes(ext))
            type += "; charset=utf-8"
        return {statut: 200, type, contenu: fs.readFileSync(fichier)}
    }

    let chemin = null
    let infos  = null
    for (const prefixe in composants)
    {
        if ((url.startsWith(`${prefixe}/`) || url === prefixe)
         && (!composants[prefixe].composant
          || entetes['x-ac-composant'] === `true`))
        {
            chemin = url === prefixe
                ? composants[prefixe].chemin
                : `${composants[prefixe].chemin}${url.slice(prefixe.length)}`
            infos = composants[prefixe]
            break
        }
    }
    if (!infos)
        return {page: true}

    const chemin_complet = path.join("./", decodeURIComponent(chemin.split('?')[0]))
    const dossier = path.dirname(chemin_complet)
    const fichier = path.basename(chemin_complet)
    const racine  = path.resolve(infos.chemin)
    const autorise = path.resolve(chemin_complet) === racine
        || path.resolve(chemin_complet).startsWith(racine + path.sep)
    const chemin_reel = autorise && fs.existsSync(dossier) && rechercher_fichier(dossier, fichier, infos.recursif)

    if (!chemin_reel)
        return {statut: 500}

    const ext = infos.ext || path.extname(chemin).toLowerCase()
    let contenu = types_utf8.includes(ext)
        ? fs.readFileSync(chemin_reel, "utf-8")
        : fs.readFileSync(chemin_reel)

    if (typeof infos.script === "function")
        contenu = infos.script(contenu, fichier, {headers: entetes})

    if (ext === ".json" && Array.isArray(infos.env_supp) && infos.env_supp.length > 0)
        contenu = completer_environnement(contenu, infos.env_supp)

    // La version complète du site, celle du service worker ($app_version dans les modèles)
    if (infos.version && contenu && typeof contenu === "object" && !Buffer.isBuffer(contenu))
        contenu.app_version = lire_version()

    if (ext === ".json"
     && typeof contenu === "object"
     && !Buffer.isBuffer(contenu)
     && !(contenu instanceof Uint8Array))
        contenu = JSON.stringify(contenu)

    let type = types_mime[ext] || "application/octet-stream"
    if (types_utf8.includes(ext))
        type += "; charset=utf-8"

    return {statut: 200, type, contenu}
}

import fs   from "fs"
import path from "path"

import { lire_tri } from "./scripts/tri.js"

// ─── Analyseur syntaxique ─────────────────────────────────────────────────────

const echouer = (pos, message) =>
{
    throw Object.assign(new Error(message), { pos })
}

const decrire_caractere = (str, pos) =>
{
    if (pos >= str.length)
        return 'la fin du fichier'
    if (str[pos] === '\n')
        return 'une fin de ligne'
    return `« ${str[pos]} »`
}

const passer_blancs = (str, pos) =>
{
    while (pos < str.length && /^[ \t]$/.test(str[pos]))
        pos++
    return pos
}

const passer_separateurs = (str, pos) =>
{
    while (pos < str.length)
    {
        if (str[pos] == '#')
        {
            while (pos < str.length && str[pos] != '\n')
                pos++
        }
        else if (/^[ \t\n,]$/.test(str[pos]))
            pos++
        else
            break
    }
    return pos
}

const lire_scalaire = (str, pos) =>
{
    const debut          = pos
    let valeur           = ''
    let entre_guillemets = false
    while (pos < str.length)
    {
        const c = str[pos]
        if (/^["'`]$/.test(c))
        {
            const guillemet = c
            const ouverture = pos
            entre_guillemets = true
            pos++
            while (pos < str.length && str[pos] != guillemet)
            {
                valeur += str[pos]
                pos++
            }
            if (pos >= str.length)
                echouer(ouverture, `guillemet ${guillemet} jamais refermé`)
            pos++
            continue
        }
        if (/^[ \t\n,:\[\]{}#]$/.test(c))
            break
        valeur += c
        pos++
    }
    if (pos == debut)
        echouer(pos, `valeur attendue, ${decrire_caractere(str, pos)} trouvé`)
    return { valeur, pos, entre_guillemets }
}

// ─── Analyse d'un jeu de caractères style [A-Z0-9] ───────────────────────────

const analyser_chars = (str) =>
{
    if (!str) return null
    let resultat = ''
    let i = 0
    while (i < str.length)
    {
        if (i + 2 < str.length && str[i + 1] === '-')
        {
            const debut = str.charCodeAt(i)
            const fin   = str.charCodeAt(i + 2)
            for (let c = debut; c <= fin; c++)
                resultat += String.fromCharCode(c)
            i += 3
        }
        else
        {
            resultat += str[i]
            i++
        }
    }
    return resultat || null
}

const lire_valeur = (str, pos) =>
{
    pos = passer_blancs(str, pos)
    if (pos >= str.length)
        echouer(pos, 'valeur attendue, la fin du fichier trouvée')
    if (str[pos] == '[')
        return est_dict_entre_crochets(str, pos) ? lire_dict(str, pos, ']') : lire_liste(str, pos)
    if (str[pos] == '{')
        return lire_dict(str, pos)
    return lire_scalaire(str, pos)
}

// `[ clef : valeur ]` est accepté comme dictionnaire (ex. `@rules [ can_search : ... ]`)
const est_dict_entre_crochets = (str, pos) =>
{
    pos = passer_separateurs(str, pos + 1)
    if (pos >= str.length || /^[\[\]{}]$/.test(str[pos]))
        return false
    try
    {
        pos = lire_scalaire(str, pos).pos
    }
    catch
    {
        return false
    }
    pos = passer_blancs(str, pos)
    return str[pos] === ':'
}

// Une valeur non mise entre guillemets s'arrête au premier espace ou à la première virgule :
// `$f($a, $b)` est alors lu `$f($a`, et la suite rend le modèle invalide
const verifier_parentheses = ({ valeur, entre_guillemets }, cle, pos) =>
{
    if (typeof valeur !== 'string' || entre_guillemets)
        return
    const ouvrantes = (valeur.match(/\(/g) ?? []).length
    const fermantes = (valeur.match(/\)/g) ?? []).length
    if (ouvrantes > fermantes)
        echouer(pos, `la valeur${cle ? ` de \`${cle}\`` : ''} est coupée après « ${valeur} » : une valeur contenant des espaces ou des virgules s'écrit entre guillemets, ex. "$fonction($a, $b)"`)
}

const lire_liste = (str, pos) =>
{
    const ouverture = pos
    pos++
    const liste = []
    while (true)
    {
        pos = passer_separateurs(str, pos)
        if (pos >= str.length)
            echouer(ouverture, 'crochet [ jamais refermé')
        if (str[pos] == ']')
            return { valeur: liste, pos: pos + 1 }
        const debut = pos
        const res   = lire_valeur(str, pos)
        verifier_parentheses(res, null, debut)
        liste.push(res.valeur)
        pos = res.pos
    }
}

const lire_dict = (str, pos, fermant = '}') =>
{
    const ouverture = pos
    pos++
    const dict      = {}
    let precedente  = null
    while (true)
    {
        pos = passer_separateurs(str, pos)
        if (pos >= str.length)
            echouer(ouverture, `${str[ouverture]} jamais refermé`)
        if (str[pos] == fermant)
            return { valeur: dict, pos: pos + 1 }
        const debut_cle = pos
        const res_cle   = lire_scalaire(str, pos)
        pos = passer_blancs(str, res_cle.pos)
        if (pos >= str.length || str[pos] != ':')
        {
            const suite = precedente && typeof dict[precedente] === 'string'
                ? ` ; si « ${res_cle.valeur} » fait partie de la valeur de \`${precedente}\`, mettez cette valeur entre guillemets`
                : ''
            echouer(debut_cle, `« : » attendu après la clef \`${res_cle.valeur}\`, ${decrire_caractere(str, pos)} trouvé${suite}`)
        }
        pos++
        const debut_val = passer_blancs(str, pos)
        const res_val   = lire_valeur(str, pos)
        verifier_parentheses(res_val, res_cle.valeur, debut_val)
        dict[res_cle.valeur] = res_val.valeur
        precedente           = res_cle.valeur
        pos                  = res_val.pos
    }
}

const lire_bloc_brut = (str, pos) =>
{
    if (pos >= str.length || str[pos] !== '[')
        echouer(pos, `« [ » attendu après @script, ${decrire_caractere(str, pos)} trouvé`)
    const ouverture = pos
    pos++
    let profondeur = 1
    let contenu    = ''
    while (pos < str.length)
    {
        if (str[pos] === '[')
            profondeur++
        else if (str[pos] === ']')
        {
            profondeur--
            if (profondeur === 0)
                return { valeur: contenu.trim(), pos: pos + 1 }
        }
        contenu += str[pos]
        pos++
    }
    echouer(ouverture, 'crochet [ de @script jamais refermé')
}

// Lève une erreur portant la position (`pos`) du problème si le contenu est invalide
const analyser_sans = (str) =>
{
    const annotations = {}
    let pos = 0
    while (pos < str.length)
    {
        pos = passer_separateurs(str, pos)
        if (pos >= str.length)
            break
        if (str[pos] != '@')
            echouer(pos, `annotation (@nom) attendue, ${decrire_caractere(str, pos)} trouvé`)
        pos++
        const res_nom = lire_scalaire(str, pos)
        pos = passer_blancs(str, res_nom.pos)
        const res_val = res_nom.valeur === 'script'
            ? lire_bloc_brut(str, pos)
            : lire_valeur(str, pos)
        annotations[res_nom.valeur] = res_val.valeur
        pos = res_val.pos
    }
    return annotations
}

// ─── Transformation ───────────────────────────────────────────────────────────

const UNITES_TAILLE = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 }

const lire_borne = (nombre, unite) => parseInt(nombre) * UNITES_TAILLE[(unite ?? 'b').toLowerCase()]

const analyser_taille = (taille) =>
{
    if (taille === null || taille === undefined)
        return { min: null, max: null }
    const str    = String(taille).replace(/\s+/g, '')
    const bornes = str.match(/^(\d+)(b|kb|mb|gb)?-(\d+)(b|kb|mb|gb)?$/i)
    if (bornes)
        return { min: lire_borne(bornes[1], bornes[2]), max: lire_borne(bornes[3], bornes[4]) }
    const seule = str.match(/^(\d+)(b|kb|mb|gb)?$/i)
    if (seule)
    {
        const n = lire_borne(seule[1], seule[2])
        return { min: n, max: n }
    }
    return { min: null, max: null }
}

// Plus petit type SQL qui contient max octets ; sans taille, le plus grand
const TYPES_LONGS = [
    [ 65535,    'blob',       'text'       ],
    [ 16777215, 'mediumblob', 'mediumtext' ],
    [ Infinity, 'longblob',   'longtext'   ]
]

const type_long = (octets, texte) =>
{
    const [ , blob, text ] = TYPES_LONGS.find(([ limite ]) => octets <= limite)
    return texte ? text : blob
}

const analyser_count = (count) =>
{
    if (!count)
        return { min: 1, max: 1 }
    const str   = String(count)
    const match = str.match(/^([0-9]+|N)-([0-9]+|N)$/)
    if (!match)
        return null
    return {
        min: match[1] == 'N' ? 'N' : parseInt(match[1]),
        max: match[2] == 'N' ? 'N' : parseInt(match[2])
    }
}

const lire_chaine_optionnelle = (objet, cle) =>
    objet && typeof objet[cle] === 'string' ? objet[cle].trim() : null

// Identifiant stable d'un champ order (voir @fields)
const TAILLE_ID_STABLE = 16

const resoudre_type_sql = (type_sans, taille, est_deterministe) =>
{
    const { min, max } = analyser_taille(taille)
    const fixe         = min !== null && min === max

    if (type_sans.includes('/'))
    {
        // Une barre oblique finale permet un énuméré à une seule valeur (page/)
        const valeurs = type_sans.replace(/\/$/, '').split('/')
        if (valeurs.some(v => !v))
            return null
        return {
            type     : 'varchar',
            min      : min ?? 0,
            max      : max ?? Math.max(...valeurs.map(v => v.length)),
            treatment: null,
            values   : valeurs
        }
    }

    switch (type_sans)
    {
        case 'char':
            return { type: fixe ? 'char' : 'varchar', min, max, treatment: null }

        // Un caractère occupe jusqu'à 4 octets en utf8mb4 ; sans taille, TEXT (64 Kio)
        case 'text':
            return { type: max === null ? 'text' : type_long(max * 4, true), min: null, max: null, treatment: null }

        case 'binary':
            if (max === null)
                return { type: 'longblob', min: null, max: null, treatment: null, binary: true }
            if (max <= 255)
                return { type: fixe ? 'binary' : 'varbinary', min, max, treatment: null, binary: true }
            return { type: type_long(max, false), min: null, max: null, treatment: null, binary: true }

        case 'int':
            return { type: 'int', min: null, max: null, treatment: null }

        case 'tinyint':
            return { type: 'tinyint', min: null, max: null, treatment: null }

        case 'order':
            return { type: 'int', min: null, max: null, treatment: null, order: true }

        case 'date':
            return { type: 'date', min: null, max: null, treatment: null }

        case 'datetime':
            return { type: 'datetime', min: null, max: null, treatment: null }

        case 'boolean':
            return { type: 'boolean', min: null, max: null, treatment: null }

        case 'hash':
            if (taille !== null && taille !== undefined)
                return {
                    type     : fixe ? 'char' : 'varchar',
                    min,
                    max,
                    treatment: est_deterministe ? 'deterministic_hashing' : 'hashing'
                }
            // HMAC-SHA256 : 64 caractères hexadécimaux ; argon2 : longueur variable (~97 caractères)
            return est_deterministe
                ? { type: 'char', min: 64, max: 64, treatment: 'deterministic_hashing' }
                : { type: 'varchar', min: null, max: 255, treatment: 'hashing' }

        case 'crypt':
            return {
                type     : fixe ? 'binary' : 'varbinary',
                min,
                max,
                treatment: 'encryption'
            }

        default:
            return null
    }
}

const transformer_champ = (champ_brut, champs_dans_unique) =>
{
    const type_res = resoudre_type_sql(
        champ_brut.type,
        champ_brut.size ?? null,
        champs_dans_unique.includes(champ_brut.name)
    )
    if (!type_res)
        return "invalide"

    const count    = analyser_count(champ_brut.count ?? null)
    const nullable = count ? count.min === 0 : false

    const regle_brute = champ_brut.rule ?? null
    const rule = typeof regle_brute === 'string' ? regle_brute : null

    const can_create    = lire_chaine_optionnelle(champ_brut, 'can_create')
    const can_search          = lire_chaine_optionnelle(champ_brut, 'can_search')
    const restrict_search     = lire_chaine_optionnelle(champ_brut, 'restrict_search')
    const rev_can_search      = lire_chaine_optionnelle(champ_brut, 'rev_can_search')
    const rev_restrict_search = lire_chaine_optionnelle(champ_brut, 'rev_restrict_search')
    const prior_create  = lire_chaine_optionnelle(champ_brut, 'prior_create')
    const post_create   = lire_chaine_optionnelle(champ_brut, 'post_create')
    const can_update    = lire_chaine_optionnelle(champ_brut, 'can_update')
    const prior_update  = lire_chaine_optionnelle(champ_brut, 'prior_update')
    const post_update   = lire_chaine_optionnelle(champ_brut, 'post_update')
    const prior_search  = lire_chaine_optionnelle(champ_brut, 'prior_search')
    const post_search   = lire_chaine_optionnelle(champ_brut, 'post_search')
    const alt           = lire_chaine_optionnelle(champ_brut, 'alt')

    const chars_bruts = champ_brut.chars ?? null
    const chars_str   = Array.isArray(chars_bruts) ? chars_bruts[0] : (chars_bruts ?? null)
    const chars       = analyser_chars(chars_str)

    const length_brut = champ_brut.length ?? null
    const length      = length_brut !== null ? analyser_taille(String(length_brut)) : null

    const champ = {
        name     : champ_brut.name,
        type     : type_res.type,
        min      : type_res.min,
        max      : type_res.max,
        nullable,
        size     : champ_brut.size !== undefined && champ_brut.size !== null ? analyser_taille(champ_brut.size) : null,
        default  : champ_brut.default ?? null,
        chars,
        length,
        treatment: type_res.treatment,
        rule,
        can_create,
        can_search,
        restrict_search,
        rev_can_search,
        rev_restrict_search,
        prior_create,
        post_create,
        can_update,
        prior_update,
        post_update,
        prior_search,
        post_search,
        alt
    }
    if (type_res.values)
        champ.values = type_res.values
    if (type_res.binary)
        champ.binary = true
    if (champ_brut.shared !== undefined)
        champ.shared = champ_brut.shared
    if (type_res.order)
    {
        champ.order    = true
        champ.variants = Array.isArray(champ_brut.variants)
            ? champ_brut.variants
            : (typeof champ_brut.variants === 'string' ? [champ_brut.variants] : [])
    }
    if (champ_brut.fallback !== undefined)
    {
        champ.fallback         = champ_brut.fallback
        champ.fallback_default = champ_brut.fallback_default === undefined
            ? []
            : (Array.isArray(champ_brut.fallback_default) ? champ_brut.fallback_default : [champ_brut.fallback_default])
    }
    else if (champ_brut.fallback_default !== undefined)
        champ.fallback_default = 'sans fallback'
    if (champ_brut.read !== undefined)
        champ.read = lire_lecture(champ_brut)
    return champ
}

// read : { when : "<expression augure>", value : <valeur> } remplace la valeur lue
const lire_lecture = (champ_brut) =>
{
    const read = champ_brut.read
    if (!read || typeof read !== 'object' || Array.isArray(read)
     || typeof read.when !== 'string' || read.when.trim() === '' || read.value === undefined)
        throw new Error(`@fields : read de \`${champ_brut.name}\` : { when : "<expression>", value : <valeur> } attendu`)
    return { when: read.when, value: read.value }
}

// as : nom de l'entrée source dans la table cible d'une relation x-N (colonne id_<as>)
const lire_as = (champ_brut) =>
{
    if (champ_brut.as === undefined)
        return null
    if (typeof champ_brut.as !== 'string' || !/^[a-zA-Z_]\w*$/.test(champ_brut.as))
        throw new Error(`@fields : as de \`${champ_brut.name}\` : nom attendu (lettres, chiffres, _), ${JSON.stringify(champ_brut.as)} trouvé`)
    return champ_brut.as
}

const transformer_modele = (annotations) =>
{
    const name_brut  = Array.isArray(annotations.name) ? annotations.name : [annotations.name]
    const nom_table  = name_brut[0]
    const nom_entree = name_brut[1] ?? null
    if (typeof nom_table !== 'string' || !/^\w+$/.test(nom_table))
        throw new Error(`@name : nom de table attendu, ex. @name [ profils, profil ], ${JSON.stringify(annotations.name)} trouvé`)
    if (nom_entree !== null && (typeof nom_entree !== 'string' || !/^\w+$/.test(nom_entree)))
        throw new Error(`@name : nom d'entrée invalide ${JSON.stringify(nom_entree)}`)

    const primary            = Array.isArray(annotations.primary) ? annotations.primary : []
    const unique             = (Array.isArray(annotations.unique) ? annotations.unique : []).filter(Array.isArray)
    const champs_dans_unique = [...primary, ...unique.flat()]
    const champs_bruts       = Array.isArray(annotations.fields) ? annotations.fields : []
    const rules_brutes       = annotations.rules ?? null
    const routes             = Array.isArray(annotations.routes) ? annotations.routes : []
    const sockets            = Array.isArray(annotations.sockets) ? annotations.sockets : []
    const script             = typeof annotations.script === 'string' ? annotations.script : null

    const champs    = []
    const relations = []
    const rules     = rules_brutes && typeof rules_brutes === 'object' && !Array.isArray(rules_brutes)
        ? {
            can_search      : lire_chaine_optionnelle(rules_brutes, 'can_search'),
            restrict_search : lire_chaine_optionnelle(rules_brutes, 'restrict_search'),
            prior_search    : lire_chaine_optionnelle(rules_brutes, 'prior_search'),
            post_search     : lire_chaine_optionnelle(rules_brutes, 'post_search'),
            prior_create    : lire_chaine_optionnelle(rules_brutes, 'prior_create'),
            post_create     : lire_chaine_optionnelle(rules_brutes, 'post_create'),
            restrict_update : lire_chaine_optionnelle(rules_brutes, 'restrict_update'),
            prior_update    : lire_chaine_optionnelle(rules_brutes, 'prior_update'),
            post_update     : lire_chaine_optionnelle(rules_brutes, 'post_update'),
            can_delete      : lire_chaine_optionnelle(rules_brutes, 'can_delete'),
            restrict_delete : lire_chaine_optionnelle(rules_brutes, 'restrict_delete'),
            prior_delete    : lire_chaine_optionnelle(rules_brutes, 'prior_delete'),
            post_delete     : lire_chaine_optionnelle(rules_brutes, 'post_delete'),
            order           : rules_brutes.order ?? null
        }
        : null

    for (const champ_brut of champs_bruts)
    {
        if (typeof champ_brut !== "object" || champ_brut === null || Array.isArray(champ_brut))
            throw new Error(`@fields : chaque champ s'écrit entre accolades { name : …, type : … }, ${JSON.stringify(champ_brut)} trouvé`)
        if (!champ_brut.name)
            throw new Error(`@fields : champ sans name (${JSON.stringify(champ_brut)})`)

        if (!champ_brut.type)
        {
            // Sans type ni count : colonne ajoutée par une relation, redéclarée pour lui donner
            // des propriétés (can_create…) ; son type vient de la relation
            if (champ_brut.count === undefined)
            {
                for (const clef of ['size', 'ref', 'entry', 'on', 'as'])
                    if (champ_brut[clef] !== undefined)
                        throw new Error(`@fields : \`${champ_brut.name}\` n'a ni type ni count (colonne d'une relation, dont le type vient de la relation) : ${clef} n'y est pas accepté`)
                const champ = transformer_champ({ ...champ_brut, type: 'char' }, champs_dans_unique)
                champ.herite = true
                champs.push(champ)
                continue
            }
            const count = analyser_count(String(champ_brut.count))
            if (!count)
                throw new Error(`@fields : count invalide pour \`${champ_brut.name}\` : « ${champ_brut.count} » (format attendu : 0-1, 1-N, N-N…)`)
            relations.push({
                champ_source        : champ_brut.name,
                table_cible         : champ_brut.ref ?? champ_brut.name,
                entry               : typeof champ_brut.entry === 'string' ? champ_brut.entry : null,
                as                  : lire_as(champ_brut),
                key                 : typeof champ_brut.key === 'string' ? champ_brut.key : null,
                champs_jonction     : Array.isArray(champ_brut.fields) ? champ_brut.fields : [],
                on                  : champ_brut.on ?? null,
                count               : String(champ_brut.count),
                min                 : count.min,
                max                 : count.max,
                can_search          : lire_chaine_optionnelle(champ_brut, 'can_search'),
                restrict_search     : lire_chaine_optionnelle(champ_brut, 'restrict_search'),
                rev_can_search      : lire_chaine_optionnelle(champ_brut, 'rev_can_search'),
                rev_restrict_search : lire_chaine_optionnelle(champ_brut, 'rev_restrict_search')
            })
            continue
        }

        const champ = transformer_champ(champ_brut, champs_dans_unique)
        if (champ === "invalide")
            throw new Error(`@fields : type inconnu pour \`${champ_brut.name}\` : « ${champ_brut.type} »`)
        champs.push(champ)
    }

    // Les positions d'un champ order sont comptées par groupe : les entrées qui partagent le
    // reste de la clef primaire, sans les champs de variante (version, langue…)
    const champs_ordre = champs.filter(champ => champ.order)
    if (champs_ordre.length > 1)
        throw new Error(`@fields : un seul champ de type order par modèle (${champs_ordre.map(c => c.name).join(', ')})`)
    for (const champ of champs_ordre)
    {
        if (!primary.includes(champ.name))
            throw new Error(`@fields : le champ order \`${champ.name}\` doit faire partie de @primary`)
        for (const variante of champ.variants)
            if (variante === champ.name || !primary.includes(variante))
                throw new Error(`@fields : variants de \`${champ.name}\` : \`${variante}\` doit être un autre champ de @primary`)
        champ.group = primary.filter(nom => nom !== champ.name && !champ.variants.includes(nom))

        // Identifiant stable de l'entrée, commun à ses variantes, qui ne change pas quand elle se
        // déplace : écrit par le magasin seul, et lisible comme la position
        const nom_stable = `${champ.name}_stable_id`
        if (champs.some(autre => autre.name === nom_stable))
            throw new Error(`@fields : \`${nom_stable}\` est réservé à l'identifiant stable du champ order \`${champ.name}\``)
        const stable = transformer_champ({
            name            : nom_stable,
            type            : 'char',
            size            : String(TAILLE_ID_STABLE),
            can_search      : champ.can_search,
            restrict_search : champ.restrict_search
        }, [])
        stable.stable_of = champ.name
        champ.stable_id  = nom_stable
        champs.push(stable)
    }

    if (rules?.order !== null && rules?.order !== undefined)
        lire_tri(champs, rules.order, '@rules order')

    // Les replis choisissent une entrée parmi celles qui partagent le reste de la clef primaire
    for (const champ of champs)
    {
        if (champ.fallback_default === 'sans fallback')
            throw new Error(`@fields : fallback_default de \`${champ.name}\` demande un fallback`)
        if (champ.fallback === undefined)
            continue
        if (!['decreasing', 'increasing', 'list'].includes(champ.fallback))
            throw new Error(`@fields : fallback de \`${champ.name}\` : « ${champ.fallback} » (decreasing, increasing ou list attendu)`)
        if (!primary.includes(champ.name))
            throw new Error(`@fields : le champ \`${champ.name}\` avec fallback doit faire partie de @primary`)
        if (champ.fallback !== 'list' && champ.fallback_default.length)
            throw new Error(`@fields : fallback_default de \`${champ.name}\` n'est accepté qu'avec fallback : list`)
    }

    // Document partagé : un champ binary, dont le schéma vient d'une fonction du @script, et
    // dont la copie JSON va dans un champ text
    for (const champ of champs.filter(champ => champ.shared !== undefined))
    {
        const shared = champ.shared
        if (!champ.binary)
            throw new Error(`@fields : shared de \`${champ.name}\` demande un champ binary`)
        if (!shared || typeof shared !== 'object' || typeof shared.schema !== 'string')
            throw new Error(`@fields : shared de \`${champ.name}\` : { schema : "$fonction($row)", copy : champ } attendu`)
        if (shared.copy !== undefined)
        {
            const copie = champs.find(autre => autre.name === shared.copy)
            if (!copie || !['text', 'mediumtext', 'longtext'].includes(copie.type))
                throw new Error(`@fields : shared de \`${champ.name}\` : copy doit désigner un champ text du modèle`)
        }
        champ.shared = { schema: shared.schema, copy: shared.copy ?? null }
    }

    const modele = {
        name      : nom_table,
        entry_name: nom_entree,
        primary,
        unique,
        rules,
        fields    : champs,
        routes,
        sockets,
        script,
        _relations: relations
    }

    return modele
}

// ─── Résolution des relations ─────────────────────────────────────────────────

const trouver_champ_pk = (table) =>
{
    if (table.primary.length == 0)
        return null
    return table.fields.find(f => f.name == table.primary[0]) ?? null
}

// Décrit la table de jonction d'une relation N-N :
// - key désigne la colonne visée dans la table cible (par défaut, sa clef primaire). Si la clef
//   primaire de la cible est composée, key doit en être la première colonne : la relation vise
//   alors un groupe de lignes, et son intégrité est vérifiée par le magasin (pas de clef étrangère)
// - fields ajoute des colonnes à la table de jonction
const decrire_jonction = (table_source, table_cible, rel, relation) =>
{
    const nom_relation  = `${table_source.name}.${rel.champ_source}`
    const pk_source     = trouver_champ_pk(table_source)
    const colonne_cible = rel.key ?? table_cible.primary[0]

    if (rel.key && table_cible.primary[0] !== rel.key)
    {
        console.log(`/!\\ relation \`${nom_relation}\` ignorée : key doit être la première colonne de la clef primaire de \`${table_cible.name}\``)
        return null
    }

    const champ_cible = table_cible.fields.find(f => f.name == colonne_cible) ?? null
    const id_source   = `id_${table_source.entry_name ?? table_source.name}`
    const id_cible    = `id_${table_cible.entry_name  ?? table_cible.name}`

    const colonne_id = (nom, champ) => ({
        name     : nom,
        type     : champ?.type ?? 'int',
        min      : champ?.min  ?? null,
        max      : champ?.max  ?? null,
        nullable : false,
        treatment: null
    })

    const champs_supplementaires = []
    for (const brut of rel.champs_jonction)
    {
        const champ = typeof brut === 'object' && brut !== null && !Array.isArray(brut) && brut.type
            ? transformer_champ(brut, [])
            : "invalide"
        if (champ === "invalide" || champ.name === id_source || champ.name === id_cible)
        {
            console.log(`/!\\ relation \`${nom_relation}\` ignorée : champ de jonction invalide`)
            return null
        }
        champs_supplementaires.push(champ)
    }

    const groupe = Boolean(rel.key) && table_cible.primary.length > 1

    return {
        colonne_source : table_source.primary[0] ?? null,
        colonne_cible,
        cle_groupe     : groupe,
        modele_jonction: {
            name      : relation.table_jonction,
            entry_name: relation.table_jonction_entry,
            primary   : [id_source, id_cible],
            unique    : [],
            fields    : [colonne_id(id_source, pk_source), colonne_id(id_cible, champ_cible), ...champs_supplementaires],
            champs_jonction   : champs_supplementaires.map(c => c.name),
            references_groupes: groupe
                ? [{ colonne: id_cible, table: table_cible.name, cle: colonne_cible }]
                : []
        }
    }
}

// on : { champ_cible : "modèle" }, où <champ> est la valeur d'un champ de la table source et *
// n'importe quelle suite de caractères. Lu une fois toutes les clefs étrangères ajoutées, pour
// qu'un modèle puisse en citer une
const MORCEAU_MODELE = /<([a-zA-Z_]\w*)>|(\*)|([^<*]+)/g

const decrire_correspondance = (table_source, table_cible, on, nom_relation) =>
{
    const refuser = (raison) =>
    {
        console.log(`/!\\ relation \`${nom_relation}\` ignorée : on ${raison}`)
        return null
    }

    if (typeof on !== 'object' || Array.isArray(on) || !Object.keys(on).length)
        return refuser("s'écrit { champ_cible : \"modèle\" }")

    const est_comparable = (table, nom) =>
    {
        const champ = table.fields.find(f => f.name === nom)
        return champ && !champ.treatment
    }

    const correspondance = []
    for (const [champ, modele] of Object.entries(on))
    {
        if (typeof modele !== 'string' || !modele)
            return refuser(`: modèle de \`${champ}\` attendu entre guillemets`)
        if (!est_comparable(table_cible, champ))
            return refuser(`: \`${champ}\` n'est pas un champ non haché ni chiffré de \`${table_cible.name}\``)

        const morceaux = []
        let longueur = 0
        for (const [brut, champ_source, joker, texte] of modele.matchAll(MORCEAU_MODELE))
        {
            longueur += brut.length
            if (champ_source && !est_comparable(table_source, champ_source))
                return refuser(`: <${champ_source}> n'est pas un champ non haché ni chiffré de \`${table_source.name}\``)
            if (texte?.includes('\\'))
                return refuser(`: le modèle de \`${champ}\` ne peut pas contenir \\`)
            morceaux.push(champ_source ? { champ: champ_source } : joker ? { joker: true } : { texte })
        }
        if (longueur !== modele.length)
            return refuser(`: modèle de \`${champ}\` invalide (« ${modele} »)`)

        correspondance.push({ champ, morceaux })
    }
    return correspondance
}

// ─── Colonnes des relations ───────────────────────────────────────────────────

// char et varchar forment une même famille : une colonne qui vise plusieurs tables peut
// recevoir des clefs de l'un et de l'autre
const famille_type = (type) => type === 'char' ? 'varchar' : type

const taille_de = (champ) =>
    champ.size ?? (champ.min !== null || champ.max !== null ? { min: champ.min, max: champ.max } : null)

// Type d'une colonne de relation, tiré de la clef primaire visée. Pour plusieurs clefs (as
// partagé), un texte assez long pour chacune ; les autres types doivent être identiques
const reunir_types = (pks) =>
{
    if (new Set(pks.map(pk => famille_type(pk.type))).size > 1)
        return null

    if (pks.length === 1 || famille_type(pks[0].type) !== 'varchar')
        return { type: pks[0].type, min: pks[0].min, max: pks[0].max, size: taille_de(pks[0]) }

    const mins = pks.map(pk => pk.min)
    const maxs = pks.map(pk => pk.max)
    const min  = mins.includes(null) ? null : Math.min(...mins)
    const max  = maxs.includes(null) ? null : Math.max(...maxs)
    const fixe = min !== null && min === max && pks.every(pk => pk.type === 'char')

    return {
        type: fixe ? 'char' : 'varchar',
        min,
        max,
        size: min !== null || max !== null ? { min, max } : null
    }
}

const decrire_type = (champ) =>
{
    if (champ.values)
        return champ.values.join('/')
    if (champ.min === null && champ.max === null)
        return champ.type
    return champ.min === champ.max ? `${champ.type}(${champ.max})` : `${champ.type}(${champ.min ?? 0}, ${champ.max})`
}

// La colonne d'une relation est ajoutée à sa table, ou complétée si elle y est redéclarée sans
// type ; redéclarée avec un type, elle doit pouvoir recevoir les valeurs de la relation
const fixer_colonne = (table, attendue, nom_relation) =>
{
    const existante = table.fields.find(f => f.name === attendue.name)
    if (!existante)
    {
        table.fields.push({ ...attendue, treatment: null })
        return
    }

    if (existante.herite)
    {
        delete existante.herite
        Object.assign(existante, attendue, { treatment: null })
        return
    }

    const longueur = (champ) => champ.max ?? 255
    const ecart    = famille_type(existante.type) !== famille_type(attendue.type)
        || (famille_type(attendue.type) === 'varchar' && longueur(existante) < longueur(attendue))
        || (attendue.values && !attendue.values.every(valeur => existante.values?.includes(valeur)))
    if (ecart)
        console.log(`/!\\ relation \`${nom_relation}\` : \`${table.name}.${attendue.name}\` est déclaré ${decrire_type(existante)}, alors que la relation attend ${decrire_type(attendue)} (le déclarer sans type pour qu'il prenne celui de la relation)`)
}

// as n'a de sens que sur une relation x-N : il nomme la colonne de la table cible
const accepte_as = (rel) =>
    rel.on === null && rel.max === 'N' && rel.min !== 'N' && !rel.key && !rel.champs_jonction.length

const resoudre_relations = (tables) =>
{
    const index = {}
    for (const table of tables)
        index[table.name] = table

    // Les relations x-N qui partagent un as vers une même table partagent sa colonne
    // id_<as> : chaque entrée de la cible appartient à une entrée de l'une des tables sources
    const groupes_as = new Map()
    for (const table of tables)
        for (const rel of table._relations)
        {
            if (!rel.as || !accepte_as(rel) || !index[rel.table_cible])
                continue
            const clef = `${rel.table_cible}.${rel.as}`
            if (!groupes_as.has(clef))
                groupes_as.set(clef, [])
            groupes_as.get(clef).push(table)
        }

    const relations = []

    for (const table of tables)
    {
        for (const rel of table._relations)
        {
            const nom_relation = `${table.name}.${rel.champ_source}`
            const table_cible  = index[rel.table_cible]
            if (!table_cible)
            {
                console.log(`/!\\ relation introuvable : \`${nom_relation}\` → \`${rel.table_cible}\``)
                continue
            }

            const relation = {
                table_source        : table.name,
                champ_source        : rel.champ_source,
                table_cible         : rel.table_cible,
                entry               : rel.entry,
                count               : rel.count,
                min                 : rel.min,
                max                 : rel.max,
                can_search          : rel.can_search ?? null,
                restrict_search     : rel.restrict_search ?? null,
                rev_can_search      : rel.rev_can_search ?? null,
                rev_restrict_search : rel.rev_restrict_search ?? null
            }

            if (rel.as && !accepte_as(rel))
            {
                console.log(`/!\\ relation \`${nom_relation}\` ignorée : as n'est accepté que sur une relation 0-N ou 1-N, sans on, key ni fields`)
                continue
            }

            if (rel.on !== null)
            {
                if (rel.min === 'N' || rel.key || rel.champs_jonction.length)
                {
                    console.log(`/!\\ \`${nom_relation}\` : on n'est accepté ni sur une relation N-N, ni avec key ou fields`)
                    continue
                }
                relation.on = rel.on
            }
            else if (rel.min === 'N' && rel.max === 'N')
            {
                const nom_source = table.entry_name ?? table.name
                relation.table_jonction       = `${rel.champ_source}_${table.name}`
                relation.table_jonction_entry = `${rel.entry ?? table_cible.entry_name ?? table_cible.name}_${nom_source}`

                const jonction = decrire_jonction(table, table_cible, rel, relation)
                if (!jonction)
                    continue
                Object.assign(relation, jonction)
            }
            else if (rel.key || rel.champs_jonction.length)
            {
                console.log(`/!\\ \`${nom_relation}\` : key et fields ne sont acceptés que sur une relation N-N`)
                continue
            }
            else if (rel.max === 'N')
            {
                // Relation x-N : clef étrangère dans la table cible
                const sources = rel.as ? groupes_as.get(`${rel.table_cible}.${rel.as}`) : [table]
                const pks     = sources.map(trouver_champ_pk)

                if (sources.length > 1 && new Set(sources).size < sources.length)
                {
                    console.log(`/!\\ relation \`${nom_relation}\` ignorée : une table a plusieurs relations as : ${rel.as} vers \`${rel.table_cible}\``)
                    continue
                }

                if (pks.includes(null))
                {
                    if (sources.length > 1)
                    {
                        console.log(`/!\\ relation \`${nom_relation}\` ignorée : chaque table de as : ${rel.as} doit avoir une clef primaire`)
                        continue
                    }
                }
                else
                {
                    const nom_fk  = `id_${rel.as ?? table.entry_name ?? table.name}`
                    const type_fk = reunir_types(pks)
                    if (!type_fk)
                    {
                        console.log(`/!\\ relation \`${nom_relation}\` ignorée : les clefs primaires des tables de as : ${rel.as} (${sources.map(s => s.name).join(', ')}) ont des types incompatibles`)
                        continue
                    }
                    fixer_colonne(table_cible, { name: nom_fk, ...type_fk, nullable: false }, nom_relation)

                    if (sources.length === 1)
                        relation.cle_etrangere = nom_fk
                    else
                    {
                        // Plusieurs tables sources : type_<as> désigne celle de chaque entrée,
                        // et la relation est une correspondance (aucune clef étrangère n'est
                        // possible en base : le magasin vérifie lui-même les références)
                        const nom_type = `type_${rel.as}`
                        const entrees  = sources.map(source => source.entry_name ?? source.name)
                        const entree   = table.entry_name ?? table.name
                        const pk       = pks[sources.indexOf(table)]

                        fixer_colonne(table_cible, {
                            name    : nom_type,
                            type    : 'varchar',
                            min     : 0,
                            max     : Math.max(...entrees.map(e => e.length)),
                            size    : null,
                            values  : entrees,
                            nullable: false
                        }, nom_relation)

                        relation.on           = { [nom_fk]: `<${pk.name}>`, [nom_type]: entree }
                        relation.proprietaire = { colonne: nom_fk, colonne_type: nom_type, valeur: entree, cle: pk.name }

                        table_cible.references_proprietaires ??= []
                        if (!table_cible.references_proprietaires.some(ref => ref.colonne === nom_fk))
                            table_cible.references_proprietaires.push({
                                colonne     : nom_fk,
                                colonne_type: nom_type,
                                cibles      : Object.fromEntries(sources.map((source, i) => [entrees[i], { table: source.name, cle: pks[i].name }]))
                            })
                    }
                }
            }
            else
            {
                // Relation 0-1 / 1-1 : clef étrangère dans la table source
                const pk_cible = trouver_champ_pk(table_cible)
                if (pk_cible)
                {
                    const nom_fk = `id_${rel.entry ?? table_cible.entry_name ?? table_cible.name}`
                    fixer_colonne(table, { name: nom_fk, ...reunir_types([pk_cible]), nullable: rel.min === 0 }, nom_relation)
                    relation.cle_locale = nom_fk
                }
            }

            relations.push(relation)
        }
        delete table._relations
    }

    for (const table of tables)
        for (const champ of table.fields)
            if (champ.herite)
                throw new Error(`\`${table.name}.${champ.name}\` n'a ni type ni count, mais aucune relation n'ajoute cette colonne à \`${table.name}\``)

    return relations.filter(relation =>
    {
        if (!relation.on)
            return true
        const on = relation.on
        delete relation.on
        relation.correspondance = decrire_correspondance(
            index[relation.table_source], index[relation.table_cible], on,
            `${relation.table_source}.${relation.champ_source}`
        )
        return relation.correspondance !== null
    })
}

// ─── Chargement ───────────────────────────────────────────────────────────────

// Un fichier avec @name décrit une table ; les autres sont génériques
const ANNOTATIONS_TABLE     = ['primary', 'unique', 'fields', 'rules']
const ANNOTATIONS_GENERIQUE = ['actions', 'limits']

const fichiers = new WeakMap()

const situer = (contenu, pos) =>
{
    if (typeof pos !== 'number')
        return ''
    const lignes = contenu.slice(0, pos).split('\n')
    return ` (ligne ${lignes.length}, colonne ${lignes.at(-1).length + 1})`
}

export const lister_fonctions_script = (script) =>
    [...new Set([...(script ?? '').matchAll(/(\$\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>/g)].map(m => m[1]))]

const lire_generique = (annotations, fichier) =>
{
    for (const clef of ANNOTATIONS_TABLE)
        if (annotations[clef] !== undefined)
            console.log(`/!\\ \`${fichier}\` : @${clef} ignoré, ce fichier n'a pas de @name (fichier générique)`)

    const liste = (clef) =>
    {
        const valeur = annotations[clef]
        if (valeur === undefined)
            return []
        if (Array.isArray(valeur))
            return valeur
        console.log(`/!\\ \`${fichier}\` : @${clef} ignoré, une liste [ … ] est attendue`)
        return []
    }

    return {
        fichier,
        script : typeof annotations.script === 'string' ? annotations.script : null,
        actions: liste('actions'),
        routes : liste('routes'),
        sockets: liste('sockets'),
        limits : liste('limits')
    }
}

const lire_dossier = (dossier, racine, tables, generiques) =>
{
    let entrees
    try
    {
        entrees = fs.readdirSync(dossier, { withFileTypes: true })
    }
    catch
    {
        console.log(`/!\\ dossier introuvable : ${dossier}`)
        return
    }

    entrees.sort((a, b) => a.name.localeCompare(b.name))

    for (const entree of entrees)
    {
        const chemin = path.join(dossier, entree.name)
        if (entree.isDirectory())
        {
            lire_dossier(chemin, racine, tables, generiques)
            continue
        }
        if (!entree.isFile() || !entree.name.endsWith('.sans'))
            continue

        const fichier = path.relative(racine, chemin).split(path.sep).join('/')
        let contenu
        try
        {
            contenu = fs.readFileSync(chemin, 'utf-8')
        }
        catch (err)
        {
            console.log(`/!\\ erreur lecture \`${fichier}\` : ${err.message}`)
            continue
        }

        try
        {
            const annotations = analyser_sans(contenu)
            if (annotations.name === undefined)
            {
                generiques.push(lire_generique(annotations, fichier))
                continue
            }

            for (const clef of ANNOTATIONS_GENERIQUE)
                if (annotations[clef] !== undefined)
                    console.log(`/!\\ \`${fichier}\` : @${clef} ignoré, réservé aux fichiers génériques (sans @name)`)

            const table = transformer_modele(annotations)
            const autre = tables.find(t => t.name === table.name || (t.entry_name ?? t.name) === (table.entry_name ?? table.name))
            if (autre)
            {
                console.log(`/!\\ modèle ignoré : \`${fichier}\` déclare la table \`${table.name}\`, dont le nom ou l'entrée est déjà pris par \`${fichiers.get(autre)}\``)
                continue
            }
            fichiers.set(table, fichier)
            tables.push(table)
        }
        catch (err)
        {
            console.log(`/!\\ modèle invalide : \`${fichier}\`${situer(contenu, err.pos)} : ${err.message}`)
        }
    }
}

// Les fichiers génériques forment un seul ensemble : chaque @script est placé dans son propre
// bloc, pour que ses déclarations internes (const…) ne se heurtent pas à celles des autres
const fusionner_generiques = (generiques) =>
{
    const scripts = generiques.filter(g => g.script)
    return {
        name   : 'index',
        script : scripts.length ? scripts.map(g => `{\n${g.script}\n}`).join('\n') : null,
        actions: generiques.flatMap(g => g.actions),
        routes : generiques.flatMap(g => g.routes),
        sockets: generiques.flatMap(g => g.sockets),
        limits : generiques.flatMap(g => g.limits)
    }
}

const lister_hooks_sockets = (sockets) =>
    sockets.flatMap(socket => ['open', 'message', 'close']
        .filter(clef => socket?.[clef])
        .map(clef => ({ action: socket[clef], etiquette: `${clef} du socket ${socket.path}` })))

const lister_hooks_modele = (table) =>
{
    const hooks = []
    for (const champ of table.fields)
    {
        for (const clef of ['prior_create', 'post_create', 'prior_update', 'post_update', 'prior_search', 'post_search'])
            if (champ[clef])
                hooks.push({ action: champ[clef], etiquette: `${clef} du champ \`${champ.name}\`` })
        if (champ.shared)
            hooks.push({ action: champ.shared.schema, etiquette: `shared.schema du champ \`${champ.name}\`` })
    }
    for (const clef of ['prior_search', 'post_search', 'prior_create', 'post_create', 'prior_update', 'post_update', 'prior_delete', 'post_delete'])
        if (table.rules?.[clef])
            hooks.push({ action: table.rules[clef], etiquette: `${clef} de @rules` })
    for (const route of table.routes)
        hooks.push({ action: route.action, etiquette: `action de la route ${route.path}` })
    hooks.push(...lister_hooks_sockets(table.sockets))
    return hooks
}

const lister_hooks_generique = (generique) =>
{
    const hooks = []
    for (const action of generique.actions)
        for (const clef of ['prior_run', 'periodically', 'prior_respond', 'post_respond'])
            if (action?.[clef])
                hooks.push({ action: action[clef], etiquette: `${clef} de @actions` })
    for (const route of generique.routes)
        hooks.push({ action: route?.action, etiquette: `action de la route ${route?.path}` })
    hooks.push(...lister_hooks_sockets(generique.sockets))
    return hooks
}

// Un hook de table n'appelle que les fonctions du @script de son fichier, un hook générique
// celles de tous les fichiers génériques : le signaler au démarrage plutôt qu'à la première requête
const verifier_hooks = (tables, generiques) =>
{
    const origines_generiques = new Map()
    for (const generique of generiques)
        for (const nom of lister_fonctions_script(generique.script))
        {
            if (origines_generiques.has(nom))
                console.log(`/!\\ \`${generique.fichier}\` : ${nom} est déjà définie dans \`${origines_generiques.get(nom)}\``)
            else
                origines_generiques.set(nom, generique.fichier)
        }

    const origines_tables = new Map()
    for (const table of tables)
        for (const nom of lister_fonctions_script(table.script))
            origines_tables.set(nom, fichiers.get(table))

    const verifier = (fichier, hooks, fonctions, ailleurs, portee) =>
    {
        for (const { action, etiquette } of hooks)
        {
            const prefixe = `/!\\ \`${fichier}\`, ${etiquette}`
            const match   = typeof action === 'string' ? /^(\$\w+)\(([^)]*)\)$/.exec(action.trim()) : null
            if (!match)
            {
                console.log(`${prefixe} : action invalide « ${action ?? ''} » (format attendu : $fonction($arg, …), entre guillemets s'il y a plusieurs arguments)`)
                continue
            }
            if (fonctions.has(match[1]))
                continue
            const autre = ailleurs(match[1])
            console.log(autre
                ? `${prefixe} : ${match[1]} est définie dans \`${autre.fichier}\`, or ${portee}${autre.generique ? ' (l\'appeler depuis une fonction de ce @script)' : ''}`
                : `${prefixe} : fonction ${match[1]} introuvable (${portee})`)
        }
    }

    const dans_generiques = (nom) => origines_generiques.has(nom) ? { fichier: origines_generiques.get(nom), generique: true } : null
    const dans_tables     = (nom) => origines_tables.has(nom) ? { fichier: origines_tables.get(nom), generique: false } : null

    for (const table of tables)
        verifier(fichiers.get(table), lister_hooks_modele(table), new Set(lister_fonctions_script(table.script)),
            nom => dans_generiques(nom) ?? dans_tables(nom),
            'un hook de table n\'appelle que les fonctions du @script de son propre fichier')

    const fonctions_generiques = new Set(origines_generiques.keys())
    for (const generique of generiques)
        verifier(generique.fichier, lister_hooks_generique(generique), fonctions_generiques, dans_tables,
            'un hook générique n\'appelle que les fonctions des fichiers génériques (sans @name)')

    // Les tâches périodiques et les routes des autres tables ne compilent pas le @script d une
    // table : l erreur n apparaîtrait qu à l exécution, et seulement dans ces cas-là
    for (const generique of generiques)
        for (const nom of new Set([...(generique.script ?? '').matchAll(/(\$\w+)\s*\(/g)].map(m => m[1])))
            if (!fonctions_generiques.has(nom) && origines_tables.has(nom))
                console.log(`/!\\ \`${generique.fichier}\` : ${nom} est définie dans \`${origines_tables.get(nom)}\`, or un fichier générique n'appelle que les fonctions des fichiers génériques (sans @name)`)
}

export const charger_modeles = (dossier) =>
{
    const tables     = []
    const generiques = []
    lire_dossier(dossier, dossier, tables, generiques)
    const relations = resoudre_relations(tables)

    verifier_hooks(tables, generiques)

    const index = generiques.length ? fusionner_generiques(generiques) : null

    return { tables, relations, noms_connus: new Set(), index }
}

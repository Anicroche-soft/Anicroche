# Scripts

## `@script`

Le bloc `@script` d'un modèle contient du JavaScript. Les fonctions déclarées sous la forme `$nom = (…) => { … }` (ou `$nom = async (…) => { … }`) peuvent être appelées par les [routes déclarées](routes.md#routes-déclarées--routes) et les [hooks](routes.md#hooks) du modèle.

```
@script [
    $obtenir_compte = async () =>
    {
        const compte = await $search_one('compte',
            `#id = $id`,
            { $id: $context.compte.id }
        )

        return $indicate(200, 'Compte récupéré', compte)
    }
]
```

- Seules les déclarations de la forme `$nom = (…) =>` sont exportées ; une fonction déclarée autrement reste utilisable à l'intérieur du script mais ne peut pas être appelée par une route ou un hook.
- Le script est évalué à chaque requête : les variables (`$body`, `$request`, `$context`…) et fonctions ci-dessous désignent toujours celles de la requête en cours.
- Les fonctions des fichiers génériques (sans `@name`) sont accessibles depuis les scripts de tous les modèles, mais une route ou un hook d'une table ne peut appeler que les fonctions du `@script` de son propre fichier : pour utiliser une fonction générique, l'appeler depuis une fonction du modèle.
- À l'inverse, les fonctions du `@script` d'une table ne sont pas accessibles depuis les fichiers génériques : les tâches périodiques, `prior_run` et les requêtes adressées à d'autres tables ne compilent pas ce script. Une fonction utile hors de sa table se place donc dans un fichier générique.
- Au démarrage, sans.js signale chaque route ou hook dont l'action est mal formée ou désigne une fonction absente du `@script` de son fichier (en précisant, le cas échéant, le fichier où elle est définie). Il signale aussi chaque appel, dans un fichier générique, d'une fonction définie seulement dans le `@script` d'une table.

---

## Variables disponibles

| Variable | Contenu |
|---|---|
| `$body` | Corps JSON de la requête (`{}` s'il est absent ou invalide) |
| `$request` | La requête (voir ci-dessous) |
| `$context` | Objet partagé pendant toute la requête, initialement vide ; typiquement rempli par une action `prior_respond` (ex. `$context.compte`) |
| `$mode` | Mode d'exécution : `dev` ou `prod` (variable d'environnement `mode`) |
| `$app` | Configuration lue dans `app.adn` (voir [Démarrage](demarrage.md#le-fichier-appadn)) |

### `$request`

| Propriété | Contenu |
|---|---|
| `ip` | Adresse IP du client. Si la connexion vient d'un mandataire de confiance (variable `trusted_proxies`), c'est la dernière adresse de `X-Forwarded-For`, celle ajoutée par le mandataire inverse ; sinon, l'adresse de la connexion |
| `user_agent` | En-tête `User-Agent` |
| `path` | Chemin de l'URL |
| `query` | Paramètres de la chaîne de requête (`{ version: '2' }` pour `?version=2`), toujours sous forme de texte. Une clef répétée garde sa dernière valeur |
| `headers` | En-têtes de la requête |
| `cookies` | Cookies de la requête (`{ nom: valeur }`) |
| `params` | Valeurs des [captures](routes.md#chemins-et-captures) `<$nom>` du chemin de la route |
| `upgrade` | Vrai pour l'ouverture d'une [WebSocket](routes.md#websockets--sockets) |

---

## Fonctions disponibles

| Fonction | Description |
|---|---|
| [`$indicate`](#indicate) | Envoyer la réponse |
| [`$add_to_data`](#add_to_data) | Ajouter une donnée dans `data` |
| [`$add_to_respond`](#add_to_respond) | Ajouter une clef au premier niveau de la réponse |
| [`$set_cookie`](#set_cookie) | Poser un cookie |
| [`$sign_token`, `$verify_token`](#sign_token-et-verify_token) | Créer et vérifier un jeton JWT |
| [`$verify_hash`](#verify_hash) | Vérifier une valeur contre un hachage argon2 |
| [`$limit`](#limit) | Limiter le nombre de passages par IP |
| [`$send_email`](#send_email) | Envoyer un courriel |
| [`$q`](#q) | Insérer une valeur littérale dans une condition |
| [`$close_shared`](routes.md#documents-partagés) | Enregistrer des documents partagés, puis fermer leurs connexions (aussi dans les tâches périodiques) |
| [`$notify_shared`](routes.md#documents-partagés) | Envoyer des données aux connexions de documents partagés ouverts (aussi dans les tâches périodiques) |
| [`$sockets`, `$broadcast`, `$close_sockets`](routes.md#fonctions-des-websockets) | Lister les WebSockets ouvertes, envoyer un message à un salon, fermer des connexions (aussi dans les tâches périodiques) |
| `$search_one`, `$search_all`, `$create_one`, `$create_all`, `$update_one`, `$update_all`, `$delete_one`, `$delete_all` | [Magasin](magasin.md) |

### `$indicate`

```javascript
return $indicate(code, message, data)
```

Envoie la réponse et **interrompt** le traitement (la fonction lève une exception interne interceptée par le cadriciel ; le code qui suit n'est pas exécuté).

- `code` : code HTTP ;
- `message` : placé dans `message` (succès `2xx`) ou `error` ;
- `data` : données de la réponse (`{}` par défaut). Si `data` est un objet, les données ajoutées par `$add_to_data` y sont fusionnées.

Les actions [`post_respond`](#fichiers-génériques-et-actions) sont exécutées juste avant l'envoi.

### `$add_to_data`

```javascript
$add_to_data('id', $values.id)
```

Ajoute `valeur` à la clef `clef` de l'objet `data` de la réponse, que celle-ci soit envoyée par `$indicate` ou automatiquement (ex. `201 Créé`). Une clef déjà ajoutée n'est pas remplacée.

### `$add_to_respond`

```javascript
$add_to_respond('est_connecte', true)
```

Ajoute une clef au premier niveau de la réponse (à côté de `code`, `message` et `data`). Les clefs `code`, `message`, `error` et `data` sont réservées ; une clef déjà ajoutée n'est pas remplacée.

### `$set_cookie`

```javascript
$set_cookie(name, value, options)
```

| Option | Défaut | Description |
|---|---|---|
| `lifetime` | `30d` | Durée de vie (`15m`, `1h`, `30d`, ou un nombre de secondes ; `0` supprime le cookie) |
| `httpOnly` | `true` | Cookie inaccessible au JavaScript du navigateur |
| `secure` | `true` en mode `prod` | Cookie envoyé uniquement en HTTPS |
| `sameSite` | `None` en mode `prod`, sinon `Lax` | Politique `SameSite` |
| `path` | `/` | Chemin du cookie |

### `$sign_token` et `$verify_token`

```javascript
const jeton = await $sign_token({ id_compte: compte.id }, { lifetime: '15m' })
const payload = await $verify_token(jeton)
```

- `$sign_token(payload, options)` crée un jeton JWT (HS256, clef `secret_jwt`) contenant `payload` et les dates d'émission et d'expiration. `lifetime` vaut `15m` par défaut.
- `$verify_token(jeton)` renvoie le contenu du jeton s'il est valide et non expiré, `null` sinon.

### `$verify_hash`

```javascript
const valide = await $verify_hash(hachage, valeur)
```

Renvoie `true` si `valeur` correspond au hachage argon2 `hachage`, `false` sinon. Si `hachage` est absent ou invalide, un calcul argon2 est tout de même effectué : la durée de la vérification ne révèle donc pas l'absence de l'entrée. C'est utile pour égaliser les temps de réponse quand l'entrée cherchée n'existe pas :

```javascript
if (!coordonnee)
{
    await $verify_hash(null, $body.mot_de_passe)
    return $indicate(403, "Accès refusé")
}
```

### `$limit`

```javascript
await $limit(clef, quota, options)
```

Compte un passage pour l'IP de la requête et, si `quota` est dépassé, répond `429 Trop de requêtes` (avec un en-tête `Retry-After`) en **interrompant** le traitement, comme [`$indicate`](#indicate). Le décompte fonctionne comme celui de [`@limits`](routes.md#limites-par-ip--limits).

- `clef` : nom du compteur, au choix ;
- `quota` : au format `<nombre>/<durée>` (`20/1h`) ; deux quotas différents pour une même `clef` sont deux compteurs distincts ;
- `options.count` (`true` par défaut) : avec `false`, vérifie le quota sans compter de passage ;
- `options.per_ip` (`true` par défaut) : avec `false`, le compteur est commun à toutes les IP.

Exemple : limiter les échecs de connexion d'une IP sans gêner les autres tentatives.

```javascript
await $limit('echecs_mot_de_passe', '20/1h', { count: false })

// … vérification du mot de passe …

if (!compte)
{
    await $limit('echecs_mot_de_passe', '20/1h')
    return $indicate(403, "Accès refusé")
}
```

### `$send_email`

```javascript
await $send_email({
    to      : 'adresse@exemple.fr',
    subject : 'Votre code',
    content : '<p>Votre code : <strong>123 456 789</strong></p>',
    text    : 'Votre code : 123 456 789'
})
```

Envoie un courriel par le serveur SMTP configuré (voir [variables d'environnement](demarrage.md#courriel)). `content` est le contenu HTML ; `text`, la version texte, est déduite du HTML si elle est absente.

### `$q`

```javascript
await $search_all('profils', `#identifiant = ${$q(identifiant)}`)
```

Renvoie la valeur sous forme de littéral (texte JSON entre guillemets), pour l'insérer directement dans une condition. Il est généralement plus simple de passer la valeur dans le contexte de la condition (`#identifiant = $identifiant`, voir [Magasin](magasin.md#conditions)).

---

## Fichiers génériques et `@actions`

Un fichier `.sans` sans `@name` (comme `index.sans`) ne crée pas de table. Il peut y en avoir plusieurs, dans n'importe quel sous-dossier : ils sont réunis en un seul ensemble, lus dans l'ordre alphabétique des chemins. Chacun peut contenir :

- un `@script` dont les fonctions sont accessibles depuis tous les modèles et depuis les autres fichiers génériques (les déclarations internes, comme `const`, restent propres à leur fichier ; une même fonction `$nom` ne doit être définie que dans un seul fichier) ;
- des `@limits` ;
- des `@routes` ;
- des `@actions`, exécutées au démarrage, autour de chaque requête ou périodiquement.

```
@actions [
    {
        prior_respond : $rafraichir_jeton()
    }

    {
        post_respond : $detecter_connexion()
        when         : "$request.path != '/sante'"
    }

    {
        periodically : $nettoyer_sessions()
        period       : 1d
    }
]
```

| Propriété | Description |
|---|---|
| `prior_respond` | Fonction appelée avant le traitement de chaque route (déclarée ou automatique). Arguments reconnus : `$body`, `$request`, `$context`. Elle peut remplir `$context` ou répondre directement avec `$indicate` (la route n'est alors pas traitée) |
| `post_respond` | Fonction appelée quand une réponse est envoyée avec `$indicate`, juste avant l'envoi. Arguments reconnus : `$body`, `$request`, `$context`. Elle peut ajouter des données avec `$add_to_data` / `$add_to_respond` |
| `when` | Expression augure optionnelle : l'action n'est exécutée que si elle est vraie. Pour `prior_respond` / `post_respond`, elle a accès à `$request` ; pour une tâche périodique, à `$now` |
| `prior_run` | Fonction exécutée une fois au démarrage, après la construction de la base et avant que le serveur écoute. Les actions `prior_run` s'exécutent l'une après l'autre, dans l'ordre de déclaration. Une erreur est journalisée sans empêcher le démarrage. Arguments reconnus : ceux des tâches périodiques. Typiquement : créer les entrées indispensables si elles n'existent pas encore |
| `periodically` | Fonction exécutée périodiquement. Arguments reconnus : `$now`, `$body`, `$request`, `$context` (vides) |
| `period` | Période d'une tâche périodique : `<n>m` (minutes), `<n>h` (heures) ou `<n>d` (jours). La première exécution a lieu au début de la minute, de l'heure ou du jour (minuit, heure locale) qui suit le démarrage, puis toutes les `<n>` unités. Une exécution retardée (processus bloqué, machine en veille) a lieu dès que possible, une seule fois même si plusieurs échéances sont passées ; une échéance atteinte pendant que la tâche tourne encore attend la fin de celle-ci |

Les tâches périodiques sont vérifiées chaque minute (`m`), au début de chaque heure (`h`) ou chaque jour à minuit (`d`), et exécutées dès que la période est écoulée depuis la dernière exécution. La première exécution a lieu à la première échéance après le démarrage. Leurs fonctions, comme celles de `prior_run`, ont accès au magasin, à `$send_email` et à `$q`.

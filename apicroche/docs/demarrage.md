# Démarrage

sans.js nécessite **Node 24.7 ou plus récent** : le hachage argon2 des champs `hash` utilise `crypto.argon2`, intégré à Node. Avec une version plus ancienne, le démarrage s'arrête sur une erreur explicite.

## Structure du projet

Un projet sans.js suit la structure suivante :

```
adn/
├── app.adn            ← configuration de l'application
├── images/            ← images servies sous /systeme/images/
├── fontes/            ← polices servies sous /systeme/fontes/
└── modeles/           ← fichiers .sans (organisables librement en sous-dossiers)
    ├── comptes.sans   ← modèle de table (avec @name)
    └── index.sans     ← fichier générique (sans @name) : actions globales, routes et fonctions partagées
sans.js/               ← moteur du cadriciel
depot/                 ← fichiers servis publiquement sous /depot/
```

Les fichiers `.sans` peuvent être rangés dans des sous-dossiers, à n'importe quelle profondeur, et porter n'importe quel nom :

- un fichier qui contient [`@name`](modeles.md#name) décrit une **table** ;
- un fichier sans `@name` est **générique** : il ne crée pas de table et sert à déclarer les [actions globales](scripts.md#fichiers-génériques-et-actions), les [limites](routes.md#limites-par-ip--limits), des routes et des fonctions accessibles depuis tous les scripts. Il peut y en avoir plusieurs : ils sont réunis en un seul ensemble.

> **Important :** deux tables ne doivent pas porter le même nom ni le même nom d'entrée, même si elles sont déclarées dans des dossiers différents : la seconde est ignorée.

## Le fichier `app.adn`

`app.adn` contient la configuration de l'application au format ADN : paires `clef : valeur`, dictionnaires entre `{ }` et listes entre `[ ]`, dont les éléments sont séparés par une virgule ou un retour à la ligne (`[ a, b ]`, `{ a : 1, b : 2 }`) ; une valeur qui contient une virgule s'écrit entre guillemets, nombres, et booléens `:)` (vrai) et `:(` (faux). Une valeur entre guillemets reste un texte (`":)"`). Une ligne dont le premier caractère (après les espaces) est `#` est un commentaire, partout dans le fichier ; il n'y a pas de commentaire en fin de ligne, une valeur pouvant contenir `#` (`#F0503D`).

```
nom    : MonAPI
port   : 5030
```

| Clef | Type | Défaut | Description |
|---|---|---|---|
| `nom` | texte | `sans.js` | Nom de l'API, affiché par la route `GET /` |
| `port` | nombre | `PORT` ou `5030` | Port d'écoute du serveur. S'il est absent, la variable d'environnement `PORT` est utilisée, puis `5030` |
| `body_limit` | taille | `1mb` | Taille maximale du corps des requêtes, en octets ou avec l'unité `b`, `kb` ou `mb` (`512kb`). Au-delà : `413` |
| `cors_headers` | liste | — | En-têtes de requête autorisés pour CORS en plus de `Content-Type` et `Authorization` (`[ X-Profil ]`). Une requête du navigateur portant un autre en-tête est bloquée |
| `sockets` | objet | — | Réglages des [WebSockets](routes.md#websockets--sockets) : `ping` (durée, `25s` par défaut, entre deux pings du serveur), `message_limit` (taille, `1mb` par défaut, d'un message reçu ; au-delà, la connexion est fermée avec le code `1009`) et `connections_per_ip` (nombre, `20` par défaut, de connexions ouvertes à la fois par une IP) |

L'application peut y ajouter ses propres clefs. Tout `app.adn` est disponible sous le nom `$app` dans les [scripts](scripts.md#variables-disponibles) et les [expressions augure](magasin.md#expressions-augure) (`rule`, `can_*`, `when`) :

```
types_anicroches : {
    article : {
        auteurs : :)
    }
}
```

```javascript
$a_des_auteurs = (type) => $app.types_anicroches?.[type]?.auteurs === true
```

`app.adn` est lu au démarrage : une modification demande de relancer le serveur (en mode dev, nodemon le fait dès que le fichier change). Contrairement à celui d'avec.js, il n'est jamais envoyé au navigateur.

## Variables d'environnement

Les paramètres sensibles et le mode d'exécution sont fournis par des variables d'environnement (typiquement un fichier `.env` transmis par Docker).

Au démarrage, sans.js lit aussi le fichier `.env` du dossier courant ou, à défaut, du dossier parent, ce qui permet de se passer de Docker. Les variables déjà définies dans l'environnement (comme `PORT` fourni par l'hébergeur) ne sont pas écrasées. Le format est `clef=valeur`, une variable par ligne ; les lignes commençant par `#` sont ignorées et les guillemets entourant une valeur sont retirés.

### Base de données

| Variable | Défaut | Description |
|---|---|---|
| `database_host` | `localhost` | Hôte du serveur MySQL |
| `database_port` | `3306` | Port du serveur MySQL |
| `database_name` | — | Nom de la base de données (**obligatoire**) |
| `database_user` | — | Utilisateur MySQL (**obligatoire**) |
| `database_pass` | *(vide)* | Mot de passe MySQL |
| `database_idle_timeout` | `30` | Secondes d'inactivité après lesquelles une connexion du pool est fermée ; à garder sous le `wait_timeout` du serveur MySQL |

> **Important :** la base de données doit exister avant le démarrage. sans.js ne la crée pas : il affiche une erreur si la connexion échoue.

### Fonctionnement

| Variable | Défaut | Description |
|---|---|---|
| `mode` | `prod` | Mode d'exécution : `dev` ou `prod`. En `prod`, les cookies posés par `$set_cookie` sont `Secure` et `SameSite=None`. En `dev`, les requêtes SQL sont affichées dans les journaux |
| `schema_destructive` | `false` | En mode `dev`, supprime les colonnes et tables disparues du schéma |
| `PORT` | `5030` | Port d'écoute HTTP (si `port` est absent de `app.adn`) |
| `app_url` | — | Adresse du site client, autorisée pour CORS |
| `cors_origin` | — | Autres origines autorisées pour CORS, séparées par des virgules |
| `trusted_proxies` | `127.0.0.1,::1` | Adresses des mandataires inverses dont l'en-tête `X-Forwarded-For` est cru, séparées par des virgules. Une connexion venant d'ailleurs garde son adresse propre, quel que soit l'en-tête envoyé |

### Secrets

| Variable | Description |
|---|---|
| `secret_aes` | Clef de chiffrement des champs `crypt` : 64 caractères hexadécimaux (256 bits) |
| `secret_hmac` | Clef du hachage déterministe des champs `hash` uniques |
| `secret_jwt` | Clef de signature des jetons de `$sign_token` / `$verify_token` (`JWT_SECRET` est aussi accepté) |

Une clef peut être générée avec :

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Courriel

| Variable | Défaut | Description |
|---|---|---|
| `email_host` | — | Serveur SMTP |
| `email_port` | `465` | Port SMTP (connexion chiffrée si `465`) |
| `email_user` | — | Identifiant SMTP, aussi utilisé comme adresse d'expédition sans `email_from` |
| `email_pass` | — | Mot de passe SMTP |
| `email_from` | `email_user` | Adresse d'expédition (un alias de la boîte `email_user`, par exemple, que le serveur SMTP doit accepter comme expéditeur) ; les réponses et les retours d'erreur lui sont adressés |
| `email_name` | — | Nom affiché de l'expéditeur |

## Construction de la base de données

Au démarrage, sans.js compare les modèles à la base et l'adapte :

| Action | `dev` | `prod` |
|---|---|---|
| Créer les tables absentes (y compris les tables de jonction) | ✓ | ✓ |
| Ajouter les colonnes absentes, modifier les colonnes dont le type, la nullité ou la valeur par défaut a changé | ✓ | ✓ |
| Mettre à jour la clef primaire et les contraintes `@unique` (les contraintes disparues sont supprimées) | ✓ | ✓ |
| Créer, modifier ou supprimer les clefs étrangères des relations | ✓ | ✓ |
| Supprimer les colonnes disparues du schéma | si `schema_destructive=true` | — |
| Supprimer les tables disparues du schéma | si `schema_destructive=true` | — |

Les clefs étrangères gérées par sans.js sont nommées `fk_<table>_<colonne>`. Les autres contraintes ne sont jamais modifiées. Si une clef étrangère ne peut pas être ajoutée (par exemple parce que des lignes existantes font référence à des entrées absentes), une erreur est affichée et le démarrage continue.

Le schéma, les relations et les routes sont affichés dans les journaux au démarrage.

## Format des réponses

Toutes les réponses de l'API sont au format JSON :

```json
{
    "code"   : 200,
    "message": "OK",
    "data"   : { }
}
```

- `message` est remplacé par `error` quand le code n'est pas un succès (hors `2xx`).
- `data` contient les données de la réponse (`{}` par défaut).
- Des clefs supplémentaires peuvent être ajoutées au premier niveau avec [`$add_to_respond`](scripts.md#add_to_respond).

| Route | Réponse |
|---|---|
| `GET /` | `200` « Bienvenue sur l'API … » (en mode `dev` : une console HTML pour envoyer des requêtes à l'API) |
| Route inconnue | `404` « Route introuvable » |
| Corps plus grand que `body_limit` | `413` « Corps de requête trop grand » (la connexion est fermée) |
| Limite de requêtes dépassée | `429` « Trop de requêtes », avec `Retry-After` (voir [`@limits`](routes.md#limites-par-ip--limits)) |
| Trop de calculs argon2 simultanés | `503` « Serveur surchargé », avec `Retry-After` (voir [Champs `hash`](modeles.md#champs-hash)) |
| Erreur imprévue | `500` « Erreur interne » (le détail est affiché dans les journaux) |

## CORS

Les en-têtes CORS sont ajoutés à toutes les réponses :

- origines autorisées : `app_url` et `cors_origin` ; en mode `dev`, toute origine `http://` ou `https://` est acceptée ;
- méthodes : `GET`, `POST`, `PATCH`, `DELETE`, `OPTIONS` ;
- en-têtes : `Content-Type`, `Authorization`, et ceux de `cors_headers` (`app.adn`) ;
- les cookies sont acceptés (`Access-Control-Allow-Credentials: true`).

Les requêtes `OPTIONS` reçoivent une réponse `204`.

Protection contre les requêtes intersites (CSRF) : les requêtes `POST`, `PATCH` et `DELETE` sont refusées

- en `403` si leur en-tête `Origin` n'est pas une origine autorisée (ou, sans `Origin`, si `Sec-Fetch-Site` vaut `cross-site`) ;
- en `415` si elles ont un corps dont le `Content-Type` n'est pas `application/json`.

## Fichiers statiques

| Route | Dossier |
|---|---|
| `/depot/<chemin>` | `depot/` |
| `/systeme/images/<chemin>` | `adn/images/` |
| `/systeme/fontes/<chemin>` | `adn/fontes/` |

La recherche est récursive : si le fichier n'est pas à l'emplacement indiqué, il est cherché par son nom dans les sous-dossiers.

```
GET /depot/photo.png  →  depot/uploads/photo.png
```

Les chemins qui sortent du dossier (`..`) sont refusés (`404`). Les types MIME courants (images, polices, audio, vidéo, JSON, texte, PDF) sont détectés à partir de l'extension.

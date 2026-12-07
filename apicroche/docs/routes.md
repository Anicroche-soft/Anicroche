# Routes

sans.js génère des routes à partir des propriétés des champs et des règles des modèles, et permet de déclarer des routes sur mesure dans `@routes`.

Toutes les routes répondent au [format JSON commun](demarrage.md#format-des-réponses). Avant chaque route, les actions [`prior_respond`](scripts.md#fichiers-génériques-et-actions) des fichiers génériques sont exécutées.

---

## Routes automatiques

| Route | Générée si | Rôle |
|---|---|---|
| `POST /<entrée>` | au moins un champ a `can_create` | Créer une entrée |
| `GET /<table>` | toujours | Rechercher des entrées |
| `GET /<entrée>/<$clef>` | le modèle a une clef primaire | Lire une entrée |
| `GET /<table>/<$clef sans order>` | la clef primaire contient un champ [`order`](modeles.md#champs-order) | Lire toutes les positions d'un groupe, dans l'ordre |
| `PATCH /<entrée>/<$clef>` | au moins un champ a `can_update` | Modifier une entrée |
| `DELETE /<entrée>/<$clef>` | `@rules` contient `can_delete` | Supprimer une entrée |

`<$clef>` reprend les champs de la clef primaire, un segment par champ (`/coordonnee/<$hachage_coordonnee>`, ou `/source/<$id_anicroche>/<$role>/<$position>/<$version>/<$langue>/<$region>` pour une clef composée). Pour un champ haché, l'URL contient la valeur en clair.

Une valeur vide (`''`) s'écrit `-` dans l'adresse : `PATCH /source/accueil/contenu/1/1/fr/-` désigne la région `''`. Cette règle vaut pour toutes les captures `<$nom>`, y compris celles des [routes déclarées](#routes-déclarées--routes) ; une valeur réellement égale à `-` ne peut donc pas être désignée dans une adresse.

### Expressions d'autorisation

Les propriétés `can_*` sont des expressions [augure](magasin.md#expressions-augure) qui doivent être vraies pour autoriser l'opération (sinon : `403 Accès refusé`). Elles ont accès à :

| Variable | Contenu |
|---|---|
| `$request` | La [requête](scripts.md#request) (`$request.params`, `$request.cookies`…) |
| `$context` | Le contexte rempli par les actions `prior_respond` (ex. `$context.compte`) |
| `$params` | Les paramètres de l'URL |
| `$<champ>` | Pour `can_create` et `can_update` uniquement : la valeur du champ dans le corps de la requête (`:x` si absente) |

Les propriétés `restrict_*` sont des [conditions](magasin.md#conditions) qui restreignent les lignes concernées (elles peuvent porter sur les champs `#…` et utiliser `$context`, `$request` et `$params`, ainsi que `$fallback` pour `restrict_search`, voir [Replis](#replis)). Sur une relation projetée, `$params` n'est pas disponible : utiliser `$request.params`.

### Hooks

Les propriétés `prior_*` et `post_*` appellent une fonction du [`@script`](scripts.md) du modèle, sous la forme `$fonction($arg1, $arg2)`. Les arguments reconnus sont, selon la route :

| Argument | Contenu |
|---|---|
| `$body` | Corps JSON de la requête |
| `$request` | La requête |
| `$context` | Le contexte de la requête |
| `$values` | Les valeurs créées, modifiées ou supprimées (voir chaque route) |
| `$results` | Les résultats de la recherche (`post_search` uniquement) |

Un hook peut interrompre la route en appelant `$indicate(…)` : la réponse est envoyée et la suite du traitement n'est pas exécutée. Il peut aussi ajouter des données à la réponse avec `$add_to_data(clef, valeur)`.

### Codes de réponse

| Code | Cas |
|---|---|
| `200` / `201` | Succès |
| `400` | Corps de requête inutilisable (ex. aucun champ modifiable dans un `PATCH`) |
| `403` | Expression `can_*` fausse, ou aucun champ consultable |
| `404` | Entrée introuvable (ou exclue par une restriction) |
| `409` | Suppression d'une entrée encore référencée par une clef étrangère |
| `422` | Valeur invalide : énumération, taille, `rule`, position d'un champ [`order`](modeles.md#champs-order), valeur binaire qui n'est pas du base64, ou référence vers une entrée inexistante |
| `429` | Limite de requêtes dépassée (voir [`@limits`](#limites-par-ip--limits)) |
| `500` | Erreur imprévue (le détail est affiché dans les journaux) |

### Valeurs binaires

Un champ [`binary`](modeles.md#champs-binary) est renvoyé en texte base64, aussi dans les relations projetées, et attendu en base64 dans le corps des requêtes `POST` et `PATCH` (`null` pour l'effacer). Une valeur qui n'est pas du base64 est refusée (`422`). Le base64 grossit les données d'un tiers : le corps reste limité par `body_limit`.

---

## `POST /<entrée>` — Création

Route générée dès qu'au moins un champ déclare `can_create`.

| Propriété | Où | Description |
|---|---|---|
| `can_create` | champ | Le champ peut être fourni dans le corps. Toutes les expressions `can_create` doivent être vraies |
| `prior_create` | champ ou `@rules` | Hook appelé juste avant l'insertion |
| `post_create` | champ ou `@rules` | Hook appelé juste après l'insertion |

Déroulement :

1. vérification de toutes les expressions `can_create` (`403` sinon) ;
2. lecture des champs `can_create` dans le corps (sous leur nom [`alt`](modeles.md#alt) s'il existe) ; les autres champs du corps sont ignorés ;
3. génération des valeurs `default : auto` hors contraintes et des valeurs `default : $autre_champ` ;
4. vérification des règles (`422` sinon) ;
5. hook `prior_create` du modèle, puis ceux de tous les champs, dans l'ordre de déclaration (à la création, chaque champ a une valeur, fournie ou par défaut) ;
6. insertion (les valeurs `auto` uniques sont générées à ce moment) ;
7. hooks `post_create` des champs, puis celui du modèle. `$values` contient alors aussi les valeurs générées (identifiant…), et les champs `crypt` y sont chiffrés : une valeur en clair utile après l'insertion se garde dans `$context` par un `prior_create` ;
8. réponse `201 Créé`.

Arguments des hooks : `$body`, `$request`, `$context`, `$values` (valeurs à insérer). Un `prior_create` peut compléter `$values` (ex. une clef étrangère tirée de `$context`) : c'est cet objet qui est inséré.

```
{
    name         : code
    type         : hash
    can_create   : "$type = authentification"
    prior_create : $preparer_code($values)
    post_create  : $notifier_creation($values)
}
```

## `GET /<table>`, `GET /<entrée>/<$clef>` et `GET /<table>/<$clef sans order>` — Recherche

| Propriété | Où | Description |
|---|---|---|
| `can_search` | `@rules` | Accès à la route. Si elle est absente, la route est accessible |
| `restrict_search` | `@rules` | Condition qui restreint les lignes renvoyées |
| `prior_search`, `post_search` | `@rules` | Hooks du modèle |
| `can_search` | champ | Le champ est renvoyé si l'expression est vraie. **Un champ sans `can_search` n'est jamais renvoyé** |
| `restrict_search` | champ | Condition évaluée ligne par ligne : le champ est retiré des lignes qui ne la respectent pas |
| `prior_search`, `post_search` | champ | Hooks exécutés si le champ est renvoyé |

Si aucun champ n'est consultable, la route répond `403`.

Le paramètre d'URL `projection` choisit les champs et relations renvoyés, avec la syntaxe de l'option [`select`](magasin.md#select--projection) :

```
GET /profils?projection=id;pseudonyme;gerants.id
```

Ordre d'exécution : `prior_search` du modèle, `prior_search` des champs, recherche, `post_search` des champs, `post_search` du modèle.

Arguments des hooks : `$body`, `$request`, `$context`, et `$results` (résultats filtrés) pour `post_search`.

Réponse : `200 OK` avec la liste des entrées (`GET /<table>`) ou l'entrée (`GET /<entrée>/<$clef>`), `404` si l'entrée est introuvable.

### Tri

Les entrées suivent l'ordre `order` de `@rules`, ou à défaut la clef primaire (dans l'ordre croissant) ; `GET /<table>/<$clef sans order>` les range par position. Le paramètre d'URL `order` donne un autre ordre, sous la forme `champ,sens`, les clefs étant séparées par des `;` et le sens (`increasing` ou `decreasing`) étant obligatoire :

```
GET /versions?order=date_parution,decreasing;numero,increasing
```

Seuls les champs renvoyés à toutes les lignes peuvent servir au tri : un champ sans `can_search`, dont l'expression est fausse, ou qui a un `restrict_search` donne une réponse `400` (l'ordre trahirait sinon ses valeurs). Un ordre mal écrit donne aussi `400`. Le paramètre ne vaut que pour la table interrogée : les relations projetées suivent l'ordre de leur modèle.

### Replis

Pour un champ avec [`fallback`](modeles.md#fallback--replis), la valeur demandée se donne par un paramètre d'URL portant le nom du champ. Il vaut pour la table interrogée et pour les tables des relations projetées qui ont un champ de ce nom avec `fallback` :

```
GET /anicroche/accueil?projection=id;sources&version=4&langue=en,fr&region=US,GB
```

- un champ `list` reçoit une liste séparée par des virgules (`-` désigne la valeur vide : `langue=fr,-`), ou `*` pour garder toutes ses valeurs ;
- dans `GET /<entrée>/<$clef>` et `GET /<table>/<$clef sans order>`, un champ de l'adresse qui a un repli donne sa valeur demandée au lieu de désigner une valeur exacte : `GET /source/accueil/contenu/1/4/en/-` donne la source de la version 4 ou de la plus récente avant elle, en `en` ou à défaut selon `fallback_default`.

Les valeurs demandées sont disponibles dans les conditions sous le nom `$fallback` (`$fallback.version`, `$fallback.langue`…), ce qui permet à un `restrict_search` de juger l'accès d'après la valeur demandée plutôt que d'après celle de chaque entrée :

```
restrict_search : "#is_source_of_anicroche.versions.numero = $fallback.version & #is_source_of_anicroche.versions.acces = public"
```

Sans valeur demandée, l'attribut est absent et la comparaison est fausse.

Pour un modèle dont la clef primaire contient un champ `order`, `GET /<table>/<$clef sans order>` reprend la clef primaire sans ce champ et renvoie la liste des entrées correspondantes, rangées par position (une liste vide si aucune ne correspond). Les variantes faisant partie de la clef, la liste ne contient que celles qui sont demandées : `GET /sources/accueil/image/2/fr/FR` donne les images de la version 2 en `fr-FR`, quelle que soit leur position. Les propriétés (`can_search`, `restrict_search`, hooks…) sont les mêmes que pour `GET /<table>`.

### Accès aux relations

Une relation demandée dans la projection doit être explicitement autorisée :

| Propriété (relation) | Description |
|---|---|
| `can_search` | Autorise la relation dans le sens direct. **Sans elle, la relation n'est pas récupérable** |
| `restrict_search` | Condition sur les entrées liées (sens direct), évaluée dans le modèle lié |
| `rev_can_search` | Autorise la relation dans le sens inverse (à défaut : `can_search`) |
| `rev_restrict_search` | Condition sur les entrées liées dans le sens inverse (à défaut : `restrict_search`) |

Pour chaque relation, le `can_search` et le `restrict_search` de `@rules` du modèle lié s'appliquent aussi. Ces vérifications sont faites à chaque niveau d'imbrication. Une relation non autorisée donne une réponse `403`.

```
{
    name           : gerants
    entry          : gerant
    ref            : comptes
    count          : N-N
    can_search     : "$context.compte"
    rev_can_search : "$context.compte"
}
```

## `PATCH /<entrée>/<$clef>` — Modification

Route générée dès qu'au moins un champ déclare `can_update`.

| Propriété | Où | Description |
|---|---|---|
| `can_update` | champ | Le champ peut être modifié. L'expression de chaque champ fourni doit être vraie |
| `prior_update` | champ | Hook appelé juste avant la mise à jour, **seulement si le champ est modifié** |
| `post_update` | champ | Hook appelé juste après la mise à jour, seulement si le champ est modifié |
| `prior_update`, `post_update` | `@rules` | Hooks du modèle, appelés à chaque modification |
| `restrict_update` | `@rules` | Condition que l'entrée doit respecter pour être modifiée |

Déroulement :

1. lecture des champs `can_update` présents dans le corps (sous leur nom `alt` s'il existe) ; s'il n'y en a aucun : `400` ;
2. vérification de l'expression `can_update` de chaque champ fourni (`403` sinon) ;
3. recherche de l'entrée par sa clef et `restrict_update` (`404` sinon) ;
4. hook `prior_update` du modèle, puis ceux des champs modifiés ; mise à jour (avec vérification de l'énumération, de la taille et des règles : `422` sinon) ; hooks `post_update` des champs modifiés, puis celui du modèle ;
5. réponse `200 Modifié`.

Arguments des hooks : `$body`, `$request`, `$context`, `$values` (valeurs modifiées).

## `DELETE /<entrée>/<$clef>` — Suppression

Route générée si `@rules` déclare `can_delete`.

| Propriété (`@rules`) | Description |
|---|---|
| `can_delete` | Expression d'autorisation de la route |
| `restrict_delete` | Condition que l'entrée doit respecter pour être supprimée |
| `prior_delete`, `post_delete` | Hooks appelés avant et après la suppression |

Déroulement : vérification de `can_delete` (`403`), recherche de l'entrée par sa clef et `restrict_delete` (`404`), `prior_delete`, suppression (`409` si l'entrée est encore référencée), `post_delete`, réponse `200 Supprimé`.

Arguments des hooks : `$body`, `$request`, `$context`, `$values` (entrée supprimée, champs chiffrés déchiffrés).

---

## Règles du modèle — `@rules`

Récapitulatif des propriétés de `@rules` :

| Propriété | Route | Description |
|---|---|---|
| `can_search` | `GET` | Expression d'autorisation |
| `restrict_search` | `GET` | Condition sur les lignes renvoyées |
| `prior_search`, `post_search` | `GET` | Hooks |
| `prior_create`, `post_create` | `POST` | Hooks du modèle, appelés avant ceux des champs (`prior`) ou après (`post`) |
| `restrict_update` | `PATCH` | Condition sur l'entrée modifiable |
| `prior_update`, `post_update` | `PATCH` | Hooks du modèle, appelés à chaque modification, avant ceux des champs modifiés (`prior`) ou après (`post`) |
| `can_delete` | `DELETE` | Expression d'autorisation (génère la route) |
| `restrict_delete` | `DELETE` | Condition sur l'entrée supprimable |
| `prior_delete`, `post_delete` | `DELETE` | Hooks |
| `order` | toutes | Ordre par défaut des entrées : `[[champ, sens], …]` (voir [Tri](magasin.md#order--tri)) |

```
@rules [
    can_search      : "$context.compte"
    restrict_search : "#gerants.id = $context.compte.id"
    can_delete      : "$context.compte"
    restrict_delete : "#gerants.id = $context.compte.id"
    order           : [ [ date_creation, decreasing ], [ id, increasing ] ]
]
```

---

## Routes déclarées — `@routes`

Un modèle (de table ou générique) peut déclarer des routes sur mesure, traitées par une fonction de son `@script` :

```
@routes [
    {
        path   : /connexion
        action : "$connecter_compte($body, $request)"
    }

    {
        path   : /moi
        method : get
        action : $obtenir_compte()
    }

    {
        path   : /test/recherche
        action : $tester_recherche($body)
        mode   : dev
    }
]
```

| Propriété | Défaut | Description |
|---|---|---|
| `path` | — | Chemin de la route, avec d'éventuelles [captures](#chemins-et-captures) `<$nom>` (`path : /anicroche/<$id>`) |
| `method` | `post` | Méthode HTTP (`get`, `post`, `patch`, `delete`…) |
| `action` | — | Appel de la fonction : `$fonction($arg, …)`. Arguments reconnus : `$body`, `$request`, `$context` |
| `mode` | `all` | `dev`, `prod` ou `all` : la route n'existe que dans ce mode d'exécution |
| `limit` | — | Nombre maximal de requêtes par IP sur cette route, au format `10/1m` (voir [`@limits`](#limites-par-ip--limits)) |

La fonction doit répondre avec [`$indicate`](scripts.md#indicate). Si elle se termine sans l'avoir appelée, la route répond `500 Aucune réponse` et un message est affiché dans les journaux. Une erreur levée par la fonction donne une réponse `500`, ou `422` pour une erreur de validation du magasin.

Les routes déclarées sont prioritaires sur les routes automatiques de même méthode et de même chemin.

---

## WebSockets — `@sockets`

Un modèle (de table ou générique) peut accepter des WebSockets, sur le même port que l'API. Chacune est traitée par des fonctions de son `@script` :

```
@sockets [
    {
        path    : /document/<$id>
        open    : "$ouvrir_document($socket, $context)"
        message : "$recevoir_message($socket, $message)"
        close   : "$quitter_document($socket)"
        limit   : 10/1m
    }
]
```

| Propriété | Défaut | Description |
|---|---|---|
| `path` | — | Chemin, avec d'éventuelles [captures](#chemins-et-captures) `<$nom>` |
| `open` | — | Fonction appelée à l'ouverture, qui peut la refuser |
| `message` | — | Fonction appelée pour chaque message reçu |
| `close` | — | Fonction appelée à la fermeture |
| `mode` | `all` | `dev`, `prod` ou `all`, comme pour `@routes` |
| `limit` | — | Nombre maximal d'ouvertures par IP, au format `10/1m` ; une limite de [`@limits`](#limites-par-ip--limits) vise une WebSocket avec `method : ws` ou par son seul chemin |

Arguments reconnus : `$socket`, `$context`, `$request`, plus `$message` pour `message` (un `Buffer` pour un message binaire, un texte sinon) et `$code` pour `close` (le code de fermeture).

### Ouverture

L'ouverture suit le chemin d'une requête :

1. un chemin inconnu reçoit `404`, une ouverture au-delà des limites ou de `connections_per_ip` (voir [Démarrage](demarrage.md#le-fichier-appadn)) `429` ;
2. l'origine est vérifiée comme pour les requêtes `POST` (voir [CORS](demarrage.md#cors)) : une WebSocket échappe à CORS, et un site tiers pourrait sinon en ouvrir une avec les cookies du visiteur ;
3. les actions `prior_respond` sont exécutées, avec `$request.upgrade` vrai : elles authentifient la connexion par ses cookies, que le navigateur envoie seul (il ne peut pas poser d'en-tête sur une WebSocket ; une valeur qui n'est pas secrète peut passer dans l'adresse, `$request.query`) ;
4. la fonction `open` est appelée. Si elle (ou un `prior_respond`) répond avec `$indicate`, la connexion est refusée ; sinon, elle est acceptée.

Un navigateur ne lit pas le statut d'une réponse qui refuse une WebSocket : il n'y voit qu'un échec, comme une coupure du réseau. Une ouverture refusée (étapes 1 à 4, sauf un chemin inconnu, qui reçoit une vraie réponse `404`) est donc acceptée puis fermée aussitôt, avec le code `4000 + statut` (`4403` pour un `403`, `4429` pour un `429`) et le message du refus pour raison (tronqué à 123 octets). Le client distingue ainsi un refus définitif (`44xx`, sauf `4408` et `4429`) d'une erreur passagère, après laquelle il peut réessayer. Les codes `4400` à `4599` sont donc à éviter pour les fermetures propres à l'application.

`$context` est celui de l'ouverture pendant toute la connexion. Les cookies posés à l'ouverture par `$set_cookie` sont envoyés avec la réponse `101`. `$indicate` ne sert plus après l'ouverture ; ses en-têtes (`Retry-After`…) ne sont pas transmis avec un refus.

### `$socket`

| Propriété | Description |
|---|---|
| `id` | Identifiant unique de la connexion |
| `params` | Valeurs des captures du chemin |
| `context`, `request` | `$context` et `$request` de l'ouverture |
| `send(données)` | Envoyer un message : binaire pour un `Buffer` ou un `Uint8Array`, texte pour un texte, JSON pour toute autre valeur. Appelée dans `open`, le message part dès l'ouverture établie |
| `close(code, raison)` | Fermer la connexion (code `1000` par défaut) |
| `join(salon)`, `leave(salon)` | Rejoindre ou quitter un salon (un nom quelconque, par exemple `document:42`) |
| `rooms` | Salons de la connexion (`Set`) |

Les messages d'une connexion sont traités l'un après l'autre, dans leur ordre d'arrivée. Pendant la fonction `close`, la connexion fait encore partie de ses salons ; elle les quitte ensuite.

### Fonctions des WebSockets

Disponibles dans tous les scripts, y compris les routes et les tâches périodiques :

| Fonction | Description |
|---|---|
| `$sockets(salon)` | Connexions ouvertes d'un salon, ou toutes sans salon |
| `$broadcast(salon, données, sauf)` | Envoyer un message à toutes les connexions d'un salon, sauf éventuellement `sauf` (la connexion qui l'a émis) ; renvoie le nombre de destinataires |
| `$close_sockets(filtre, code, raison)` | Fermer les connexions pour lesquelles `filtre(socket)` est vrai (code `1008` par défaut), par exemple quand leurs droits disparaissent ; renvoie leur nombre |

```javascript
// Fermer les connexions d'une session révoquée
$close_sockets(socket => socket.context.session?.id === id_session, 4001, 'Session fermée')
```

### Fonctionnement

Le serveur envoie un ping à chaque connexion toutes les 25 s (`ping`) et ferme celle qui n'a pas répondu au précédent : un mandataire inverse coupe souvent une connexion inactive (au bout de 60 s pour HAProxy). Un message reçu plus grand que `message_limit` ferme la connexion (code `1009`).

Les connexions et les salons sont tenus en mémoire : l'API doit tourner en un seul processus.

### Documents partagés

Chaque champ [`shared`](modeles.md#documents-partagés--shared) ouvre une WebSocket à l'adresse de la [modification](#patch-entréeclef--modification) de sa ligne suivie du nom du champ : `WS /<entrée>/<$clef>/<champ>`. Le navigateur s'y connecte avec le fournisseur [y-websocket](https://github.com/yjs/y-websocket), dont le serveur reprend le protocole (synchronisation et présence des autres, *awareness*).

L'ouverture suit le chemin des autres WebSockets (origine, `prior_respond`), puis :

1. **écriture** si un `PATCH` du champ serait permis : son `can_update`, le `restrict_update` de `@rules`, et les hooks `prior_update` du modèle et du champ (appelés avec un `$values` vide ; un `$indicate` n'y répond pas, il retire seulement le droit d'écrire) ;
2. sinon, **lecture seule** si la ligne est visible : `can_search` et `restrict_search` de `@rules` et du champ (ou, s'il n'en a pas, de sa copie). La connexion suit alors les modifications en direct, et celles qu'elle envoie sont ignorées ;
3. sinon, refus (`403`, c'est-à-dire une fermeture `4403`, voir [Ouverture](#ouverture)).

Un document qui ne peut pas s'ouvrir tel qu'il est enregistré (copie qui n'est pas du JSON, document plus récent que son schéma) est refusé (`409`).

Le paramètre `?version=` de l'adresse, s'il est donné, doit être la version du schéma (sinon `409` : la page, ouverte avant une mise à jour, est à recharger).

Dans une table qui a un champ [`order`](modeles.md#champs-order), le document est celui de l'entrée, désignée par son identifiant stable : l'adresse donne sa position au moment de l'ouverture, et le document ouvert la suit si elle se déplace (il s'enregistre dans son entrée, où qu'elle soit). Le paramètre `?stable_id=`, s'il est donné, doit être l'identifiant stable de l'entrée à cette position (sinon `412`, c'est-à-dire une fermeture `4412` : l'entrée a été déplacée depuis que la page a lu sa position, qui est à relire) ; sans lui, un client qui se reconnecte à une adresse périmée rejoindrait le document de l'entrée qui a pris cette place.

Chaque document ouvert est tenu en mémoire. Il est enregistré (état, et copie JSON avec `copy`) 2 s après une modification, au plus 10 s après la première d'une série, à la fermeture de sa dernière connexion, et à l'arrêt du serveur (`SIGINT`, `SIGTERM`), après les corrections de l'arbre (`repair` de trame). Un document qui n'a eu que des connexions en lecture seule n'est jamais enregistré : ce qu'il corrige en s'ouvrant (document neuf, migration, réparation) reste en mémoire. Une modification qui ferait dépasser la taille maximale du champ ferme la connexion (code `4413`).

Au protocole de y-websocket s'ajoutent deux messages. Le premier, de type `100`, suivi d'un numéro (entier variable de lib0) : envoyé par une connexion en écriture, il demande à être prévenue quand tout ce qu'elle a envoyé avant lui est enregistré ; l'API lui renvoie le même message, avec le même numéro, une fois cet enregistrement terminé (aussitôt si rien n'est à enregistrer). Le site s'en sert pour `saved` (voir `$open_shared` d'avec.js). Le second, de type `101`, suivi d'un texte JSON, va seulement de l'API aux connexions : il annonce ce qui change autour d'un document, envoyé par `$notify_shared` (voir ci-dessous), et reçu par `on_notify` d'`$open_shared`.

`$notify_shared(entrée, valeurs, données)` envoie `données` (en JSON) à toutes les connexions des documents ouverts d'une entrée dont la clef contient les valeurs données, comme `$close_shared` ; elle renvoie le nombre de connexions prévenues. Elle annonce ce qui change autour d'eux : `$notify_shared('source', { id_anicroche }, { type: 'ordre_sources' })` après un déplacement, pour que les pages ouvertes relisent l'ordre des sources.

`$close_shared(entrée, valeurs)` enregistre les documents d'une entrée dont la clef contient les valeurs données (`$close_shared('source', { id_anicroche, version })` ; dans une table ordonnée, l'identifiant stable remplace la position, qui peut changer), puis ferme leurs connexions (code `4410`) ; elle renvoie leur nombre. À appeler avant de figer une ligne, ou quand des droits disparaissent : une connexion garde les droits de son ouverture.

---

## Chemins et captures

Les chemins des routes (automatiques et déclarées) utilisent la même syntaxe que l'opérateur `~=` d'avec.js. Une capture `<$nom>` accepte un segment de l'adresse et le range dans `$request.params.nom` (scripts) et `$params.nom` (conditions) :

| Capture | Accepte | Exemple |
|---|---|---|
| `<$nom>` | un segment : tout caractère sauf `/` | `/profil/<$id>` |
| `<$nom :+ caractères>` | seulement les caractères listés | `"/page/<$id :+ abcdefghijklmnopqrstuvwxyz0123456789->"` |
| `<$nom :- caractères>` | tout sauf les caractères listés ; `:- ''` accepte aussi les `/` | `"/fichier/<$chemin :- ''>"` |

- Une capture avec `:+` ou `:-` contient un espace et un `:` : le chemin s'écrit alors entre guillemets dans le fichier `.sans`.
- Une capture s'arrête aussi au texte fixe qui la suit (`/v<$numero :+ 0123456789>.json`) ; deux captures doivent être séparées par un texte fixe.
- Une capture n'est jamais vide : une valeur vide s'écrit `-` dans l'adresse. La valeur est décodée (`%40` → `@`).
- Une adresse qui ne respecte pas le chemin ne correspond pas à la route : `404 Route introuvable`.
- Les `/` répétés ou finaux de l'adresse sont ignorés (`/moi/` désigne `/moi`).
- L'ancienne syntaxe `:nom` est refusée au démarrage, avec un message indiquant la forme à utiliser.

---

## Limites par IP — `@limits`

Le bloc `@limits` d'un fichier générique (sans `@name`) limite le nombre de requêtes qu'une même IP peut envoyer :

```
@limits [
    {
        limit : 300/1m
    }

    {
        path  : [ /connexion, /inscription, /authentification ]
        limit : 10/1m
    }

    {
        path   : /clef
        method : post
        limit  : 3/10m
    }
]
```

| Propriété | Description |
|---|---|
| `limit` | Quota au format `<nombre>/<durée>`, la durée en `s`, `m`, `h` ou `d` (`10/1m`, `3/10m`, `1000/1d`) |
| `path` | Une route ou une liste de routes. Absent : le bloc porte sur toute l'API |
| `method` | Une méthode ou une liste de méthodes (`post`, `[ get, patch ]`). Absent : toutes les méthodes |

- **Un bloc, un compteur** : toutes les routes d'un bloc partagent le même compteur. Dans l'exemple, une IP a droit à 10 requêtes par minute au total sur les trois routes ; pour des compteurs séparés, écrire des blocs séparés.
- Une requête doit respecter **tous** les blocs qui la concernent (le bloc sans `path` et ceux qui citent sa route).
- `path` désigne la route telle qu'elle est déclarée : `/profil/<$id>` couvre tous les identifiants. Un `*` final couvre toutes les routes sous un préfixe (`/profil/*`).
- Un élément de la liste peut être un bloc `{ path, method }`, dont `method` remplace celle du bloc :

  ```
  {
      path  : [ /connexion, { path : /clef, method : post } ]
      limit : 20/10m
  }
  ```

- La propriété [`limit`](#routes-déclarées--routes) d'une route déclarée est un raccourci : elle a son propre compteur, comme un bloc ne contenant que cette route.
- Le bloc sans `path` compte toutes les requêtes adressées aux routes de l'API et les routes inconnues ; les fichiers statiques et les requêtes `OPTIONS` ne sont pas comptés.

Au-delà du quota, la requête reçoit `429 Trop de requêtes` avec un en-tête `Retry-After` (en secondes), avant toute lecture du corps et tout traitement. Une requête refusée n'est pas comptée.

Fonctionnement :

- l'IP est celle de [`$request.ip`](scripts.md#request) ; les adresses IPv6 sont regroupées par préfixe `/64`, un accès IPv6 disposant en général de tout un `/64` ;
- le décompte se fait sur une fenêtre glissante approximée : la fenêtre précédente est pondérée par la part encore couverte, ce qui évite les rafales à la jonction de deux fenêtres ;
- les compteurs sont gardés en mémoire (100 000 au plus, les plus anciens étant supprimés au-delà) et repartent de zéro au redémarrage ;
- au démarrage, les limites sont affichées dans les journaux, ainsi qu'un avertissement pour chaque route de `@limits` qui n'existe pas.

Pour compter autre chose que des requêtes (des échecs de connexion par exemple), voir [`$limit`](scripts.md#limit).


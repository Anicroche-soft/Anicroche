# Modèles — fichiers `.sans`

Un fichier `.sans` décrit une table : ses champs, leurs types, leurs contraintes, ses relations avec d'autres tables, ses règles d'accès et ses scripts. Le cadriciel crée et met à jour la table correspondante en base de données.

---

## Syntaxe

Un modèle est une suite d'**annotations** commençant par `@`, suivies d'une valeur :

```
@name [ comptes, compte ]

@primary [ id ]

@fields [
    {
        name    : id
        type    : char
        size    : 12
        default : auto
    }
]
```

- Une **liste** s'écrit entre crochets `[ … ]`, un **dictionnaire** (paires `clef : valeur`) entre accolades `{ … }`. Un dictionnaire peut aussi s'écrire entre crochets : `@rules [ can_search : ':)' ]`.
- Les éléments sont séparés par des retours à la ligne, des espaces ou des virgules.
- Une valeur contenant des espaces ou des caractères spéciaux (`:`, `#`, `[`, `{`, `,`…) s'écrit entre guillemets `"…"`, `'…'` ou `` `…` ``.
  C'est le cas d'un hook à plusieurs arguments : `prior_update : "$verifier($values, $request)"`.
- Les **commentaires** commencent par `#` et s'étendent jusqu'à la fin de la ligne.
- Le contenu de `@script [ … ]` est du JavaScript, recopié tel quel.
- Un modèle invalide est ignoré (ni table ni routes) : le journal de démarrage indique le fichier, la ligne, la colonne et la cause (``/!\ modèle invalide : `versions.sans` (ligne 28, colonne 24) : …``).

### Annotations

| Annotation | Description |
|---|---|
| [`@name`](#name) | Nom de la table et nom d'entrée |
| [`@primary`](#primary) | Clef primaire |
| [`@unique`](#unique) | Contraintes d'unicité |
| [`@fields`](#fields) | Champs et relations |
| [`@rules`](routes.md#règles-du-modèle--rules) | Règles d'accès et hooks des routes automatiques |
| [`@routes`](routes.md#routes-déclarées--routes) | Routes sur mesure |
| [`@sockets`](routes.md#websockets--sockets) | WebSockets |
| [`@script`](scripts.md) | Fonctions JavaScript du modèle |
| [`@actions`](scripts.md#fichiers-génériques-et-actions) | Actions globales (uniquement dans un fichier générique, sans `@name`) |
| [`@limits`](routes.md#limites-par-ip--limits) | Limites de requêtes (uniquement dans un fichier générique, sans `@name`) |

---

## `@name`

Définit le nom de la table et, optionnellement, son **nom d'entrée** (le nom au singulier d'une ligne de la table). C'est `@name` qui fait d'un fichier un modèle de table : un fichier sans `@name` est [générique](scripts.md#fichiers-génériques-et-actions), et ses éventuels `@primary`, `@unique`, `@fields` et `@rules` sont ignorés (avec un avertissement).

```
@name [ comptes, compte ]
@name comptes
```

- Le premier élément est le nom de la table (lettres, chiffres et `_`). Le nom du fichier n'a pas d'importance.
- Le second élément est le nom d'entrée. S'il est absent, le nom de la table est utilisé.

Le nom d'entrée sert à nommer :

- les clefs étrangères qui pointent vers cette table : `id_<entrée>` (ex. `id_compte`) ;
- les routes portant sur une seule entrée : `POST /compte`, `GET /compte/<$id>` ;
- le premier paramètre des fonctions `$search_one`, `$create_one`, `$update_one` et `$delete_one` (voir [Magasin](magasin.md#nom-dentrée-et-nom-de-table)).

## `@primary`

Déclare la clef primaire de la table. Prend une liste de noms de champs.

```
@primary [ id ]
```

> **Note :** les relations, les routes `/<entrée>/<$clef>` et les clefs étrangères utilisent le premier champ de la clef primaire. Un modèle référencé par une relation doit avoir une clef primaire simple.

## `@unique`

Déclare une ou plusieurs contraintes d'unicité. Chaque contrainte est une liste de champs (une contrainte composite porte sur plusieurs champs à la fois).

```
@unique [
    [ email ]
    [ nom prenom ]
]
```

## `@fields`

Déclare la liste des champs de la table. Chaque champ est un dictionnaire `{ }` contenant ses propriétés. Un champ sans `type` mais avec un `count` est une [relation](#relations).

---

## Propriétés d'un champ

| Propriété | Description |
|---|---|
| `name` | Nom du champ (et de la colonne). **Obligatoire** |
| `type` | [Type](#type) du champ. **Obligatoire**, sauf pour une relation et pour la [colonne d'une relation](#colonne-dune-relation) redéclarée |
| `size` | [Taille](#size) ou longueur autorisée |
| `count` | [Cardinalité](#count) : `1-1` par défaut |
| `default` | [Valeur par défaut](#default) |
| `chars` | Caractères utilisés par `default : auto` |
| `length` | Longueur générée par `default : auto` |
| `rule` | [Règle de validation](#rule) de la valeur |
| `alt` | [Nom alternatif](#alt) du champ dans les corps de requête et les résultats de création |
| `read` | [Valeur lue](#read) à la place de la valeur stockée, sous condition |
| `fallback`, `fallback_default` | [Repli](#fallback--replis) d'un champ de la clef primaire dans les recherches |
| `ref`, `entry` | Table cible et nom d'entrée d'une [relation](#relations) |
| `as` | Nom de la colonne d'une relation `0-N`/`1-N` dans sa table cible, que plusieurs tables sources peuvent partager (voir [`as`](#as--colonne-nommée-et-plusieurs-tables-sources)) |
| `key`, `fields` | Colonne visée et colonnes supplémentaires de la table de jonction d'une relation `N-N` (voir [Tables de jonction](#tables-de-jonction-relation-n-n)) |
| `on` | [Correspondance](#on--relation-sans-clef-étrangère) qui établit une relation sans clef étrangère |
| `can_create`, `prior_create`, `post_create` | Route automatique `POST` (voir [Routes](routes.md#post-entrée--création)) |
| `can_update`, `prior_update`, `post_update` | Route automatique `PATCH` (voir [Routes](routes.md#patch-entréeclef--modification)) |
| `can_search`, `restrict_search`, `prior_search`, `post_search` | Routes automatiques `GET` (voir [Routes](routes.md#get-table-et-get-entréeclef--recherche)) |
| `rev_can_search`, `rev_restrict_search` | Accès à une relation dans le sens inverse (voir [Routes](routes.md#accès-aux-relations)) |
| `shared` | [Document partagé](#documents-partagés--shared) d'un champ `binary`, édité à plusieurs en direct |

### `type`

| Type | Description | Type SQL |
|---|---|---|
| `char` | Texte, de longueur fixe ou variable selon `size` | `CHAR(n)` si la taille est fixe, sinon `VARCHAR(max)` (`VARCHAR(255)` sans `size`) |
| `text` | Texte long | `TEXT` sans `size`, sinon le plus petit type qui contient le maximum (voir [`size`](#size)) |
| `int` | Nombre entier | `INT` |
| `tinyint` | Petit nombre entier (-128 à 127) | `TINYINT` |
| `date` | Date seule | `DATE` |
| `datetime` | Date et heure, en UTC (voir [Valeurs lues](magasin.md#valeurs-lues)) | `DATETIME` |
| `boolean` | Valeur vraie ou fausse | `TINYINT(1)` |
| `binary` | Données binaires (voir ci-dessous) | `LONGBLOB` sans `size`, sinon selon la taille (voir [`size`](#size)) |
| `order` | Position d'une entrée dans son groupe, de 1 au nombre d'entrées, sans trou (voir ci-dessous) | `INT` |
| `hash` | Valeur hachée (non réversible) | voir ci-dessous |
| `crypt` | Valeur chiffrée en AES-256-GCM (réversible) | `BINARY(n)` si la taille est fixe, sinon `VARBINARY(max)` (`VARBINARY(255)` sans `size`) |
| `a/b/c` | Type énuméré : la valeur doit être l'une des valeurs listées. Une barre oblique finale déclare un énuméré à une seule valeur (`page/`) | `VARCHAR` (longueur de la plus longue valeur par défaut) |

Une valeur hors énumération est refusée (code `ENUM_VIOLATION`, réponse `422`).

Toutes les tables sont créées en `utf8mb4` avec l'interclassement binaire `utf8mb4_bin` : les comparaisons de texte (conditions, unicité, jointures) **respectent la casse et les accents** (`Conditions` ≠ `conditions`), et un tri sur du texte suit l'ordre des codes de caractères (`É` après `z`). Une table existante créée avec un autre interclassement est signalée au démarrage ; la réinitialiser la recrée correctement.

#### Champs `hash`

Le hachage dépend de la présence du champ dans `@primary` ou `@unique` :

| Champ | Algorithme | Type SQL sans `size` | Comparaison |
|---|---|---|---|
| Dans `@primary` ou `@unique` | HMAC-SHA256 (déterministe : une même valeur donne toujours le même hash, ce qui permet l'unicité) | `CHAR(64)` | `=`, `!=`, `-{`, `!-{` traduits en SQL |
| Ailleurs | argon2 (non déterministe, adapté aux mots de passe) | `VARCHAR(255)` | `=`, `!=`, `-{`, `!-{` vérifiés ligne par ligne (un argon2 est calculé même quand la valeur stockée est nulle, pour ne pas révéler son absence par la durée de réponse) |

Avec `size`, le type SQL suit la même règle que `char` (la taille porte alors sur la valeur hachée stockée). Une valeur hachée n'est jamais renvoyée en clair.

Chaque calcul argon2 occupe 64 Mio de mémoire : sans.js n'en effectue que 4 à la fois et en met 64 au plus en attente. Au-delà, la requête reçoit `503 Serveur surchargé`, ce qui protège la mémoire du serveur lors d'une rafale de connexions.

#### Champs `crypt`

La valeur est chiffrée avant l'écriture et déchiffrée automatiquement à la lecture. Toutes les comparaisons sont possibles dans une condition, mais elles sont vérifiées ligne par ligne après lecture (elles ne peuvent pas être traduites en SQL).

#### Champs `binary`

Un champ `binary` contient des octets bruts, par exemple l'état d'un document. Les scripts lisent un `Buffer` et peuvent écrire un `Buffer` ou un `Uint8Array` ; toute autre valeur est refusée (code `TYPE_VIOLATION`, réponse `422`). Les routes le transmettent en texte base64, dans les deux sens (voir [Routes](routes.md#valeurs-binaires)).

Une condition sur un champ binaire n'a de sens que pour tester sa présence (`#etat = :o`, `#etat != :o`).

#### Documents partagés — `shared`

Un champ `binary` avec `shared` contient un document [Yjs](https://docs.yjs.dev) à nœuds, décrit par [trame](../../trame/README.md), que plusieurs personnes modifient en même temps par une [WebSocket](routes.md#documents-partagés) ouverte automatiquement :

```
{
    name         : etat
    type         : binary
    size         : 0-8mb
    count        : 0-1
    can_update   : ':)'
    prior_update : $verifier_modification($request)
    shared       : {
        schema : "$schema_document($row)"
        copy   : contenu
    }
}
```

| Propriété | Description |
|---|---|
| `schema` | Fonction du `@script` qui renvoie le schéma de trame du document. Arguments reconnus : `$row` (la ligne), `$request`, `$context`. Renvoyer `null` refuse l'ouverture (`404`) |
| `copy` | Champ `text` du modèle qui reçoit la copie JSON du document (`to_json` de trame), écrite à chaque enregistrement ; facultatif |

Le champ ne s'écrit que par son document : il est ignoré dans le corps des routes `POST` et `PATCH`, et son `can_update` ne sert qu'à donner le droit de modifier le document. Le champ garde l'état complet du document. Sans état, le document est construit à l'ouverture depuis sa copie JSON (par exemple, celle d'une version figée dont l'état a été vidé), sinon il est neuf. Une copie qui n'est pas du JSON n'est jamais écrasée : le document refuse de s'ouvrir tant qu'elle n'a pas été convertie. La taille de l'état est limitée par `size`.

#### Champs `order`

Un champ `order` range les entrées d'un même **groupe** : les entrées qui partagent le reste de la clef primaire. Il doit faire partie de `@primary`, et un modèle n'en a qu'un. La propriété `variants` liste les champs de la clef primaire qui ne comptent pas dans le groupe : les entrées qui ne diffèrent que par ces champs sont des variantes d'une même entrée (versions, traductions…) et partagent sa position.

```
@primary [ id_anicroche, role, position, version, langue, region ]

@fields [
    {
        name       : position
        type       : order
        variants   : [ version, langue, region ]
        can_create : ':)'
        can_update : ':)'
    }
]
```

Ici, les positions des sources sont comptées pour chaque anicroche et chaque rôle, quelles que soient la version et la langue. Le magasin (et donc les routes automatiques) garantit que les positions d'un groupe vont toujours de 1 au nombre d'entrées, sans trou :

- **création** : sans position, l'entrée prend la position qui suit la plus haute de son groupe (1 pour la première). Avec la position d'une entrée existante, elle en devient une variante. Une position au-delà de la suivante est refusée ;
- **modification** : changer la position déplace l'entrée et toutes ses variantes, et décale celles qui se trouvent entre les deux positions. Sur cinq entrées, passer la première en position 3 fait passer la deuxième en 1 et la troisième en 2. Une position plus grande que le nombre d'entrées du groupe est refusée, comme une expression (`position + 1`), un changement simultané d'un champ du groupe, ou un changement de position portant sur plusieurs entrées à la fois ;
- **suppression** : quand la dernière variante d'une position disparaît, les positions suivantes du groupe sont décalées pour refermer le trou.

Une position refusée donne le code `ORDER_VIOLATION` (réponse `422`). Une colonne `order` ajoutée à une table existante place toutes ses entrées en position 1.

Chaque champ `order` a un **identifiant stable**, que le cadriciel ajoute au modèle sous le nom `<champ>_stable_id` (`position_stable_id`, un nom alors interdit dans `@fields`) : un texte aléatoire de 16 caractères, donné à chaque nouvelle entrée et repris par ses variantes, qui ne change pas quand l'entrée se déplace. Il se lit comme le champ `order` (mêmes `can_search` et `restrict_search`), dans les réponses et par la projection, et n'est écrit que par le magasin : c'est par lui qu'une entrée se retrouve quand sa position a pu changer (les [documents partagés](routes.md#documents-partagés) d'une table ordonnée le suivent).

La route automatique [`GET /<table>/<$clef sans order>`](routes.md#get-table-get-entréeclef-et-get-tableclef-sans-order--recherche) renvoie toutes les positions d'un groupe dans l'ordre (`GET /sources/<$id_anicroche>/<$role>/<$version>/<$langue>/<$region>`).

### `fallback` — Replis

Un champ de la clef primaire peut déclarer un **repli** : dans une recherche qui demande une valeur de ce champ, l'entrée qui a cette valeur est renvoyée, ou à défaut celle qui s'en approche le plus. Les entrées mises en concurrence sont celles qui partagent **le reste de la clef primaire** : une seule est gardée pour chacune de ces combinaisons.

| `fallback` | Valeur demandée | Entrée gardée |
|---|---|---|
| `decreasing` | une valeur | la plus grande valeur inférieure ou égale à celle demandée (4, sinon 3, 2, 1…) |
| `increasing` | une valeur | la plus petite valeur supérieure ou égale à celle demandée |
| `list` | une liste ordonnée de préférences | la première valeur de la liste présente, puis celles de `fallback_default`, puis n'importe quelle autre (la plus petite) |

```
@primary [ id_anicroche, role, position, version, langue, region ]

@fields [
    {
        name     : version
        type     : int
        fallback : decreasing
    }

    {
        name             : langue
        type             : char
        size             : 0-3
        fallback         : list
        fallback_default : [ '#is_source_of_anicroche.langue', '' ]
    }

    {
        name             : region
        type             : char
        size             : 0-3
        fallback         : list
        fallback_default : [ '#is_source_of_anicroche.region', '' ]
    }
]
```

Ici, demander la version 4 en `en` donne, pour chaque anicroche, rôle et position, la source de la version 4 ou de la plus récente avant elle ; parmi ses langues, `en`, sinon la langue d'origine de l'anicroche, sinon la source sans langue.

- **Priorité** : quand plusieurs champs ont un repli, celui qui vient le premier dans `@primary` l'emporte. Ci-dessus, la version est choisie d'abord, puis la langue dans cette version, puis la région dans cette langue.
- **`fallback_default`** (`list` uniquement) : valeurs essayées après les préférences demandées, dans l'ordre. Une valeur `'#relation.champ'` (entre guillemets, `#` ouvrant un commentaire) est lue pour chaque entrée à travers une relation, comme dans une [condition](magasin.md#termes).
- **Champ non demandé** : un champ `decreasing` ou `increasing` sans valeur demandée n'est pas résolu (toutes ses valeurs sont gardées). Un champ `list` l'est toujours, avec `fallback_default` seul, sauf si la valeur demandée est `'*'`.
- Les valeurs réelles de l'entrée gardée sont renvoyées : demander la version 4 peut donner une entrée `version : 3`.
- Les replis ne s'appliquent qu'aux recherches qui les demandent : les [routes `GET` automatiques](routes.md#replis), et les fonctions du magasin avec l'option [`fallback`](magasin.md#fallback--replis). Ils ne concernent ni les modifications ni les suppressions, qui visent des clefs exactes.

### `size`

Indique la taille du champ :

| Valeur | Type SQL | Valeur acceptée |
|---|---|---|
| `size : 12` | longueur fixe (`CHAR(12)`) | exactement 12 caractères au minimum et au maximum |
| `size : 1-64` | longueur variable (`VARCHAR(64)`) | de 1 à 64 caractères |
| `size : 0-256` | longueur variable (`VARCHAR(256)`) | de 0 à 256 caractères (texte vide autorisé) |

Un nombre peut porter une unité : `b` (par défaut), `kb`, `mb` ou `gb`, multiples de 1024 (`size : 0-8mb`). La taille de `text` et de `binary` choisit le type SQL, le plus petit qui contient le maximum :

| Type | Maximum | Type SQL |
|---|---|---|
| `text` | aucun | `TEXT` (64 Kio) |
| `text` | jusqu'à 16 383 caractères | `TEXT` |
| `text` | jusqu'à 4 194 303 caractères | `MEDIUMTEXT` (16 Mio) |
| `text` | au-delà | `LONGTEXT` (4 Gio) |
| `binary` | aucun | `LONGBLOB` (4 Gio) |
| `binary` | jusqu'à 255 octets | `BINARY(n)` si la taille est fixe, sinon `VARBINARY(max)` |
| `binary` | jusqu'à 65 535 octets | `BLOB` |
| `binary` | jusqu'à 16 777 215 octets | `MEDIUMBLOB` |
| `binary` | au-delà | `LONGBLOB` |

Un caractère occupant jusqu'à 4 octets en `utf8mb4`, la taille d'un `text` est comptée quatre fois. Sans taille, un `text` reste limité à 64 Kio par MySQL, sans que sans.js ne le vérifie : un texte qui peut être long doit déclarer sa taille. MySQL et MariaDB limitent aussi les valeurs longues (`max_allowed_packet`, et pour InnoDB, une valeur longue de plus de 10 % de `innodb_log_file_size`), et le corps d'une requête est limité par [`body_limit`](demarrage.md) : la taille déclarée doit en tenir compte.

La longueur des valeurs est vérifiée à chaque écriture (création et mise à jour) ; une valeur hors limites est refusée (code `SIZE_VIOLATION`, réponse `422`) :

- la **longueur minimale** est vérifiée sur la valeur brute, pour tous les champs (y compris `hash` et `crypt`) ;
- la **longueur maximale** n'est vérifiée que pour les champs non traités, car pour `hash` et `crypt` elle porte sur la valeur stockée.

La longueur est comptée en caractères (points de code Unicode), et en octets pour `binary`.

### `count`

Indique la cardinalité du champ ou de la relation :

| `count` | Champ | Relation |
|---|---|---|
| `1-1` *(défaut)* | Valeur obligatoire (`NOT NULL`) | Une entrée liée obligatoire |
| `0-1` | Valeur optionnelle (`NULL` autorisé) | Zéro ou une entrée liée |
| `0-N` | — | Zéro ou plusieurs entrées liées |
| `1-N` | — | Une ou plusieurs entrées liées (le minimum n'est pas vérifié) |
| `N-N` | — | Relation plusieurs-à-plusieurs, avec table de jonction |

### `default`

| Valeur | Effet |
|---|---|
| `auto` | Identifiant aléatoire généré par le cadriciel (voir `chars` et `length`). Si le champ est dans `@primary` ou `@unique`, l'unicité est vérifiée en base |
| `now` | Date ou date-heure courante (valeur par défaut SQL) |
| `now+30d`, `now + 15m` | Date-heure courante décalée (unités `s`, `m`, `h`, `d`) |
| `$autre_champ` | Copie de la valeur brute d'un autre champ, avant hachage ou chiffrement |
| autre valeur | Valeur par défaut SQL littérale (ex. `default : 6`, ou `default : ''` pour un texte vide) |

`auto` et `$autre_champ` sont calculés par le cadriciel lors de l'insertion : ils ne sont pas inscrits dans la base.

### `chars` et `length`

Pour `default : auto`, `chars` liste les caractères utilisés (avec des plages `A-Z`) et `length` la longueur générée :

```
{
    name    : clef
    type    : hash
    size    : 1-256
    chars   : [0-9]
    length  : 9
    default : auto
}
```

Par défaut, les caractères sont `A-Z0-9` et la longueur est la taille maximale du champ (`size`), ou 12.

### `rule`

Une expression [augure](magasin.md#expressions-augure) que la valeur doit vérifier à chaque écriture. Les valeurs des champs sont accessibles par `$<nom_du_champ>` (valeurs brutes, avant hachage ou chiffrement ; un champ absent vaut `:x`).

```
{
    name : identifiant
    type : char
    size : 1-65
    rule : "$identifiant ~= /^[a-z0-9-]+$/"
}
```

- En création, toutes les règles du modèle sont vérifiées. Un champ absent y prend sa valeur par défaut littérale (`default : fr`), celle que la base lui donnera ; un default calculé (`auto`, `$autre_champ`) est résolu avant la vérification, et un champ à `now` ou sans default vaut `:x`.
- En mise à jour, seules les règles des champs modifiés sont vérifiées ; les autres champs ont leur valeur actuelle (les champs hachés non modifiés valent `:x`).
- La règle d'un champ facultatif (`count : 0-1`) sans valeur n'est pas vérifiée.

Une valeur qui ne respecte pas sa règle est refusée (code `RULE_VIOLATION`, réponse `422`).

### `alt`

Nom sous lequel le champ est lu dans le corps des requêtes `POST` et `PATCH` automatiques et dans les données passées à `$create_one`. Il est aussi utilisé pour renvoyer, dans le résultat de la création, la valeur brute d'un champ haché :

```
{
    alt     : jeton
    name    : hachage_jeton
    type    : hash
    size    : 1-256
    default : auto
}
```

`$create_one('session', { … })` renvoie alors `jeton` (la valeur générée, en clair) en plus de `hachage_jeton` (la valeur stockée).

### `read`

Valeur renvoyée à la place de la valeur stockée quand une expression [augure](magasin.md#expressions-augure) est vraie : `when` donne l'expression, `value` la valeur. Le remplacement a lieu à chaque lecture par le magasin (`$search_one`, `$search_all`, routes `GET`, relations projetées), sans écrire en base. L'expression voit les valeurs de la ligne sous la forme `$<nom_du_champ>` (déchiffrées, avant tout remplacement) ; un champ non lu vaut `:x`.

```
{
    name    : acces
    type    : prive/partage/programme/public
    default : prive
    read    : {
        when  : "$acces = programme & $date_parution <= now"
        value : public
    }
}
```

Les conditions, traduites en SQL, portent sur la valeur stockée : `#acces = public` ne trouve pas une ligne lue `public` par `read`. Une condition qui doit en tenir compte reprend l'expression (`#acces = public | ( #acces = programme & #date_parution <= now )`).

---

## Relations

Un champ sans `type` et avec un `count` déclare une relation vers un autre modèle :

```
@fields [
    {
        name  : contacts      # nom de la relation
        ref   : coordonnees   # table cible (par défaut : le name)
        entry : contact       # nom de l'entrée liée (optionnel)
        count : 0-N
    }
]
```

| Propriété | Description |
|---|---|
| `name` | Nom de la relation, utilisé dans les projections (`select`) et les conditions (`#contacts.type`) |
| `ref` | Nom de la table cible. Sans `ref`, le `name` est utilisé |
| `entry` | Nom de l'entrée liée : nomme la clef étrangère d'une relation `0-1`/`1-1`, l'entrée de la table de jonction d'une relation `N-N`, et la relation inverse |
| `as` | Nom de l'entrée source dans la table cible d'une relation `0-N`/`1-N` : nomme sa clef étrangère `id_<as>` (voir [`as`](#as--colonne-nommée-et-plusieurs-tables-sources)) |
| `count` | Cardinalité, qui détermine la structure générée (voir ci-dessous) |

### Structure générée

| `count` | Structure | Clef étrangère |
|---|---|---|
| `0-N`, `1-N` | Colonne `id_<as ou entrée source>` ajoutée dans la **table cible** | `ON DELETE RESTRICT` (vérifié par le magasin quand plusieurs tables partagent un `as`) |
| `0-1`, `1-1` | Colonne `id_<entry ou entrée cible>` ajoutée dans la **table source** (`NULL` autorisé si `0-1`) | `ON DELETE RESTRICT` |
| `N-N` | Table de jonction | `ON DELETE CASCADE` |

Les clefs étrangères sont de vraies contraintes en base (`ON UPDATE CASCADE`) :

- `RESTRICT` : une entrée encore référencée ne peut pas être supprimée (réponse `409` sur les routes automatiques) ;
- `CASCADE` : la suppression d'une entrée supprime ses lignes dans les tables de jonction ;
- une référence vers une entrée inexistante est refusée (réponse `422` sur les routes automatiques).

### Colonne d'une relation

La colonne d'une relation peut être redéclarée dans `@fields` de la table qui la porte, sous le même nom, pour lui donner d'autres propriétés (`can_create`, `rule`, hooks…) ou la citer dans `@primary`. Sans `type` ni `count`, elle prend le type de la clef primaire visée :

```
# sources.sans (la relation sources est déclarée dans anicroches.sans)
@primary [ id_anicroche, role, position ]

@fields [
    {
        name         : id_anicroche
        can_create   : ':)'
        prior_create : $verifier_source($values)
    }
]
```

Une telle colonne n'accepte ni `size` ni les propriétés d'une relation (`ref`, `entry`, `on`, `as`), et une colonne sans type qu'aucune relation n'ajoute empêche le démarrage. Redéclarée avec un `type`, la colonne garde ce type : il est signalé au démarrage s'il ne peut pas recevoir toutes les valeurs de la clef visée.

### `as` — Colonne nommée et plusieurs tables sources

Sur une relation `0-N`/`1-N`, `as` remplace l'entrée source dans le nom de la colonne ajoutée à la table cible : `as : auteur` ajoute `id_auteur` au lieu de `id_compte`.

Plusieurs tables peuvent déclarer une relation vers une même table avec le même `as` : chaque entrée de la cible appartient alors à une entrée de **l'une** de ces tables.

```
# comptes.sans                       # profils.sans
{                                    {
    name  : parametres                   name  : parametres
    count : 0-N                          count : 0-N
    as    : proprietaire                 as    : proprietaire
}                                    }
```

La table cible reçoit deux colonnes :

| Colonne | Type | Contenu |
|---|---|---|
| `id_<as>` | Réunion des types des clefs visées : `char(12)` et `char(15)` donnent un texte de 12 à 15 caractères ; des types d'autres familles que `char`/`varchar` doivent être identiques | Clef de l'entrée source |
| `type_<as>` | Énuméré des entrées sources (`compte/profil`) | Table de l'entrée source |

Les deux sont à renseigner à la création (`{ id_proprietaire, type_proprietaire : compte, … }`), et peuvent être redéclarées sans type (voir [Colonne d'une relation](#colonne-dune-relation)), par exemple pour les citer dans `@primary`.

Chaque relation se traverse comme les autres, dans les deux sens (`parametres` depuis un compte, `is_parametre_of_compte` depuis un paramètre) : elle ne lie que les entrées dont `type_<as>` désigne sa table. Une clef étrangère vers plusieurs tables n'existe pas en base : le magasin (et donc les routes automatiques) vérifie lui-même les références, avec les mêmes réponses :

- une entrée de la cible doit appartenir à une entrée existante de la table que désigne `type_<as>` (`422` sinon), à la création comme à la modification de `id_<as>` ou de `type_<as>` ;
- une entrée source encore référencée ne peut être ni supprimée ni changer de clef (`409`, comme `RESTRICT`).

Une table ne peut avoir qu'une relation d'un même `as` vers une même table. `as` n'est accepté ni sur une relation `0-1`/`1-1` ou `N-N`, ni avec `on`, `key` ou `fields`. Avec une seule table source, `as` ne fait que nommer la colonne, qui reste une vraie clef étrangère.

### `on` — Relation sans clef étrangère

Par défaut, une relation lie les entrées dont la clef étrangère (`id_<entrée>`) est égale à la clef primaire de l'autre table. `on` établit à la place la relation par une **correspondance** entre leurs champs : aucune colonne ni clef étrangère n'est créée.

```
# modèle profils (entrée : profil)
{
    name  : derives
    entry : derive
    ref   : profils
    count : 0-N
    on    : { identifiant : "<identifiant>.*" }
}
```

Ici, les dérivés du profil `anicroche` sont les profils dont l'identifiant commence par `anicroche.` (`anicroche.royaume`…).

`on` associe à chaque champ de la **table cible** un modèle :

| Dans le modèle | Signification |
|---|---|
| `<champ>` | Valeur d'un champ de la **table source** |
| `*` | N'importe quelle suite de caractères, même vide |
| autre texte | Texte à l'identique (sans `\`) |

- Sans `*`, le champ cible doit être égal au modèle (`{ id_auteur : "<id>" }` équivaut à la relation par défaut, sans clef étrangère) ; avec `*`, il doit lui ressembler (`LIKE`, où les `%` et `_` des valeurs de la source ne comptent pas comme des jokers).
- Plusieurs champs cibles doivent tous correspondre.
- Un champ sans valeur (`NULL`) ne correspond à rien.
- Les champs cités ne peuvent être ni hachés ni chiffrés.
- La relation se traverse comme les autres, dans les conditions (`#derives.identifiant`) et les projections (`select: 'derives.identifiant'`), dans les deux sens (`is_derive_of_profil`), avec les mêmes règles d'accès (`can_search`, `rev_can_search`…). Le sens direct d'une relation `0-N`/`1-N` donne une liste, son sens inverse une entrée unique (la première, si plusieurs correspondent).
- Comme rien ne lie les entrées en base, rien n'en garantit l'intégrité : une entrée peut être supprimée même si d'autres lui correspondent.
- `on` n'est accepté ni sur une relation `N-N`, ni avec `key` ou `fields`.

### Tables de jonction (relation `N-N`)

Une relation `N-N` génère une table de jonction :

| Élément | Nom |
|---|---|
| Table | `<name de la relation>_<table source>` |
| Entrée | `<entry ou entrée cible>_<entrée source>` |
| Colonnes | `id_<entrée source>` et `id_<entrée cible>`, de même type que les clefs primaires correspondantes |
| Clef primaire | composite, sur les deux colonnes |

```
# modèle profils (entrée : profil)
{
    name  : gerants
    entry : gerant
    ref   : comptes      # entrée : compte
    count : N-N
}
```

génère la table `gerants_profils` (entrée `gerant_profil`) avec les colonnes `id_profil` et `id_compte`. Elle s'utilise avec les fonctions du magasin comme n'importe quel modèle :

```javascript
await $create_one('gerant_profil', { id_profil: profil.id, id_compte: compte.id })
```

> **Note :** une relation `N-N` d'une table vers elle-même n'est pas prise en charge (les deux colonnes auraient le même nom).

#### `key` — Relation vers un groupe de lignes

Par défaut, la jonction vise la clef primaire de la table cible. Quand celle-ci est composée, `key` désigne sa **première colonne** : la relation vise alors toutes les lignes partageant cette valeur (un *groupe*), par exemple toutes les langues et versions d'un même texte.

```
# modèle textes
@primary [ id, langue, region, version ]
```

```
# modèle anicroches
{
    name  : textes
    key   : id
    count : N-N
}
```

La colonne `id_texte` de la jonction prend le type de `textes.id`. Une telle relation n'a pas de clef étrangère en base (une clef étrangère vers une colonne non unique n'est pas standard) : le magasin vérifie lui-même les références, avec les mêmes réponses que pour une clef étrangère :

- une ligne de jonction doit viser un groupe existant (`422`) ;
- la dernière ligne d'un groupe encore visé par une jonction ne peut ni être supprimée, ni changer de valeur de `key` (`409`).

Une projection de la relation renvoie toutes les lignes de chaque groupe lié. `key` n'est accepté que sur une relation `N-N`.

#### `fields` — Colonnes supplémentaires

`fields` ajoute des colonnes à la table de jonction, déclarées comme des [champs](#propriétés-dun-champ) ordinaires :

```
{
    name   : textes
    key    : id
    count  : N-N
    fields : [
        { name : role , type : char , size : 1-32 }
    ]
}
```

La clef primaire de la jonction reste composée des deux identifiants. Les colonnes supplémentaires :

- se renseignent à la création de la ligne de jonction : `$create_one('texte_anicroche', { id_anicroche, id_texte, role : 'contenu' })` ;
- s'utilisent dans les conditions à travers la relation, comme un champ de la cible : `#textes.role = contenu` ;
- sont ajoutées à chaque entrée liée dans les projections (`select: 'textes'` donne des textes portant aussi `role`). Les citer dans `select` (`'textes.role,contenu'`) est permis.

`fields` n'est accepté que sur une relation `N-N`.

### Nommage des relations

Une relation est accessible des deux côtés, dans les projections (`select`) et les conditions :

| Sens | Nom | Exemple (depuis `profils.gerants` vers `comptes`) |
|---|---|---|
| Direct (depuis la table source) | `name` de la relation | `gerants` depuis `profils` |
| Inverse (depuis la table cible) | `is_<entry ou entrée cible>_of_<table source ou entrée source>` | `is_gerant_of_profils` ou `is_gerant_of_profil` depuis `comptes` |

Le résultat d'une projection est une liste, sauf pour le sens direct d'une relation `0-1`/`1-1` et le sens inverse d'une relation `0-N`/`1-N`, qui donnent une entrée unique (ou `null`).

---

## Exemple complet

```
@name [ profils, profil ]

@primary [ id ]

@unique [
    [ identifiant ]
]

@fields [
    {
        name       : id
        type       : char
        size       : 15
        chars      : [A-Z0-9]
        default    : auto
        can_search : ':)'
    }

    {
        name         : identifiant
        type         : char
        size         : 1-32
        rule         : "$identifiant ~= /^[a-z0-9-]+$/"
        can_create   : ':)'
        can_search   : ':)'
        prior_create : $verifier_identifiant($values)
    }

    {
        name       : pseudonyme
        type       : char
        size       : 1-64
        can_create : ':)'
        can_update : ':)'
        can_search : ':)'
    }

    {
        name       : date_creation
        type       : date
        default    : now
        can_search : ':)'
    }

    {
        name           : gerants
        entry          : gerant
        ref            : comptes
        count          : N-N
        rev_can_search : "$context.compte"
    }
]

@rules [
    can_search      : "$context.compte"
    restrict_search : "#gerants.id = $context.compte.id"
    restrict_update : "#gerants.id = $context.compte.id"
    can_delete      : "$context.compte"
    restrict_delete : "#gerants.id = $context.compte.id"
    post_search     : $journaliser_recherche($results)
]

@script [
    $verifier_identifiant = async ($values) =>
    {
        const existant = await $search_one('profil', `#identifiant = $values.identifiant`, { $values })
        if (existant)
            return $indicate(409, 'Identifiant déjà utilisé')
    }

    $journaliser_recherche = ($results) =>
    {
        console.log(`${$results.length} profil(s) renvoyé(s)`)
    }
]
```

Avec ce modèle :

- `GET /profils` et `GET /profil/<$id>` ne répondent qu'à un utilisateur connecté (`$context.compte` est rempli par une action `prior_respond`, voir [Scripts](scripts.md#fichiers-génériques-et-actions)) et ne renvoient que les profils qu'il gère ;
- `POST /profil` crée un profil à partir de `identifiant` et `pseudonyme` ;
- `PATCH /profil/<$id>` modifie le `pseudonyme` d'un profil géré par l'utilisateur ;
- `DELETE /profil/<$id>` supprime un profil géré par l'utilisateur (ses lignes de `gerants_profils` sont supprimées en cascade) ;
- depuis `comptes`, la relation inverse `is_gerant_of_profils` est accessible à un utilisateur connecté.

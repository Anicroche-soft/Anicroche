# trame

Moteur de documents collaboratifs à nœuds, sur [Yjs](https://docs.yjs.dev). Il est écrit une fois et exécuté à l'identique par l'API (sans.js) et par le site (avec.js) : tous calculent le même arbre à partir du même document, même après des modifications simultanées ou faites hors connexion.

Il n'a aucune dépendance : l'application lui fournit Yjs et le schéma de ses documents.

```javascript
import * as Y           from 'yjs'
import { create_trame } from 'trame'

const trame = create_trame(Y, schema)
const doc   = new Y.Doc()
trame.init(doc)
const id = trame.add(doc, { type: 'texte' })
trame.to_json(doc)
```

Yjs est passé en paramètre pour qu'une seule copie en soit chargée : deux copies ne reconnaissent pas les types l'une de l'autre.

---

## Schéma

```javascript
{
    version    : 1,
    nodes      : {
        root  : { children: [ 'texte' ], max_children: 1 },
        texte : {
            properties : {
                contenu : { type: 'rich_text', blocks: [ 'paragraphe' ], max_blocks: 1, marks: [] }
            }
        }
    },
    migrations : { 2: (doc, Y) => { … } }
}
```

| Clef | Description |
|---|---|
| `version` | Version du schéma (`1` par défaut), enregistrée dans chaque document |
| `nodes` | Types de nœuds. `root` (la racine) est obligatoire et ne peut être l'enfant d'aucun nœud |
| `migrations` | Fonctions qui font passer un document à chaque version (voir [`migrate`](#serveur)) |

Un type de nœud décrit :

| Clef | Défaut | Description |
|---|---|---|
| `children` | aucun | Types de nœuds acceptés comme enfants |
| `min_children` | `0` | Nombre d'enfants créés par `init` dans un document neuf, du premier type de `children` (pour la racine seulement) |
| `max_children` | illimité | Nombre maximal d'enfants |
| `properties` | aucune | Propriétés du nœud, par nom |
| `child_properties` | aucune | Options imposées aux propriétés simples de ses enfants, quel que soit leur type : `{ positionne: { fixed: true }, largeur_mode: { values: [ 'fixe', 'contenu' ] } }`. Seules les options données (`default`, `fixed`, `values`, `min`, `max`) remplacent celles de la propriété de l'enfant ; une valeur par défaut qui n'est plus permise devient la première valeur permise. Un enfant déplacé suit les options de son nouveau parent |

Une propriété est d'un de ces types :

| Type | Options | Valeur |
|---|---|---|
| `rich_text` | `blocks` (types de blocs permis au premier niveau, le premier bloc en ligne par défaut ; au moins un), `containers` (blocs qui contiennent d'autres blocs, avec les types qu'ils permettent : `{ liste_puces: [ 'element_liste' ], element_liste: [ 'paragraphe', 'liste_puces' ] }` ; les autres ont un contenu en ligne), `max_blocks`, `marks` (types de marques permis ; aucun par défaut) | Texte riche : un `Y.XmlFragment` |
| `text`, `number`, `boolean` | `default` ; `fixed` (valeur imposée, quelle que soit la valeur stockée) ; `values` (valeurs permises d'un texte) ; `min` et `max` (bornes d'un nombre) | Valeur simple |
| `list` | `fields` (champs de chaque élément, par nom : des propriétés simples ou des listes ; au moins un) ; `min_items` (la liste lue est complétée d'éléments aux valeurs par défaut, créés à leur première modification, et ne descend pas en dessous par `list_remove`) ; `max_items` ; `default` (éléments de la liste tant qu'elle n'a jamais été écrite, un seul pouvant être donné sans crochets : la première modification l'écrit avec eux, et une liste vidée reste vide) ; `fixed` (liste imposée, `[]` pour n'en permettre aucune) | Liste d'éléments : un `Y.Array` de `Y.Map`, créé au premier ajout (une liste dans un élément : un `Y.Array` dans son `Y.Map`) |

Les nombres peuvent être écrits en texte, et une liste d'un seul élément sans crochets : le schéma peut venir d'un fichier adn. Un schéma invalide fait échouer `create_trame` avec un message qui désigne la clef fautive. Les noms `id`, `type`, `parent`, `order`, `hidden`, `locked` et `children` sont réservés.

---

## Document

Un document Yjs contient deux cartes :

- `meta` : `version`, la version du schéma du document, et `instance`, son identifiant, posé par le serveur à la création et renouvelé à chaque reconstruction depuis une copie JSON (`from_json`) : les éléments Yjs d'un document reconstruit ne sont plus ceux de l'ancien, et une copie gardée ailleurs (dans le navigateur) ne doit se fusionner qu'avec la même instance ;
- `nodes` : les nœuds, **à plat**, par identifiant. Chaque nœud est un `Y.Map` : `type`, `parent` (identifiant), `order` (voir [Ordres](#ordres)), `hidden` et `locked` (présents seulement s'ils sont vrais), et ses propriétés.

La racine a l'identifiant `root` (exporté sous le nom `ROOT`). Les autres identifiants ont 12 caractères tirés au hasard.

Stocker l'arbre à plat, chaque nœud désignant son parent, permet à Yjs de fusionner les déplacements simultanés : un nœud n'a jamais deux parents, au pire un cycle, que l'arbre résolu casse.

### Arbre résolu

L'arbre que chacun affiche est calculé à partir du document, sans rien écrire. Il ne dépend que du contenu du document, jamais de l'ordre d'arrivée des modifications :

- un nœud de type inconnu (venu d'une version plus récente) est ignoré, mais pas effacé ;
- un nœud dont le parent n'existe pas (supprimé entre-temps) ou est ignoré est rattaché à la racine ;
- un cycle (A déplacé dans B pendant que B l'est dans A) est cassé en rattachant à la racine celui de ses nœuds qui a le plus petit identifiant ;
- un nœud que son parent n'accepte pas est rattaché à la racine, ou ignoré si elle ne l'accepte pas non plus ;
- au-delà de `max_children`, les derniers enfants sont ignorés ;
- les enfants sont rangés par ordre, deux ordres égaux étant départagés par l'identifiant.

Seul le serveur écrit ces corrections (voir [`repair`](#serveur)) : des clients qui les écriraient chacun de leur côté pourraient se contredire.

### Ordres

Un ordre est un nombre de ]0, 1[ écrit en base 62 sans « 0, » (`V` vaut 0,5) : entre deux ordres, il en existe toujours un autre, ce qui permet d'insérer ou de déplacer un nœud sans toucher à ses voisins. Les ordres se comparent comme des textes. Aux bouts d'une liste, un nouvel ordre avance ou recule d'un chiffre : ajouter sans cesse à la fin n'allonge l'ordre que d'un caractère toutes les trente fois environ.

### Texte riche

Une propriété `rich_text` est un `Y.XmlFragment`, celui qu'utilise y-prosemirror : un `Y.XmlElement` par bloc, nommé par son type, contenant des `Y.XmlText` dont les attributs de mise en forme sont les marques (`{ gras: {} }`). Sa copie JSON suit le format de ProseMirror :

```javascript
[
    { type: 'paragraphe', content: [
        { type: 'text', text: 'Du texte ' },
        { type: 'text', text: 'en gras', marks: [ { type: 'gras' } ] }
    ] }
]
```

Une propriété simple se lit de même : sa valeur imposée (`fixed`) si elle en a une, sinon la valeur stockée si elle est du bon type et permise (ramenée entre `min` et `max` pour un nombre), sinon sa valeur par défaut. À la création d'un nœud (`add`, `from_json`), seules les valeurs choisies sont enregistrées, jamais une valeur imposée ni une valeur égale à la valeur par défaut : un changement du schéma (valeur par défaut, contrainte levée) s'applique ainsi aux documents existants.

Une liste se lit comme une liste d'objets, un par élément (ceux de sa valeur par défaut tant qu'elle n'a jamais été écrite ; à la création d'un nœud, une liste égale à sa valeur par défaut n'est pas enregistrée), dont chaque champ se lit comme une propriété simple, ou comme une liste (un élément illisible a les valeurs par défaut de ses champs), au plus `max_items`. Ses éléments s'ajoutent et se modifient chacun de leur côté : deux modifications simultanées de champs différents, ou d'éléments différents, se conservent toutes deux. Une liste dans un élément se remplace en entier (`list_update`) : de deux modifications simultanées de la même, la dernière l'emporte.

La lecture d'un texte riche respecte la propriété, quel que soit le contenu reçu :

- un bloc qui n'est pas permis à son niveau devient un bloc en ligne permis, son texte gardé ; s'il contient des blocs, ce sont eux qui prennent sa place (une liste lue là où seuls des paragraphes sont permis donne ses paragraphes) ;
- à un niveau sans bloc en ligne (une liste, qui ne contient que des éléments), un contenu en ligne est enveloppé dans le premier conteneur qui y mène (un élément, puis un paragraphe) : depuis chaque niveau, un bloc en ligne doit être atteignable ;
- une marque non permise disparaît ; une marque peut avoir des attributs (`{ type: 'lien', attrs: { href } }`) ;
- les blocs au-delà de `max_blocks` rejoignent le dernier bloc permis, avec le texte des blocs qu'ils contiennent, séparés par une espace.

---

## Fonctions

`create_trame(Y, schema)` renvoie :

| Fonction | Description |
|---|---|
| `resolve(doc)` | Arbre résolu : `{ root, nodes, ignored }`. Chaque nœud est `{ id, type, map, parent, children }` (`map` : son `Y.Map`) ; `ignored` donne la raison de chaque nœud ignoré (`unknown_type`, `refused`, `too_many_children`) |
| `to_json(doc)` | Copie JSON : `{ version, root }`, chaque nœud étant `{ id, type, hidden?, locked?, <propriétés>, children? }` (`children` pour un type qui en accepte) |
| `add(doc, { type, parent, index, properties })` | Ajoute un nœud (sous la racine et à la fin par défaut, `index` étant sa position parmi les enfants) et renvoie son identifiant |
| `move(doc, id, parent, index)` | Déplace un nœud |
| `remove(doc, id)` | Supprime un nœud et ses descendants |
| `instance(doc)` | Identifiant d'instance du document (`null` s'il n'en a pas) |
| `read(doc, id, nom)` | Valeur d'une propriété simple d'un nœud, lue comme dans `to_json` |
| `list_insert(doc, id, nom, index, valeurs)` | Ajoute un élément à une liste (à la fin par défaut, `index` étant sa position), avec les champs donnés, après avoir créé les éléments que la liste n'avait qu'à la lecture (`min_items`) ; renvoie `false` si la liste est imposée ou pleine (`max_items`) |
| `list_update(doc, id, nom, index, valeurs)` | Modifie des champs d'un élément (`null` : valeur par défaut ; une liste, donnée en tableau d'objets, remplace celle de l'élément) |
| `list_remove(doc, id, nom, index)` | Supprime un élément |
| `list_move(doc, id, nom, depuis, vers)` | Déplace un élément (`vers` : son rang une fois retiré de sa place ; recréé à sa nouvelle place : une modification simultanée de l'élément déplacé est perdue), après avoir créé les éléments que la liste n'avait qu'à la lecture (`min_items`) |
| `properties(doc, id)` | Propriétés d'un nœud, par nom, avec les options que son parent impose (`child_properties`) |
| `schema`, `version` | Le schéma lu et sa version |

`order_between(avant, apres)` (exportée à part) renvoie un ordre strictement entre deux autres (`null` : début ou fin).

### Serveur

| Fonction | Description |
|---|---|
| `init(doc)` | Prépare un document neuf : version, instance, racine et ses `min_children` premiers enfants ; sur un document existant, ne complète que ce qui manque |
| `from_json(doc, json)` | Remplit un document neuf depuis une copie JSON (conversion, nouveau brouillon d'une version figée) |
| `repair(doc)` | Écrit les rattachements de l'arbre résolu (les nœuds ignorés restent tels quels) et renvoie le nombre de nœuds corrigés |
| `migrate(doc)` | Passe le document à la version du schéma par ses `migrations`, et renvoie `false` sans rien changer s'il vient d'une version plus récente |

Ces fonctions écrivent avec l'origine de transaction `'trame'`.

---

## Essais

```sh
npm install
npm test
```

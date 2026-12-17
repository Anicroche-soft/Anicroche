# Modèles — fichiers `.avec`

Un fichier `.avec` décrit un fragment d'interface réutilisable. Il est composé de **blocs** organisés par **indentation** (espaces uniquement — les tabulations sont interdites). Les blocs plus indentés sont les enfants du bloc précédent.

Les **commentaires** commencent par `#` et s'étendent jusqu'à la fin de la ligne. Une ligne de commentaire peut être indentée comme les blocs qui l'entourent, et un commentaire peut aussi suivre un bloc sur sa ligne, à condition d'en être séparé par un espace. Son contenu (apostrophes, crochets…) est ignoré par l'analyseur. Les lignes vides ou blanches sont également ignorées.

Un `#` placé dans une chaîne (`"n° #3"`), dans une balise (`<div #mon-id>`) ou entre crochets (`@style [ … ]`, arguments) n'ouvre pas de commentaire.

```
# Ceci est un commentaire
<div>
    "Bonjour" # Ceci aussi
```

Un bloc peut être :
- une [instruction](#instructions-) (commence par `@`)
- une [balise HTML](#balises-html) (commence par `<`)
- un [texte](#textes) (entre guillemets `"`, `'` ou `` ` ``)
- un [appel de modèle](#appels-de-modèles) (nom du modèle)

---

## Instructions `@`

### `@style`

Déclare les styles CSS du modèle. Ils sont injectés dans la page au montage du modèle et retirés à son démontage.

Les commentaires CSS `/* … */` y sont permis : leur contenu (apostrophes, parenthèses, crochets…) est ignoré par l'analyseur.

```
@style [
    .ma-classe {
        color: red;
    }
]
```

### `@script`

Déclare du code JavaScript exécuté une fois lors du premier chargement d'une instance de modèle. Typiquement utilisé pour initialiser des variables de scope ou déclarer des fonctions.

Le bloc `@script` est du JavaScript standard : il utilise `true`, `false` et `null` comme n'importe quel code JS, et les chaînes `:)`, `:(`, `:x` ou `:o` y restent de simples textes.

Les commentaires JavaScript `// …` et `/* … */` y sont permis, ainsi que les caractères échappés dans les chaînes (`'l\'été'`) : l'analyseur n'en tient pas compte pour repérer la fin du bloc. Seul le contenu des expressions régulières littérales (`/…/`) n'est pas reconnu : une apostrophe ou un crochet y reste à éviter, ou à écrire dans une chaîne passée à `new RegExp(…)`.

```
@script [
    $compteur = 0

    $incrementer = () => { $compteur++ }
]
```

> **Note :** `@script` est exécuté une seule fois **par instance de modèle** (c'est-à-dire par scope). Les variables déclarées dans `@script` sont accessibles à cette instance et à tous ses enfants. Pour du code lié à un nœud DOM spécifique, utiliser les événements `@mount` / `@unmount`.

#### Attendre des données avant l'affichage — `await`

Un `@script` peut utiliser `await` à son premier niveau : le modèle n'est alors construit qu'**à la fin du script**. D'ici là, le [modèle d'attente](#types-de-chargement) (`?nom`) déclaré dans le bloc qui l'appelle est affiché ; si le script échoue (exception après un `await`), le modèle de repli (`!nom`) le remplace. Sans modèle d'attente dans le bloc, rien n'est affiché jusqu'à la fin du script.

```
@script [
    $article = null

    const reponse = await $search(`article/${$id}`)
    $article = reponse.data
]

<h1>
    "$article.titre"
```

- Pour un modèle différé (`-nom`), le modèle d'attente affiché pendant le chargement du fichier reste en place jusqu'à la fin du script : une page appelée par un routeur ne s'affiche qu'avec ses données.
- Un modèle d'attente n'est jamais remplacé par lui-même : quand le contenu qui le remplace commence par un modèle qui attend à son tour avec le **même** modèle d'attente (même nom, mêmes arguments), celui-ci reste affiché, sans transition, jusqu'à la fin de cette seconde attente. Un routeur dont le script attend le démarrage de l'application (`await $demarrage`) affiche ainsi un seul écran de chargement jusqu'à la page demandée, données comprises. Seul le premier modèle construit dans ce contenu peut le reprendre : rien de visible ne doit le précéder.
- Seul un `await` du premier niveau retarde le modèle : un `await` placé dans une fonction que le script définit (`$envoyer = async () => { await … }`) ne change rien.
- Un modèle retiré pendant que son script attend (navigation…) n'est pas construit.
- Les actions ajoutées par `$add_action` après le premier `await` ne sont pas retirées avec le modèle : les ajouter avant.

### Affectations des variables `$`

Les variables dont le nom commence par `$` sont des variables d'instance liées au scope du modèle. Par défaut, affecter une variable `$nom` essaie de modifier la variable existante la plus proche dans la chaîne de scopes (comportement historique).

Toutefois, pour éviter qu'une instance enfant n'écrase involontairement des fonctions d'instance définies par un ancêtre (par exemple `$monter = () => { ... }`), le cadriciel applique la règle suivante :

- **Si la valeur affectée est une fonction et que le nom commence par `$`, l'affectation crée/modifie la variable dans le scope local (instance courante) — elle n'écrase pas la fonction du parent.**
- **Pour les autres types (chaînes, nombres, objets, etc.), l'affectation conserve le comportement historique** : si une variable du même nom existe dans un scope parent, elle sera mise à jour dans ce scope.

Cette règle préserve l'isolation des gestionnaires et des helpers déclarés par un modèle, tout en laissant la possibilité aux enfants de modifier les variables de données héritées.

Exemples :

```
@script [
    $foo = 'valeur'      # écrasera $foo dans le parent si présent

    $handle = () => {}   # crée $handle dans le scope local (n'écrase pas $handle du parent)
]
```

Si vous souhaitez explicitement écrire dans le scope parent, l'API du runtime permet de le faire via les fonctions de scope (interne) — mais cela doit être utilisé avec précaution.

### Affectations dans le modèle

Une ligne `$variable = valeur` du modèle (hors `@script`) lie la variable à une [expression](expressions.md) : tant que la ligne est construite, la variable suit l'expression, recalculée dès qu'une variable lue change. La valeur peut prendre la forme d'un ternaire, avec la condition entre crochets comme pour les [attributs conditionnels](#attributs-conditionnels) ; sans branche fausse, la valeur est `:o`.

```
$title = [$titre] ? "$titre – $app.config.name" : :o

@if [$introuvable]
    $status = 404
```

- Les espaces autour de `=` sont obligatoires, et la ligne n'a pas d'enfant.
- La variable est écrite selon la règle des affectations de `@script` : la variable existante la plus proche dans la chaîne de scopes, sinon une variable du modèle courant. Pour qu'une page modifie une variable de son parent, celui-ci doit donc la déclarer (`$titre = null` dans son `@script`).
- Une affectation placée dans une branche fausse d'une conditionnelle ne se fait pas.
- Quand la ligne est retirée (branche devenue fausse, modèle retiré, navigation…), la variable revient à `:o`, sauf si une autre affectation l'a écrite depuis : celle-ci garde sa valeur. Si plusieurs affectations actives visent la même variable, la dernière à avoir écrit l'emporte, et la précédente reprend sa valeur quand elle est retirée ; mieux vaut l'éviter.
- Une affectation qui lit sa propre variable (`$n = $n + 1`) ne se relance pas elle-même.

### `@args`

Déclare les paramètres acceptés par le modèle. Les valeurs sont passées lors de l'appel du modèle entre crochets, en positionnel et/ou en nommé.
Une valeur par défaut peut être déclarée avec `:`.

```
@args [$titre, $description : "Aucune description"]
```

Les arguments sont séparés par `,` ou par un retour à la ligne.

```
@args [
    $titre,
    $couleur : bleu,
    $message : 'Bonjour'
]
```

Les arguments sont accessibles dans les textes, les expressions et les scripts (`@script`, événements, `@mount`, `@unmount`).

Une valeur `:)`, `:(` ou `:o` (par défaut ou passée à l'appel) arrive dans les scripts sous la forme `true`, `false` ou `null`.

Les arguments sont **en lecture seule** : une affectation sur un argument déclenche une erreur.

En cas de conflit de nom, `@args` est prioritaire sur une variable de scope.

### Conditionnelles

```
@if [$condition]
    "affiché si la condition est vraie"

@else-if [$autre-condition]
    "affiché si l'autre condition est vraie"

@else
    "affiché sinon"
```

`@unless` est l'inverse de `@if` : le bloc est affiché si la condition est **fausse**.

```
@unless [$connecte]
    "Veuillez vous connecter"
```

Ces blocs sont **réactifs** : si une variable de scope utilisée dans la condition change, le contenu se met à jour automatiquement.

### Boucles

**Répétition n fois :**

```
@repeat [3]
    "Je suis répété trois fois"
```

**Tant que** (évalue la condition avant chaque itération) :

```
@while [$condition]
    "affiché tant que la condition est vraie"
```

**Jusqu'à ce que** (évalue la condition avant chaque itération) :

```
@until [$condition]
    "affiché tant que la condition est fausse"
```

**Faire… tant que** (exécute au moins une fois, puis évalue la condition) :

```
@repeat
    "contenu exécuté au moins une fois"
@while [$condition]
```

**Faire… jusqu'à ce que** (exécute au moins une fois, puis évalue la condition) :

```
@repeat
    "contenu exécuté au moins une fois"
@until [$condition]
```

> Dans les formes `@repeat` + `@while`/`@until`, les deux instructions doivent être au même niveau d'indentation (sœurs dans le même bloc parent).

**Parcours de collection** :

```
@for-each [$element] of [$elements]
    "affiché pour chaque valeur (tableau ou itérable)"

@for-each [$i] in [$elements]
    "affiché pour chaque indice (0,1,2...)"

@for-each [$k] in [$objet]
    "affiché pour chaque clé d'objet"

@for-each [$v] of [$objet]
    "affiché pour chaque valeur d'objet"
```

**Clé + valeur simultanément** :

```
@for-each [$i, $element] of [$elements]
    "indice et valeur : $i est l'indice, $element est la valeur"

@for-each [$k, $v] in [$objet]
    "clé et valeur : $k est la clé, $v est la valeur"
```

Les variables de clé/indice peuvent être séparées par `,` ou par un retour à la ligne :

```
@for-each [
    $i
    $element
] of [$elements]
```

#### Sémantique

- `in` renvoie les **clés/indices** : indices numériques pour tableaux et chaînes, clés pour objets.
- `of` renvoie les **valeurs** : éléments pour tableaux/itérables, caractères pour chaînes, valeurs pour objets.
- Avec **une seule variable** et `in`, la variable reçoit la clé/l'indice.
- Avec **une seule variable** et `of`, la variable reçoit la valeur.
- Avec **deux variables**, la première reçoit toujours la clé/l'indice, la deuxième reçoit la valeur.
- Une collection absente (`:o`, `null`) ou en erreur (`:x`, comme `$reglages.liste` quand `$reglages` est nul) ne donne **aucun tour** : `:x` n'est pas parcouru comme un texte.

#### Variables CSS

Les variables de clé/indice sont automatiquement exposées comme **variables CSS** sur les nœuds enfants générés, au format `--var-<nom>` (sans le `$`) :

```
@for-each [$i] in [$elements]
    <div>
        # $i vaut 0, 1, 2... et --var-i vaut "0", "1", "2..." en CSS
        # Utiliser : color: hsl(calc(var(--var-i) * 10), 50%, 50%);

@for-each [$idx, $item] of [$items]
    <div>
        # --var-idx contient l'indice en CSS
```

#### Clefs des tours (`by`)

Sans clef, tout changement de la collection démonte puis reconstruit tous les tours. Avec `by [clef]`, chaque tour a une clef, évaluée avec ses variables :

```
@for-each [$enfant] of [$enfants] by [$enfant.id]
    noeud-document [$enfant]
```

Quand la collection change, un tour dont la clef y reste est **gardé** : ses variables prennent leur nouvelle valeur (ce qui en dépend se met à jour, comme pour tout changement de variable : les arguments des modèles, les conditionnelles, les boucles imbriquées…), sans que ses nœuds soient reconstruits ni ses scripts exécutés de nouveau, et il est déplacé à sa nouvelle place si l'ordre a changé. Seuls les tours des nouvelles clefs sont construits et montés ; ceux dont la clef a disparu sont démontés (leurs `@unmount` attendus), puis retirés. Les clefs se comparent par leur contenu, comme celles de `@key`. Si une clef manque (`:o`, `:x`) ou se répète, la boucle est reconstruite entière, comme sans clef.

### `@key`

Reconstruit son contenu chaque fois que la **valeur** de son expression change. Une conditionnelle ne reconstruit une branche que si une autre branche est choisie : sans `@key`, une même page pour une autre adresse reste en place, et seul son contenu réactif change. Avec `@key`, l'ancien contenu est démonté (les `@unmount` sont attendus, ce qui laisse jouer une animation de sortie), puis le nouveau est construit et monté : ses scripts sont exécutés de nouveau et ses variables repartent de leur valeur initiale.

```
@else-if [$path ~{ ['/article/<$id :+ 0123456789>', '/article/<$id :+ 0123456789>/<$page :+ 0123456789>']]
    @key [$path]
        page-article
```

La valeur peut être une liste ou un dictionnaire (`@key [[$id, $page]]`) : deux valeurs de même contenu sont égales. Un changement survenu pendant une reconstruction en déclenche une seule autre, à la fin de celle-ci. La reconstruction attend la fin des réactions au changement : si un bloc englobant qui en dépend aussi la retire (un `@model` dans un `@key`), le contenu n'est construit qu'une fois, par ce bloc. Comme les conditionnelles, `@key` n'est pas réactif sous `@static`.

### `@model`

Construit le modèle dont une expression donne le nom, éventuellement avec des arguments (même syntaxe qu'un [appel de modèle](#appels-de-modèles)) et des enfants (pour `@stud`) :

```
@model [$type_carte] [$titre : "Mon titre", $description]
    "Contenu injecté dans @stud"

@model ["-$route.model"]
```

- Le nom s'écrit comme dans un appel ordinaire, [suffixes de classe](#suffixe-de-classe) compris (`"carte.$taille"`). Seul le préfixe `-` est permis : il charge le modèle comme un [modèle différé](#types-de-chargement), avec les modèles d'attente (`?nom`) et de repli (`!nom`) du bloc.
- Sans `-`, le modèle doit déjà être chargé, ce que le cadriciel ne peut pas faire d'avance pour un nom calculé : c'est le cas d'un modèle appelé ailleurs, sans `-`, par un modèle déjà affiché, déclaré comme modèle d'attente ou de repli, ou par [`@preload`](#preload). Sinon, rien n'est construit et la console l'indique.
- Avec `-`, un modèle déjà chargé est construit tout de suite ; sinon, il est demandé au serveur et le modèle d'attente du bloc (ou d'un bloc englobant, même dans un autre modèle : l'écran de chargement d'un routeur, par exemple) s'affiche à sa place d'ici là. Pour un petit modèle dont le nom est connu d'avance (une icône), [`@preload`](#preload) évite cette attente.
- Le modèle est reconstruit, comme avec [`@key`](#key), quand le nom change.
- Un nom nul, vide ou absent (`$route.model` sans route) ne construit rien ; un nom qui n'est pas un nom de modèle est signalé dans la console.

Associé à une fonction qui choisit la page selon l'adresse, il remplace la chaîne de conditions d'un routeur. Par exemple, avec une liste de pages dans `app.adn` (clef libre, ici `pages_site`) :

```
# app.adn
pages_site : [
    { path : /,                               model : page-accueil }
    { path : "/article/<$id :+ 0123456789>",  model : page-article }
    { model : page-404 }
]
```

```
@script [
    // Première page dont le motif correspond (sans path : toute adresse), avec ses captures
    $trouver_page = (chemin) =>
    {
        for (const page of $pages_site)
        {
            const params = page.path === undefined ? {} : $match(chemin, page.path)
            if (params)
                return { ...page, params }
        }
        return null
    }
]

$page = $trouver_page($path)

# Reconstruite quand la page ou ses captures changent (un autre article)
@key [[$page.model, $page.params]]
    @model ["-$page.model"]

?page-chargement
!page-404
```

### `@preload`

Charge des modèles avec celui qui le contient, sans rien construire, comme s'il les appelait : un `@model` qui les nomme ensuite (nom calculé) les construit aussitôt, sans requête ni modèle d'attente. Il se place n'importe où dans le modèle, au premier niveau de préférence, et prend une liste de noms (sans préfixe ni suffixe de classe) :

```
# Icônes que la rubrique affiche par un nom calculé (@model ["-$icone_action"])
@preload [icone-plus, icone-croix]

rubrique ["Toiles", $action : $ajouter, $icone_action : icone-plus, $titre_action : "Ajouter"]
```

Un nom inconnu est une erreur d'analyse, comme un appel ordinaire.

### `@static`

Désactive la **réactivité** des instructions enfantes directes. Exception au démarrage : si une dépendance vaut `null` au montage, elle reste surveillée jusqu'à ce qu'elle passe à une valeur non-`null` — à ce moment la transition se déclenche une dernière fois, puis la réactivité s'arrête définitivement pour cette dépendance.

```
@static
    @if [$authentification = interdite & $connecte]
        "Déjà connecté"

    @else-if [$authentification = requise & ! $connecte]
        "Pas encore connecté"

    @else
        contenu-par-defaut
```

Cela est utile pour :

- Les branches conditionnelles qui ne doivent pas être réévaluées après le chargement initial (optimisation performance).
- Les décisions prises une seule fois, au montage du modèle.
- Les données chargées tardivement (`null` au départ), figées après leur première résolution.

> **Note :** `@static` n'affecte que les **enfants directs** (première génération). Les instructions imbriquées plus profondément conservent leur réactivité normale.

### `@stud`

Marque un emplacement où le contenu passé en enfant lors de l'appel du modèle sera inséré. Un modèle peut en contenir plusieurs : le contenu apparaîtra à chacun des emplacements.

```
# Modèle "encart" :
<section>
    <h2>
        @stud
    <p>
        @stud

# Appel — le titre et le paragraphe affichent tous deux le même contenu :
encart
    "Mon texte injecté"
```

---

## Balises HTML

Une balise s'écrit avec les chevrons HTML, suivie d'attributs optionnels :

```
<div .ma-classe #mon-id attribut-booleen attribut="valeur">
    "enfant"
```

Les styles de base d'avec.js (`avec.js/index.html`) affichent en `flex` la plupart des balises de structure (`div`, `section`, `main`, `form`…) ; un élément qui porte l'attribut `hidden` reste toujours masqué (`display: none !important`), quelles que soient les règles `display` des modèles.

### Attributs

| Syntaxe | Effet |
|---|---|
| `.classe` | Ajoute une classe CSS |
| `#id` | Définit l'identifiant |
| `attr` seul | Attribut booléen (ex : `disabled`, `hidden`) |
| `attr="valeur"` | Attribut avec valeur (supporte l'interpolation de variables `$var`) |
| `class="a b"` | Définit les classes CSS (remplace les précédentes) |

Un champ modifié à la main ne suit plus ses attributs dans le navigateur : quand `checked` ou `selected` (case, bouton radio, option) et `value` (champ de saisie) changent, avec.js met aussi à jour la propriété correspondante ; un champ de saisie dont l'attribut `value` est retiré (par un attribut conditionnel) se vide, ce qui laisse voir son `placeholder`. Seul un champ qui a le focus garde sa valeur, pour ne pas écraser une saisie en cours, sauf un choix de couleur (`type="color"`), qui garde le focus une fois la couleur choisie sans rien avoir à saisir : il suit toujours son attribut.

### Attributs conditionnels

Un attribut peut être appliqué conditionnellement avec la syntaxe :

```
[condition] ? attribut
```

Avec une branche alternative :

```
[condition] ? attribut_si_vrai : attribut_si_faux
```

La condition suit la même syntaxe que `@if` / `@else-if` / `@unless`.

Exemples :

```
<input
    .champ
    [$requis] ? required
    [!$modifiable] ? readonly
>

<button
    [$actif] ? .actif : .inactif
    [$edition] ? @click="$enregistrer()" : @click="$ouvrir()"
>
```

Les attributs conditionnels sont réactifs : quand la condition change, l'attribut appliqué est mis à jour automatiquement.

### Gestionnaires d'événements

Les événements DOM s'écrivent avec le préfixe `@` ou `on` :

```
<button @click="$compteur++">
<input onchange="$valeur = $event.target.value">
```

Dans le script du gestionnaire, les variables suivantes sont disponibles, et elles restent accessibles dans toute fonction appelée depuis ce script (fonctions imbriquées, callbacks passés en argument, etc.) :

| Variable | Description |
|---|---|
| `$event` | L'objet événement DOM |
| `$node` | L'élément DOM sur lequel l'événement s'est produit |
| `$vars` | Les [variables de nœud](expressions.md#variables-de-nœud) de l'élément |

**Événements spéciaux** (non-DOM, gérés par le cadriciel) :

| Événement | Déclenchement |
|---|---|
| `@mount="script"` | Quand l'élément est inséré dans le DOM |
| `@unmount="script"` | Quand l'élément est retiré du DOM (peut être asynchrone) |

```
<div
    @mount="$initialiser()"
    @unmount="$nettoyer()"
>
```

### Zones externes — `@external`

L'attribut `@external` confie le contenu d'un élément à une bibliothèque externe (un éditeur de texte, une carte, une scène 3D…), que le cadriciel laisse travailler seule :

```
<div .editeur @external @mount="$vars.vue = creer_editeur($node)" @unmount="$vars.vue.destroy()">
```

- le cadriciel construit l'élément (attributs, classes, événements) mais rien à l'intérieur : un contenu déclaré sous l'élément est ignoré, avec un avertissement dans la console ;
- il ne parcourt jamais son contenu (montage, démontage, nettoyage) : la bibliothèque le crée dans `@mount` et le détruit dans `@unmount` ;
- un clic sur un lien de la zone n'est pas une navigation du site ;
- pendant le [rendu côté serveur](demarrage.md#rendu-côté-serveur), `@mount` et `@unmount` ne sont pas exécutés : la zone reste vide.

L'élément reste celui du modèle : s'il est reconstruit (par une conditionnelle ou une boucle qui change), la bibliothèque repart d'une nouvelle zone. Pour la garder, la placer hors de ce qui change, ou dans un [`@static`](#static).

### Balises interdites

Les balises suivantes sont gérées directement par le cadriciel et ne peuvent pas être utilisées dans les modèles :

`!DOCTYPE` `html` `head` `body` `title` `base` `meta` `link` `noscript` `script` `style`

### Balises sans enfant

Les balises HTML à fermeture automatique ne peuvent pas avoir de blocs enfants :

`area` `br` `col` `embed` `hr` `img` `input` `param` `source` `track` `wbr`

### Balises SVG

Les balises SVG sont supportées nativement. Le cadriciel applique automatiquement l'espace de noms SVG aux éléments reconnus (`svg`, `path`, `circle`, `rect`, `g`, `use`, etc.).

```
<svg viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="10">
```

---

## Textes

Un texte est une chaîne entre guillemets (`"`, `'` ou `` ` ``). Les variables `$var` sont interpolées, y compris leurs accès directs (`$var.attr`, `$var['clef']`, `$var[$autre_var]`) :

```
"Bonjour, $nom !"
'Compteur : $compteur'
`Chemin actuel : $path`
```

> **Note :** Si une variable n'est pas définie, son nom s'affiche tel quel (ex : `$nom`).

---

## Appels de modèles

Un modèle s'appelle par son nom. Les arguments éventuels sont passés entre crochets `[...]`.

Chaque argument peut être :
- positionnel : `"Mon titre"`
- nommé : `$titre : "Mon titre"`

Les arguments sont séparés par `,` ou par retour à la ligne (on peut mélanger).

Règles d'attribution :
- Un argument nommé (`$nom : valeur`) est affecté au paramètre portant ce nom.
- Un argument positionnel (`valeur`) est affecté au premier paramètre encore non affecté.
- Un conflit d'affectation (même paramètre défini deux fois) déclenche une erreur.
- Un argument nommé inconnu déclenche une erreur.

```
carte ["Mon titre", "Ma description"]
```

```
carte [
    $titre : "Mon titre",
    "Ma description"
]
```

Une valeur est lue comme une [expression](expressions.md) ; si elle n'en est pas une valide, un texte écrit sans guillemets vaut ce texte (`boite-ancre [/compte]`). Elle peut aussi prendre la forme d'un ternaire, avec la condition entre crochets comme pour les [attributs conditionnels](#attributs-conditionnels) : l'argument suit alors la condition, recalculé quand une variable lue change. Chaque branche suit la même règle : une branche sans variable qui n'est pas une expression valide vaut son texte (`/profil`, qui commencerait sinon une expression régulière), alors qu'une branche qui lit une variable absente vaut `:x`.

```
carte-profil [
    $p
    $ancre : [$p.id = $profil.id] ? /profil : :(
    $alt   : [$p.id = $profil.id] ? "Voir le profil" : "Basculer sur le profil"
]
```

Les enfants du modèle (destinés à `@stud`) se déclarent en indentation :

```
carte ["Mon titre", "Ma description"]
    "Contenu injecté dans @stud"
    <span>
        "autre enfant"
```

### Modèles récursifs

Un modèle peut s'appeler lui-même, directement ou par un autre modèle, pour afficher un arbre (un nœud et ses enfants) : le serveur ne l'analyse qu'une fois, et l'appel s'arrête de lui-même quand les données n'ont plus d'enfants.

```
@args [$noeud]

<div .noeud>
    "$noeud.nom"
    @for-each [$enfant] of [$noeud.enfants]
        arbre [$enfant]
```

### Passer une fonction en argument

Il est possible de passer une fonction comme argument d'un modèle. Trois formes sont disponibles selon le besoin :

| Syntaxe | Signification |
|---|---|
| `[$fn]` | Passe la **référence** de la fonction — le modèle appelé la reçoit telle quelle |
| `[$fn()]` | Passe une **closure sans argument** — équivalent à `() => $fn()` |
| `[$fn($a, $b)]` | Passe une **closure avec arguments** — équivalent à `() => $fn($a, $b)` |

Dans les deux dernières formes, la fonction n'est **pas appelée immédiatement** : le cadriciel construit une closure qui sera invoquée plus tard par le modèle destinataire (typiquement au clic, au montage, etc.). Le modèle destinataire reçoit dans tous les cas une simple fonction `$fonction` qu'il appelle avec `$fonction()`, sans se soucier de savoir si des arguments y sont liés.

**Exemple — passer un identifiant capturé dans une boucle :**

```
@script [
    $selectionner_profil = (id) =>
    {
        alert(id)
    }
]

@for-each [$p] of [$compte.profils]
    boite-action [$selectionner_profil($p.id)]
```

Ici, `$p.id` est évalué **au moment du rendu** de chaque itération, et capturé dans la closure. Chaque instance de `boite-action` reçoit donc une fonction différente, liée à l'identifiant du profil correspondant.

> **Note :** les arguments passés à la closure (`$p.id` dans l'exemple) sont évalués au moment de la construction du modèle, pas au moment de l'appel. Si une variable réactive change après le rendu, la closure conservera la valeur capturée lors du rendu initial.

### `$node` dans une fonction passée en argument

Quand le modèle destinataire appelle `$fonction()` depuis un gestionnaire d'événement (ex : `@click="$fonction()"`), la variable `$node` disponible dans la fonction sera le nœud DOM du modèle destinataire — pas celui du modèle appelant. Ce comportement est cohérent avec le fonctionnement général des gestionnaires d'événements.

### Types de chargement

| Syntaxe | Nom | Description |
|---|---|---|
| `nom` | Modèle standard | Chargé de façon synchrone au moment du parsing du modèle parent |
| `-nom` | Modèle différé | Chargé de façon asynchrone après le rendu initial |
| `?nom` | Modèle d'attente | Affiché pendant le chargement d'un modèle différé, et tant que le script d'un modèle attend (`await`) |
| `!nom` | Modèle de repli | Affiché si le chargement d'un modèle différé échoue, ou si le script d'un modèle échoue après un `await` |

`?nom` et `!nom` déclarent des comportements pour les modèles différés (`-nom`) et les modèles dont le script attend, présents dans le **même bloc parent** ou plus bas. Ils ne s'affichent pas directement.

```
-contenu-lourd [$section]

?animation-chargement
!message-erreur
```

Des arguments peuvent être passés aux modèles d'attente et de repli de la même façon qu'aux modèles standard :

```
?chargement ["Chargement en cours…"]
!erreur ["Impossible de charger le contenu"]
```

### Suffixe de classe

Un appel de modèle peut être suivi d'un ou plusieurs **suffixes de classe** séparés par des points `.`. Ces classes seront ajoutées à tous les nœuds de premier niveau produits par le modèle.

```
defilement.onglet
```

Cet appel charge le modèle `defilement` et ajoute la classe `onglet` à chacun de ses nœuds racines.

Plusieurs classes peuvent être ajoutées en les enchaînant :

```
section.bloc.actif
```

Cela fonctionne avec tous les types de chargement (standard, différé, d'attente et de repli) :

```
-contenu-principal.hero

?animation-chargement.grande

!message-erreur.alerte.critique
```
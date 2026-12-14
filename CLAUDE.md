# Anicroche

Application web composée de deux parties, chacune reposant sur un cadriciel maison écrit par l'auteur du projet :

| Dossier | Rôle | Cadriciel | Port |
|---|---|---|---|
| `apicroche/` | API REST + base MySQL | **sans.js** (`apicroche/sans.js/`) | 5030 |
| `anicroche/` | Site Internet (client) | **avec.js** (`anicroche/avec.js/`) | 4030 |

Le code applicatif se trouve dans les dossiers `adn/` de chaque partie ; le moteur des cadriciels dans `sans.js/` et `avec.js/`. Les deux cadriciels peuvent être modifiés lorsque c'est nécessaire.

## Documentation des cadriciels

Il n'existe pas de documentation externe : se référer à la documentation locale et au code source.

- sans.js : `apicroche/docs/` (`demarrage.md`, `modeles.md`, `routes.md`, `scripts.md`, `magasin.md`)
- avec.js : `anicroche/docs/` (`demarrage.md`, `modeles.md`, `expressions.md`, `api.md`)

Toute évolution d'un cadriciel visible par son utilisateur (nouvelle instruction, option, variable…) doit être reportée dans sa documentation.

## Structure

### apicroche (sans.js)

- `adn/app.adn` : configuration (format `clef : valeur`), disponible dans les scripts sous le nom `$app` ; `types_anicroches` y décrit chaque type d'anicroche, dont les propriétés sont mises en œuvre par `adn/modeles/anicroches/types.sans` ; `types_noeuds` et `types_formats` y décrivent les types de nœuds et les formats des sources (`titre`, `texte`), traduits en schémas de trame par `adn/modeles/anicroches/formats.sans` et transmis au site par `GET /types` (`$types_noeuds` et `$types_formats` de `base.avec`)
- `adn/modeles/**/*.sans` : un fichier avec `@name` décrit une table (`@primary`, `@unique`, `@fields`, `@rules`, hooks…) ; un fichier sans `@name` est générique (comme `index.sans`) : `@actions` globales (tâches périodiques, hooks `prior_respond` / `post_respond`), `@limits`, `@routes` et `@script` partagés. Les modèles sont rangés par domaine (`comptes/`, `profils/`, `anicroches/`, `annonces/`, `parametres/`, `moderation/` : signalements et décisions de modération) ; `types_parametres` d'`adn/app.adn` décrit chaque paramètre de compte ou de profil (préférences), mis en œuvre par `adn/modeles/parametres/types_parametres.sans` ; `index.sans` ne garde que les limites et ce qui est transversal
- `sans.js/scripts/` : `routeur` (routes automatiques et déclarées), `magasin` (fonctions d'accès aux données), `traducteur` (conditions → SQL), `batisseur` (tables, colonnes, clefs étrangères), `augure` (expressions), `limiteur` (limites de requêtes par IP), `standardiste` (WebSockets de `@sockets` : connexions, salons, ping), `tisserand` (documents partagés des champs `shared`, sur trame et Yjs : mémoire, protocole de y-websocket, enregistrement), `planificateur`, `mailer`, `crypto`
- `depot/` : fichiers déposés (ignoré par git)

### anicroche (avec.js)

- `adn/app.adn` (dont les pages spéciales `/sitemap.xml` et `/robots.txt`, construites par les modèles de `fichiers/`), `adn/app.webmanifest`
- Pages du site : `routes` dans `adn/app.adn` (clef propre au site) décrit chaque page (nom `snake_case` → `path`, adresse ou liste d'adresses, motifs à captures compris, et `model`), des plus précises aux plus générales, la page introuvable (sans `path`) en dernier ; une page dont les onglets ont chacun leur adresse les liste dans l'ordre de ses boutons d'onglets ; `layout : atelier` donne à une page tout l'écran, sans tête ni menu (`corps-atelier`, avec son routeur `routeur-atelier` et l'écran de chargement plein écran ; c'est l'atelier des toiles, `/<id>/atelier`). Une nouvelle page s'ajoute seulement là : `index.avec` en tire `$route` (`$trouver_route($path)`, avec `name` et `params`), `base.avec` choisit l'enveloppe d'après sa mise en page (un changement d'enveloppe passe sous le `rideau`, écran de chargement qui couvre l'ancienne page et ne se lève que sur la nouvelle : `$suivre_route` d'`index.avec` ne change `$route` qu'une fois l'ancienne page couverte), et le routeur (`interactions/routeur.avec`) construit son modèle (`@model`). Les modèles d'ancres (`boite-ancre`, `bouton-ancre`, `lien-ancre`) prennent soit une adresse (`/compte`, lien précis), soit le nom d'une route à adresse fixe (`profil`), qui mène à l'adresse actuelle de la page : pour une page dont les onglets ont chacun leur adresse, celle du dernier onglet affiché (`$adresses_pages`, tenu par `index.avec` et `page.avec`, oublié à la déconnexion)
- `adn/modeles/**/*.avec` : modèles rangés par rôle (`pages`, `sections`, `structures`, `organiseurs`, `interactions`, `editeurs`, `contenus`, `identites`, `icones`, `curseurs`, `logos`, `animations`, `fichiers`) ; `curseurs/` : formes des curseurs de souris (SVG de 32 × 32, dessin contour compris dans le carré, et dans le cercle inscrit pour un curseur `data-orientable`, qui tourne autour du centre, ou `data-tournant`, qui tourne sans fin quand il est affiché ; de simples `<path d>` : forme pleine au remplissage vif et au contour crème, ou traits avec `data-trait` (crème large sous vif fin) ; point visé en `data-x` / `data-y`, dans le repère du viewBox), changées en images par `$poser_curseurs` (`base.avec`), posées dans `--image-curseur-<nom>` ou rendues tournées par `$curseur(nom, angle)` (`$lire_curseur(valeur)` retrouve le curseur et l'angle d'une valeur calculée de `cursor`, `$dessin_curseur(nom, angle)` en donne le dessin en SVG dans la page, peint par `--c-creme` et `--c-vif` : les curseurs des autres dans l'atelier, publiés dans la présence de la toile) ; les styles écrivent `cursor: var(--curseur-<nom>, <mot-clef>)`, et seul `#atelier` (`corps-atelier`, avec le menu contextuel quand il s'y ouvre) relie `--curseur-<nom>` à son image : ailleurs, le curseur du système ; `editeurs/` : éditeurs des documents partagés (`editeur-source` ouvre celui d'une source par `$open_shared`, `editeur-texte` monte ProseMirror dans une zone `@external`) ; aperçus (nœud `apercu` d'une toile, `contenus/apercu-source`) : une fenêtre sur une autre source de l'anicroche, désignée par son `position_stable_id`, qui se parcourt à la lecture (et dans l'atelier une fois sélectionnée), zoomée par Ctrl et la molette (la molette seule fait défiler ce qui l'entoure), sans que son contenu en sorte (entier tant qu'il y tient) ; les sources montrables sont dans `$sources_apercus` (`base.avec`), tenue par `sources-anicroche` à la lecture et par `source-apercue` dans l'atelier (les autres toiles, ouvertes en lecture seule), et une source ne se montre jamais elle-même, même par d'autres aperçus (`$apercu_permis`) ; formes (nœud `forme` d'une toile, `icone-forme`) : des points (clef stable, coordonnées depuis le coin de la forme) et des traits qui en relient deux, droits ou courbes (poignées relatives à leurs bouts, `$segments_forme`, `$couper_segment`), dessinés par ses tracés (`$traces_forme`, `base.avec` : lignes enchaînées par les points de passage, bouts et carrefours dessinés à part selon les extrémités et les angles), sa boîte épousant son dessin (`$ajuster_forme`, après `$nettoyer_forme`, qui retire les points reliés à aucun trait ; seul celui qui l'édite seul l'ajuste, ceux qui éditent la même forme se voyant les uns les autres par la présence) et ses points suivant sa taille (`$etirer_forme`), ses angles (points où passent exactement deux traits) arrondis selon le rayon de leur point (`arrondir_ligne` : arc coupé à la même distance sur les deux traits, réduit pour tenir dans des traits trop courts, la boîte épousant les traits sans leurs arrondis), réglé dans la rubrique Nœud des réglages pour tous les points des formes sélectionnées, ou pour les seuls points choisis dans le mode d'édition, bouts et carrefours compris (leur rayon s'applique s'ils deviennent des angles) (`$lire_rayon_forme`, `$points_choisis_forme`), « Mixte » s'ils diffèrent ; tracées à l'outil plume (P, `icone-plume`, `curseur-plume`, glisser au clic tirant les poignées du point, clic sur un trait le coupant (ou au croisement de deux traits, les reliant), points calés sur la demi-unité de la toile ou sur un trait à une coordonnée ronde, montrés par un point d'aperçu qui glisse vers sa nouvelle place, comme ceux qu'on fait glisser, alors que les nœuds déplacés se calent sur les pixels entiers ; Maj aligne par pas de 45° le glisser des points comme celui des nœuds, et Espace enfoncé pendant un glisser de nœuds, de points ou de poignées verrouille le pointeur, remplacé par un curseur dessiné fixe dans la fenêtre : la souris déplace alors la toile en sens inverse, ce qui fait avancer ce qui est glissé (`verrouiller_vue`, `suivre_vue_glissee`, ordre `decaler` de `plan-infini`)), survolées en tirets le long de leurs traits et sélectionnées avec leur tracé en plus du cadre (`tracer_forme_cadre`), ou tracées fermées par les outils rectangle (R, `icone-carre`) et ellipse (E, `icone-cercle`, quarts d'ellipse en courbes de Bézier), comme une boîte, d'un clic ou d'un glisser (`tracer_forme_fermee` ; avec Maj, la zone tracée par tous les outils de tracé est carrée, sa diagonale montrée en pointillés, `coin_trace`, comme dans le cadre d'un nœud redimensionné par un coin, proportions gardées par Maj, `placer_diagonale`), groupés dans la barre en un bouton qui, contrairement à celui de la boîte et de l'aperçu, garde la dernière variante choisie (`$variantes_retenues`), représentées dans l'arborescence par leur propre tracé, tourné comme elles et ramené dans un carré de 16 × 16 (`$dessin_icone_forme`, `icone-forme` à défaut de trait), elles se modifient dans leur mode d'édition (`$forme_editee`, ouvert par la plume ou un double clic sur une forme, quitté par un double clic, Entrée ou Échap), dont les sous-outils (sélection V, qui choisit aussi les points d'une zone glissée à côté de la forme et les traits dont les deux bouts y sont, et plume P, `$sous_outil_forme`) remplacent les outils dans la barre et dont Ctrl + A, C, X et V agissent sur les points et les traits (presse-papiers à part de celui des nœuds, collé à sa place dans la toile, et hors du mode en une nouvelle forme s'il a été copié en dernier ; si ce sont des nœuds qui l'ont été, Ctrl + V colle dans la forme éditée les dessins de ceux qui sont des formes, descendants compris, à leur place dans la toile), Tab et Maj + Tab parcourant points et traits dans l'ordre du chemin (`$parcours_forme`), le rectangle des points choisis (coin en haut à gauche, largeur et hauteur non nulles) étant montré et réglé dans la rubrique Sélection des réglages (`$groupe_forme`, `$placer_groupe_forme`) ; les figures (formes contraintes, construites à partir de formes de construction) viendront plus tard. Le point d'entrée est `index.avec`.
- Les modèles sont appelés par leur seul nom, quel que soit leur dossier : **deux modèles ne doivent jamais porter le même nom**.
- Menus : toujours le modèle `tiroir [nom]` (ou `tiroir [nom, $extensible : :)]` : non modal (la page reste utilisable), à la hauteur visée quel que soit son contenu, agrandi par sa barre seule ; contenu en `@stud`, entrées de menu en `boite-action` ou `boite-ancre`, avec une icône et un texte en `<span>` ; la fonction d'une `boite-action` ferme le tiroir si besoin), ouvert par `$ouvrir_tiroir(nom)` (ou `$ouvrir_tiroir(nom, haut)` pour placer son haut, au bas de l'écran, à `haut` pixels du haut de l'écran, même plus grand que son contenu), réglé une fois ouvert par `$placer_tiroir(haut)` (même placement) et fermé par `$fermer_tiroir()` (`base.avec`), son nom étant dans `$tiroir_ouvert` de son ouverture au début de sa fermeture (état d'un bouton à bascule qui l'ouvre et le ferme) ; un sous-menu se place dans son contenu (`sous-menu [nom, titre]`, un seul niveau) et s'ouvre par `$ouvrir_sous_menu(nom)`
- Confirmations et autres boîtes de dialogue (jamais `confirm()` ni `alert()`) : le modèle `boite-dialogue [nom, titre]` (au centre sur tous les formats, avec une croix ; contenu en `@stud`, boutons Annuler et de confirmation dans une `ligne`), ouvert par `$ouvrir_boite(nom)` (ou `$ouvrir_boite(nom, a_la_fermeture)`, fonction appelée une fois la boîte fermée de quelque façon que ce soit, pour rétablir un choix non confirmé) et fermé par `$fermer_boite()` (`base.avec`), qui renvoie une promesse tenue une fois la boîte fermée : une action l'attend avant de recharger les données que la boîte affiche
- Une seule fenêtre (tiroir ou boîte de dialogue) est ouverte à la fois
- Menus contextuels (liste d'options ouverte à un point précis, comme le mode d'une taille dans les réglages de l'atelier) : le modèle unique `menu-contextuel`, placé une fois dans `base.avec`, ouvert par `$ouvrir_menu_contextuel(x, y, entrees)` (coin en haut à gauche au point `x`, `y` de l'écran, comme `clientX` / `clientY`, décalé vers la gauche juste assez pour rester à 0.5rem du bord de l'écran, ou au-dessus du point s'il déborde en bas ; un menu ouvert est remplacé) et fermé par `$fermer_menu_contextuel()` (`base.avec`), par Échap, par un clic à côté (qui ne fait que le fermer : la page ne le reçoit pas), par le choix d'une entrée ou à la navigation. Chaque entrée : `{ etiquette, icone, action, actif, desactivee, titre, separee }` (`icone` : nom du modèle d'icône, à précharger par `@preload` chez l'appelant ; `actif` : choix en cours, en `--c-moins` ; `titre` : infobulle, pour dire pourquoi une entrée est désactivée ; `separee` : entrée qui ouvre un nouveau groupe, séparée des précédentes par un trait ; `action` appelée une fois le menu fermé)
- Sections à titre des cartes de l'atelier (arborescence, toiles, rubriques des réglages) : le modèle `rubrique [titre]` (`organiseurs/`), contenu en `@stud` ; facultatifs : `$icone` (nom du modèle d'icône, devant le titre), `$action` avec `$icone_action` et `$titre_action` (bouton tout à droite de la ligne du titre) et `$clic` (fonction appelée par un clic sur le reste de la ligne)
- Action réussie : `$notifier(texte)` (`base.avec` ; `$notifier(texte, icone, cible)` avec l'icône `succes` par défaut, `information` ou `erreur`, et une cible facultative : adresse ouverte ou fonction appelée par un clic sur la notification), qui l'annonce dans le modèle `flux`, au bas de l'écran, où elle reste même après une navigation, jamais par un message de succès dans le formulaire ; le texte prend la forme « Nom participe », sans point (« Brouillon enregistré », « Profil créé », « Accès de l'anicroche modifié »), sauf exception lorsqu'elle sonne mal (« Déconnecté »). Les erreurs d'un formulaire restent dans le formulaire (`erreur-formulaire`)
- `avec.js/scripts/` : moteur client (`batisseur`, `augure`, `sculpteur`, `navigateur`, `heraut`, `scribe`, `architecte`, `decorateur`, `tisserand` (documents partagés, `$open_shared`), `service-worker`) ; les dépendances de `package.json` (yjs, y-websocket, trame…) sont servies sous `/systeme/modules/` et importées par leur nom (carte d'import)
- `avec.js/avec.js` : serveur HTTP ; `avec.js/composants.js` : résolution des fichiers servis (`/systeme/…`) ; `avec.js/rendu/` : rendu côté serveur (sans le cookie `avec-js` posé par le JavaScript, ou avec `?sans-js`) — mini-DOM maison (`dom.js`), environnement de navigateur simulé (`environnement.js`), un worker par rendu (`ouvrier.js`, `rendu.js`)

### trame (moteur des documents)

- `trame/` : moteur commun des documents collaboratifs (nœuds à plat dans Yjs, arbre résolu, ordres fractionnaires, texte riche, copie JSON, migrations), exécuté à l'identique par l'API et le site ; sans dépendance (Yjs et le schéma lui sont passés par `create_trame(Y, schema)`), avec son propre `package.json` pour pouvoir être publié, installé dans apicroche et anicroche comme dépendance locale (`file:../trame` : leurs images Docker se construisent depuis la racine du dépôt ; servi au navigateur, il compte dans la version du site, voir `version.sh`) ; documentation dans `trame/README.md`, essais par `npm test`

## Commandes

Depuis la racine (variables lues dans `.env`, voir `.env.example`) :

```sh
make up             # démarrer les conteneurs
make re             # reconstruire et démarrer
make down           # arrêter
make logs           # journaux d'anicroche (SERVICE=apicroche pour l'API)
make up mode=dev    # mode développement (volumes montés, nodemon pour l'API)
make reset mode=dev # vider la base MySQL et redémarrer l'API
```

En mode dev, les dossiers `adn/` et du moteur sont montés dans les conteneurs : les modifications sont prises en compte sans reconstruction.

## Déploiement (hébergement sans Docker)

En production, chaque partie tourne directement avec Node (`npm start` dans `anicroche/` et `apicroche/`). Le `.env` à la racine du dépôt est lu par les cadriciels eux-mêmes. Sur le serveur, `./deployer.sh` fait un `git pull`, réinstalle les dépendances si `package*.json` a changé, puis relance les deux applications avec PM2 (`pm2 startOrReload ecosystem.config.cjs`). `ecosystem.config.cjs` fixe les ports (4004 pour anicroche, 4005 pour apicroche) garde l'API en une seule instance (documents partagés et WebSockets tenus en mémoire : ne jamais passer en mode cluster) et lui laisse 10 s pour enregistrer ses documents à l'arrêt (`kill_timeout`) : HAProxy (Fast Installer d'Infomaniak) envoie chaque domaine vers son port. Les journaux PM2 sont limités à 30 jours par `pm2-logrotate`, installé une fois sur le serveur (`pm2 install pm2-logrotate`, puis `pm2 set pm2-logrotate:rotateInterval '0 0 * * *'`, `retain 29` et `compress true`) : durée inscrite dans `juridique/RGPD.md` (§ 2.6 et § 4), à rétablir en cas de réinstallation. La version du site, insérée par le serveur dans le service worker (dont elle renouvelle le cache), est calculée automatiquement par `version.sh` au format `<grande version>.<année>.<mise à jour>` (`3.26.174`) : la grande version est `version` de `config` dans `anicroche/adn/app.adn` (à changer seulement lors d'une refonte), l'année celle du dernier commit qui touche `anicroche/` ou `trame/` moins 2000 (sans zéro initial), la mise à jour le nombre de commits de cette année qui touchent `anicroche/` ou `trame/`. `ecosystem.config.cjs` (production, avec `pm2 startOrReload --update-env`) et le `Makefile` (Docker, par `compose.yaml`) la transmettent à avec.js dans `app_version` ; en mode `dev`, avec.js y ajoute un suffixe `-dev.<empreinte>` qui change à chaque modification de fichier. Pour le rendu côté serveur, le `.env` du serveur doit contenir `internal_api_url=http://localhost:4005` : l'API est alors jointe en local, ce qui lui permet de croire l'IP du visiteur transmise par anicroche (`X-Forwarded-For`) et de lui appliquer ses propres limites.

## Conventions de code

### Langue

- **Français** pour tout ce qui est interne au code : noms de variables, fonctions, méthodes, fichiers, commentaires, messages de journal (ex. `charger_modeles`, `afficher_schemas`, `nom_affiche`).
- **Anglais** pour tout ce que les cadriciels exposent à leur utilisateur : mots-clefs et instructions (`@fields`, `@primary`, `@for-each`, `@stud`…), propriétés de modèles (`name`, `type`, `size`, `count`, `ref`), variables et fonctions mises à disposition (`$path`, `$navigate_to`, `$search_all`, `$indicate`, `$body`…), options (`select`, `order`, `limit`…).
- Le code applicatif (dans `adn/`) suit la règle du français pour ce qu'il définit lui-même (`$nettoyer_sessions`, `section-profil`…).

### Style JavaScript

- **Pas de points-virgules.**
- **Indentation de quatre espaces**, jamais de tabulations (c'est aussi obligatoire dans les fichiers `.avec`, où l'indentation porte la structure).
- Noms en `snake_case` (fonctions et variables), modèles `.avec` en `kebab-case`.
- Accolades sur leur propre ligne (style Allman) :

  ```js
  const formater = (champ) =>
  {
      if (champ.min === null)
          return champ.type
      return `${champ.type}(${champ.min})`
  }
  ```

- Fonctions fléchées de préférence ; `if` / `for` à une seule instruction sans accolades.
- Alignement vertical des `=`, `:` et des imports lorsque plusieurs lignes se suivent.
- Modules ES (`import` / `export`), Node 24 (sans.js utilise `crypto.argon2`, disponible depuis Node 24.7).

### Données des tables liées (API)

- Les données des tables liées se récupèrent par la projection (`?projection=` sur les routes automatiques, `select` dans les scripts) : une route `GET` automatique ne renvoie par défaut que les champs de sa table.
- Ne pas compléter les résultats d'une route automatique (`post_search`, `$add_to_data`…) avec des données d'autres tables : l'accès aux relations s'ouvre par leur `can_search` / `restrict_search` (et ceux de `@rules` du modèle lié), qui s'appliquent à chaque niveau de la projection.
- Un résultat qui ne se réduit pas à une projection (calcul, choix parmi plusieurs lignes, données de plusieurs tables assemblées) passe par une route déclarée dans `@routes`, qui documente ce qu'elle renvoie.

## Documents juridiques

`juridique/` : registre et procédures RGPD (`RGPD.md`) et brouillons des pages légales publiées sur le site (`conditions-generales-d-utilisation.md`, `politique-de-confidentialite.md`, `mentions-legales.md`). Une évolution qui touche aux données personnelles se reporte dans `RGPD.md` puis, si elle concerne les utilisateurs, dans les pages légales.

## Git

- Messages de commit en français, sous forme nominale décrivant le changement : « Ajout de … », « Correction de … », « Mise à jour de … », « Finalisation de … ».
- Liste de tâches en cours : `taches.txt`.

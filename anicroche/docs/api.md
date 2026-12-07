# Requêtes vers l'API

avec.js met à disposition, à la racine du scope, des fonctions pour communiquer avec une API (typiquement une API sans.js). Elles s'utilisent dans les scripts (`@script`, événements, `@mount`…).

L'adresse de l'API est donnée par la variable d'environnement `api_url` du serveur (voir [Démarrage](demarrage.md#variables-denvironnement)). Si elle contient `localhost`, ce nom est remplacé par celui de la page courante, ce qui permet d'accéder à l'API depuis un autre appareil du réseau local.

## Fonctions

| Fonction | Requête |
|---|---|
| `$create(ressource, donnees)` | `POST` avec `donnees` en corps JSON |
| `$search(ressource, parametres, reglages)` | `GET` avec `parametres` dans l'URL (`?clef=valeur`) ; `reglages` : `{ offline: true }` pour garder la réponse sur l'appareil (voir ci-dessous) |
| `$update(ressource, donnees, parametres)` | `PATCH` avec `donnees` en corps JSON |
| `$delete(ressource, parametres, donnees)` | `DELETE`, avec `donnees` en corps JSON si elles sont données |

- `ressource` est le chemin de la route, relatif à l'adresse de l'API (`'connexion'`, `'profil/ABC123'`, `'/moi'`).
- Les cookies sont envoyés avec chaque requête (`credentials: 'include'`).
- Chaque fonction renvoie la réponse JSON complète de l'API (`{ code, message | error, data, … }`), quel que soit le code de retour.
- Une requête qui n'atteint pas l'API (hors connexion, API injoignable) ne lève pas d'exception : elle renvoie `{ code: 0, error: 'Hors connexion', data: null, offline: true }`.

```
@script [
    $connecter = async () =>
    {
        const reponse = await $create('connexion', {
            coordonnee   : $coordonnee,
            mot_de_passe : $mot_de_passe
        })

        if (reponse.code !== 200)
            $erreur = reponse.error
    }

    $charger_profils = async () =>
    {
        const reponse = await $search('profils', { projection: 'id;pseudonyme' })
        $profils = reponse.data
    }
]
```

Avec une API sans.js, `$create`, `$search`, `$update` et `$delete` correspondent aux [routes automatiques](../../apicroche/docs/routes.md) `POST /<entrée>`, `GET`, `PATCH /<entrée>/<$clef>` et `DELETE /<entrée>/<$clef>`.

## Réponses gardées sur l'appareil — `offline`

Avec `$search(ressource, parametres, { offline: true })`, une réponse réussie (sans `error`) est gardée sur l'appareil (IndexedDB `avec-responses`), une par adresse et par profil (en-tête `X-Profil`, s'il est posé par une action `prior_requested`), et remplacée à chaque nouvelle réponse. Sans réseau, la requête renvoie cette copie, marquée `offline: true` (ou, sans copie, l'erreur `code: 0` ci-dessus). Les actions `post_requested` la reçoivent comme une réponse de l'API.

C'est ce qui permet à une page de s'ouvrir sans réseau, avec ce qu'elle a reçu en dernier : le compte connecté, la description de l'API, la ligne qu'elle affiche. Les données gardées sont personnelles : `$clear_offline()` les efface, avec les copies locales des documents partagés (voir plus bas), et s'appelle à la déconnexion.

```
@script [
    const reponse = await $search('moi', undefined, { offline: true })
    if (reponse.offline)
        $indication = "Hors connexion : dernières informations reçues"
]
```

## Actions autour des requêtes — `$add_action`

`$add_action(cas, fonction)` enregistre une fonction exécutée autour de chaque requête :

| Cas | Appel | Usage |
|---|---|---|
| `'prior_requested'` | `fonction(options)` avant l'envoi | Modifier la requête : `options.url` (objet `URL`), `options.method`, `options.headers`, `options.body` |
| `'post_requested'` | `fonction(data, options)` après la réception | Réagir à la réponse : `data` est la réponse JSON, `options` la requête envoyée |

La fonction peut modifier l'objet reçu, ou renvoyer un objet dont les propriétés y sont fusionnées. Les fonctions sont exécutées dans l'ordre d'enregistrement et peuvent être asynchrones.

```
@script [
    $add_action('prior_requested', async (options) =>
    {
        if ($jeton_acces)
            options.headers['Authorization'] = `Bearer ${$jeton_acces}`
    })

    $add_action('post_requested', async (data, options) =>
    {
        if (data?.data?.jeton_acces)
            $jeton_acces = data.data.jeton_acces
    })
]
```

`$add_action` renvoie une fonction qui retire l'action. Une action enregistrée dans un `@script` est retirée automatiquement quand l'instance du modèle est démontée.

## Documents partagés — `$open_shared`

`$open_shared(ressource, options)` ouvre un document partagé de l'API (champ [`shared`](../../apicroche/docs/modeles.md#documents-partagés--shared) de sans.js) : un document [Yjs](https://docs.yjs.dev) à nœuds, décrit par [trame](../../trame/README.md), modifié à plusieurs en direct. `ressource` est l'adresse de sa WebSocket, relative à l'API comme pour les requêtes (`'source/accueil/contenu/1/1/fr/FR/etat'`) ; la connexion passe par le fournisseur y-websocket, qui se reconnecte de lui-même (après un redémarrage de l'API, par exemple).

| Option | Description |
|---|---|
| `schema` | Schéma de trame du document. **Obligatoire** ; sa version est envoyée à l'API, qui refuse un document d'une autre version |
| `params` | Paramètres ajoutés à l'adresse (`{ profil: $profil.id }` : le navigateur ne peut pas poser d'en-tête sur une WebSocket) |
| `presence` | Champs de présence de cet utilisateur, vus des autres (`{ nom, teinte }`) |
| `offline` | Vrai pour garder une copie du document sur l'appareil (IndexedDB, voir ci-dessous) |
| `offline_key` | Nom de la copie locale, à la place de l'adresse du document : pour une copie qui suit le document quand son adresse change, comme celle d'une entrée ordonnée qui se déplace (son identifiant stable, voir les [champs `order`](../../apicroche/docs/modeles.md#champs-order) de sans.js, à passer aussi en `params` sous le nom `stable_id`) |
| `prepare` | Fonction (asynchrone) attendue avant la connexion, par exemple pour créer la ligne du document ; si elle renvoie `false`, le document n'est pas ouvert (la promesse donne `null`) |
| `on_notify` | Fonction appelée avec les données d'une annonce de l'API sur ce qui change autour du document, puis le document (`$notify_shared` de sans.js, voir ses [documents partagés](../../apicroche/docs/routes.md#documents-partagés)) : par exemple `{ type: 'ordre_sources' }` quand les sources ont changé d'ordre |
| `on_change` | Fonction appelée avec le document après une modification (locale ou non), un changement de présence, de connexion ou d'annulation, au plus une fois par image : elle met à jour les variables du modèle |

La fonction renvoie une promesse du document (Yjs est chargé à la première ouverture) :

| Propriété | Description |
|---|---|
| `doc`, `trame`, `provider`, `awareness`, `undo_manager` | Le `Y.Doc`, la trame du schéma, le fournisseur y-websocket, la présence et le `Y.UndoManager` (celui de tout le document : son `destroy()` ne fait rien, seul `close()` l'arrête, pour qu'un outil qui le reçoit, comme `yUndoPlugin` de y-prosemirror, ne l'arrête pas en se fermant) |
| `status` | `connecting`, `connected`, `disconnected` ou `closed` ; la connexion se ferme dès que le navigateur se sait hors ligne (événement `offline`, outils de développement compris) et se rouvre aussitôt à son retour (`online`) |
| `synced` | Vrai tant que le document est synchronisé avec l'API |
| `saved` | Vrai quand l'API a enregistré toutes les modifications faites ici (les siennes, et celles de la copie locale) ; faux dès une modification, jusqu'à la confirmation de l'API (environ 2 s après, voir les [documents partagés](../../apicroche/docs/routes.md#documents-partagés) de sans.js) |
| `ready` | Vrai dès que le document peut s'afficher : reçu de l'API, ou repris de sa copie locale hors connexion |
| `closed` | Raison d'une fermeture, après laquelle le document ne se reconnecte plus : `closed` (fermé par l'API, par exemple à la parution de sa version), `too_large` (trop volumineux), `refused` (ouverture refusée, voir `refusal`) ou `replaced` (reconstruit par l'API pendant un travail hors connexion, voir ci-dessous) ; `null` sinon |
| `refusal` | Refus de l'ouverture par l'API (`closed : 'refused'`) : `{ status, message }`, par exemple `{ status: 403, message: 'Accès refusé' }` ou un `409` pour une page à recharger ; `null` sinon. Un refus `408`, `429` ou `5xx` n'en est pas un : la connexion se retente |
| `resolve()`, `to_json()`, `add(noeud)`, `move(id, parent, index)`, `remove(id)`, `list_insert(id, nom, index, valeurs)`, `list_update(id, nom, index, valeurs)`, `list_remove(id, nom, index)`, `list_move(id, nom, depuis, vers)` | Fonctions de trame, appliquées au document (les listes : propriétés `list`, voir `trame/README.md`) |
| `undo()`, `redo()`, `can_undo()`, `can_redo()` | Annuler ou rétablir les modifications locales seulement (celles des autres restent) |
| `track_origin(origine)` | Faire aussi annuler les modifications d'un autre outil, qui écrit avec sa propre origine de transaction (l'éditeur de texte, par exemple) |
| `relocate(ressource)` | Donner au document sa nouvelle adresse, quand elle change sans que le document change (entrée ordonnée déplacée, voir `offline_key`) : la connexion ouverte continue, et les reconnexions se font à la nouvelle adresse (`provider.url`) |
| `set_presence(champs)`, `presence()` | Modifier sa présence ; lire celle des autres (`[{ client, … }]`) |
| `close()` | Fermer le document |

```
@script [
    $noeuds = []

    $ouvrir = async () =>
    {
        const format = $types_formats.texte
        await $open_shared(`source/${$id}/contenu/1/${$version}/fr/FR/etat`, {
            schema    : format.schema,
            params    : { profil: $profil?.id },
            on_change : (document) => { $noeuds = document.resolve().root.children }
        })
    }
]
```

Un document ouvert dans un `@script` est fermé automatiquement quand l'instance du modèle est démontée, à condition que `$open_shared` y soit appelée avant toute attente (`await`) : une préparation asynchrone passe donc par l'option `prepare`. Ouvert plus tard, le document se ferme par `close()`, dans un `@unmount`. Pendant le [rendu côté serveur](demarrage.md#rendu-côté-serveur), il ne se connecte jamais.

### Copie locale — `offline`

Avec `offline`, le document est aussi gardé sur l'appareil ([y-indexeddb](https://github.com/yjs/y-indexeddb), une base IndexedDB par document) : le travail fait hors connexion survit à la fermeture de la page, et le document s'ouvre même sans réseau.

Une copie ne se fusionne qu'avec le même document : l'API donne à chaque document une instance (voir [trame](../../trame/README.md)), renouvelée quand elle le reconstruit depuis sa copie JSON, dont les éléments ne sont plus ceux de l'ancien. À l'ouverture, la copie locale est lue à part, et l'instance de l'API demandée par une connexion distincte :

- même instance : la copie se fusionne au document, et ce qui n'avait pas été envoyé part à l'API ;
- autre instance : la copie est effacée, et le document vient de l'API ;
- ouverture refusée : le document est fermé (`closed : 'refused'`) sans afficher la copie, qui reste sur l'appareil ;
- pas de réponse en 1,5 s (hors connexion) : la copie s'affiche (`ready`), et ses modifications restent sur l'appareil. Au retour de la connexion, la même instance reçoit ces modifications ; une autre ferme le document (`closed : 'replaced'`) plutôt que de doubler son contenu.

`$clear_offline()` efface toutes les copies locales de l'appareil (documents et [réponses gardées](#réponses-gardées-sur-lappareil--offline)) : à appeler à la déconnexion, pour qu'un appareil partagé ne garde pas les brouillons de quelqu'un d'autre.


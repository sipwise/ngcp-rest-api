## Concepts

L'API v2 est l'interface REST de provisionnement et d'exploitation de la plateforme NGCP. Par rapport à l'API v1, elle ajoute le provisionnement en masse, une validation stricte de chaque requête, qui rejette les champs et paramètres de requête inconnus au lieu de les ignorer, ainsi que des fonctionnalités étendues. Elle est décrite par un document OpenAPI 3, à partir duquel cette page est générée.

### URL de base

| Compte | URL de base |
| --- | --- |
| Administrateur, quel que soit son rôle (p. ex. revendeur, service client) | `https://ngcp.example.com:1443/api/v2` |
| Abonné, quel que soit son rôle (abonné, administrateur d'abonnés) | `https://ngcp.example.com/api/v2` |

Le document OpenAPI lui-même est disponible sous `<base URL>/swagger.json` et `<base URL>/swagger.yaml`, pour les générateurs de code et les outils API.

### Requêtes

Envoyez `Accept: application/json` avec chaque requête. Sans cet en-tête, les réponses utilisent HAL+JSON (`_links`, `_embedded`), le format par défaut. Les corps de requête sont en JSON (`Content-Type: application/json`), sauf pour PATCH, qui attend un document [JSON Patch](#concepts-json-patch) (`application/json-patch+json`).

Certaines collections, comme les annuaires, peuvent aussi être échangées sous forme de fichiers CSV. Demandez du CSV avec `Accept: text/csv` :

```shell
curl -u 'administrator:secret' -H 'Accept: text/csv' -o phonebook.csv \
  https://ngcp.example.com:1443/api/v2/customers/3/phonebook
```

Pour importer un fichier CSV, envoyez-le en `multipart/form-data` dans une partie nommée `file`. Ses colonnes sont les champs des éléments :

```shell
curl -u 'administrator:secret' -H 'Accept: application/json' \
  -F 'file=@phonebook.csv;type=text/csv' \
  https://ngcp.example.com:1443/api/v2/customers/3/phonebook
```

### Réponses

Une collection renvoie une page d'éléments et le nombre total d'éléments correspondants :

```json
{
  "total_count": 2,
  "data": [
    {"id": 7, "email": "alice@example.com", "firstname": "Alice", "status": "active"},
    {"id": 9, "email": "bob@example.com", "firstname": "Bob", "status": "active"}
  ]
}
```

L'en-tête `Prefer` détermine ce que renvoie une requête d'écriture. Sans lui, un POST d'un seul élément renvoie l'élément créé dans `data`, et PUT, PATCH et DELETE renvoient 204 sans corps. Création d'un contact avec chaque valeur de `Prefer` :

```http return=representation
POST /api/v2/customercontacts
Content-Type: application/json
Prefer: return=representation

{"reseller_id": 1, "email": "alice@example.com", "status": "active"}

HTTP/1.1 201 Created
Location: /api/v2/customercontacts/19

{"total_count": 1, "data": [{"id": 19, "email": "alice@example.com", "status": "active", "firstname": null}]}
```

```http return=id
POST /api/v2/customercontacts
Content-Type: application/json
Prefer: return=id

{"reseller_id": 1, "email": "alice@example.com", "status": "active"}

HTTP/1.1 201 Created
Location: /api/v2/customercontacts/19

{"total_count": 1, "ids": [19]}
```

```http return=link
POST /api/v2/customercontacts
Content-Type: application/json
Prefer: return=link

{"reseller_id": 1, "email": "alice@example.com", "status": "active"}

HTTP/1.1 201 Created
Location: /api/v2/customercontacts/19

{"total_count": 1, "links": ["/api/v2/customercontacts/19"]}
```

```http return=minimal
POST /api/v2/customercontacts
Content-Type: application/json
Prefer: return=minimal

{"reseller_id": 1, "email": "alice@example.com", "status": "active"}

HTTP/1.1 204 No Content
```

### Pagination, tri et filtrage

| Paramètre | Signification |
| --- | --- |
| `page`, `rows` | Numéro de page, à partir de 1, et taille de page (10 par défaut, au plus 10000). |
| `order_by`, `order_by_direction` | Champ de tri et `asc` (par défaut) ou `desc`. |
| tout champ de la collection | Filtre. Les valeurs doivent correspondre exactement, `*` est un caractère générique et une virgule sépare les alternatives. |
| `search_or=true` | Combine plusieurs filtres avec OR au lieu de AND. |

Les filtres pris en charge par une collection sont indiqués avec son opération GET ci-dessous. Les paramètres de requête inconnus sont rejetés avec 400.

```http
GET /api/v2/customercontacts?email=*@example.com,*@example.org&status=active&order_by=id&rows=50&page=2
```

Le filtrage par `id` renvoie lui aussi une collection, ce qui permet de lire plusieurs éléments en une seule requête :

```http
GET /api/v2/customercontacts?id=1,3,5
GET /api/v2/admins?login=alice,bob,carol*
```

### Ressources liées

Les champs de référence tels que `reseller_id` ou `contract_id` peuvent être résolus dans la même requête avec `expand`, une liste de champs séparés par des virgules. L'élément référencé est ajouté sous `<field>_expand`, et un point descend d'un niveau supplémentaire. C'est le même élément que la collection référencée vous renvoie, et une collection est résolue avec une lecture par champ. Les champs développables sont indiqués avec le paramètre `expand` de chaque opération, `all` les développe tous :

```http
GET /api/v2/resellers/1?expand=contract_id.contact_id
GET /api/v2/subscribers?expand=customer_id,domain_id
```

Un champ qui ne peut pas être développé renvoie 422, un élément référencé que vous ne pouvez pas lire 403. Avec `soft_expand=true`, vous obtenez à la place uniquement ce qui peut être développé : ces champs et éléments sont omis. Un chemin mal formé comme `a..b` renvoie 400 dans tous les cas.

`expand` et `soft_expand` ne sont acceptés que sur les requêtes GET avec une réponse JSON, par exemple pas sur les écritures, sous `/auth` ni avec `Accept: text/csv` : ils y renvoient 400, sauf avec `soft_expand=true`.

Les collections peuvent aussi être filtrées selon les champs des éléments référencés : `<field>.<filtre de la collection référencée>=<valeur>`, à n'importe quelle profondeur. Seuls les éléments référencés que vous pouvez lire correspondent, et le filtre est combiné aux autres avec AND, même avec `search_or=true` :

```http
GET /api/v2/customers?contact_id.email=*@example.com
GET /api/v2/subscribers?customer_id.contact_id.email=*@example.com&status=active
```

Un tel filtre renvoie 422 si la collection référencée ne connaît pas le filtre, s'il correspond à trop d'éléments référencés (10000 par défaut) ou si la collection ne peut pas l'appliquer. `order_by` n'accepte pas ces champs.

### Champs différés

Les champs de liste d'un élément peuvent contenir de nombreuses entrées, par exemple les `alias_numbers` d'un abonné ou les `billing_profiles` d'un client. Par défaut, ils sont renvoyés sous forme de lien avec le nombre d'entrées :

```json
{
  "id": 5,
  "alias_numbers": {"type": "link", "url": "/api/v2/subscribers/5/@alias_numbers", "total_count": 3}
}
```

Le lien pointe vers le champ en tant que collection : le chemin de l'élément, `/@` et le nom du champ. Les champs qui ne sont jamais renvoyés comme données, les blobs des préférences, sont à la place une référence d'un type propre, `{"type": "blob", "url", "content_type", "size"}` (voir [Préférences](#concepts-preferences)) : `type` distingue une collection (`link`) d'un contenu enregistré (`blob`). Le préfixe `/@` est réservé à ces collections, aucun autre chemin ne l'utilise. Elle se lit uniquement avec GET et se pagine, se trie et se filtre comme toute autre collection, avec les filtres indiqués pour son opération. Les entrées qui sont des valeurs simples, comme les identifiants de `pbx_group_ids`, y sont renvoyées sous la forme `{"value": 12}` et sont filtrées et triées par `value`. Ces collections n'existent que par élément, il n'y a pas de `/subscribers/@alias_numbers`.

```http
GET /api/v2/subscribers/5/@alias_numbers?order_by=sn&rows=100&page=2
GET /api/v2/subscribers/5/@pbx_group_ids?value=12
```

`inline` renvoie à la place les champs différés sous forme de données, pour un élément comme pour une collection. Les champs différés d'une réponse sont indiqués avec le paramètre `inline` de son opération.

| Valeur | Renvoyé sous forme de données |
| --- | --- |
| noms de champs, séparés par des virgules | les champs nommés |
| `all` | tous les champs différés |
| `auto` | par élément, chaque champ d'au plus 1000 entrées, dans l'ordre de la page tant que la réponse ne dépasse pas 10000 entrées incluses ; les autres restent des liens |

```http
GET /api/v2/subscribers/5?inline=alias_numbers
GET /api/v2/subscribers?customer_id=3&inline=auto
```

Un champ nommé, ou inclus par `all`, de plus de 1000 entrées renvoie 422 avec l'URL de sa collection : lisez-le là, page par page. De même pour des champs nommés qui ont ensemble plus de 10000 entrées dans une réponse (tous les éléments d'une liste et les éléments développés comptent) : lisez moins de lignes ou utilisez `auto`. Les limites sont les paramètres de plateforme `performance.lazy_load.inline_max_items` (1000 par défaut) et `performance.lazy_load.inline_max_hard_limit` (10000 par défaut). Un nom qui n'est pas un champ différé de la réponse renvoie 422, `all` et `auto` ensemble 400.

Les écritures avec `Prefer: return=representation` renvoient leurs éléments comme GET et acceptent donc aussi `inline`. Un lien n'est pas une valeur : PUT remplace l'élément entier et rejette un lien renvoyé avec 422. Lisez l'élément avec `inline=all` avant de le modifier avec PUT, ou modifiez des champs isolés avec PATCH. Tous les champs inclus n'ont pas la forme de la requête : retirez `effective_start_time` des entrées des `billing_profiles` d'un client, et envoyez les `values` des conditions comme simples chaînes au lieu d'objets `{"id", "value"}`.

`expand` d'un champ différé l'inclut, avec les mêmes limites. `expand=all` ignore les champs différés qui ne sont pas inclus, ils gardent leur lien. `all` et `auto` s'appliquent aussi aux éléments développés, par exemple `expand=customer_id&inline=auto` renvoie les `billing_profiles` du client sous forme de données. Sur une collection `@<field>`, `inline` et `expand` portent sur les champs de ses entrées ; les collections de valeurs simples n'acceptent pas `expand` (400).

### Préférences

Les abonnés, clients, domaines, revendeurs et serveurs de peering ont des préférences, les réglages que la plateforme applique à leurs appels, par exemple `nat_sipping`, `concurrent_max` ou `allowed_clis`. Les préférences de chacun d'eux forment une ressource sans id propre à `/<owner>/{id}/preferences`, par exemple `/subscribers/5/preferences`.

#### Valeurs

```json
{
  "subscriber_id": 5,
  "display_name": "Alice",
  "nat_sipping": "yes",
  "concurrent_max": 3,
  "ignore_allowed_ips": false,
  "ncos": 12,
  "allowed_clis": {"type": "link", "url": "/api/v2/subscribers/5/preferences/@allowed_clis", "total_count": 2},
  "block_in_list": {"type": "link", "url": "/api/v2/subscribers/5/preferences/@block_in_list", "total_count": 0},
  "emergency_location_object": {"type": "blob", "url": "/api/v2/subscribers/5/preferences/@emergency_location_object", "content_type": "application/pidf+xml", "size": 412}
}
```

L'id du propriétaire (`subscriber_id`, `customer_id`, `domain_id`, `reseller_id` ou `server_id`) identifie le propriétaire. Les autres clés sont les noms des préférences, tels que le catalogue les liste (voir « Catalogue »). Une valeur a l'une de trois formes, selon le `multi_value` et le `data_type` de la préférence :

| Forme | Préférences | Exemple |
| --- | --- | --- |
| valeur simple | `multi_value` false | `"nat_sipping": "yes"` |
| lien vers une liste (`"type": "link"`) | `multi_value` true | `"allowed_clis": {"type": "link", "url": ".../@allowed_clis", "total_count": 2}` |
| référence de blob (`"type": "blob"`) | `data_type` `blob` | `"emergency_location_object": {"type": "blob", "url": ".../@emergency_location_object", "content_type": "application/pidf+xml", "size": 412}` |

Les valeurs simples ont le type du `data_type` de la préférence : `boolean` vaut true ou false, `int` est un nombre, `string` et `enum` une chaîne, `enum` l'une des `enum_values` du catalogue. Les préférences qui renvoient à d'autres ressources, comme `ncos` ou `rewrite_rule_set`, contiennent l'id de la ressource.

Une préférence non définie est absente. C'est alors le niveau suivant qui s'applique : pour un abonné la valeur de son profil d'abonné, puis celle de son domaine (voir « Préférences effectives »), et si aucun niveau ne la définit, la `default_value` du catalogue.

#### Listes

Les listes sont des champs différés (voir « Champs différés ») : toujours présentes, sous forme de lien avec le nombre d'entrées (`total_count` 0 si elle est vide), ou avec `inline` sous forme de tableau de chaînes. L'url du lien renvoie la liste sous forme de collection d'entrées `{"value": "..."}`, filtrée et triée par `value` :

```http
GET /api/v2/subscribers/5/preferences?inline=allowed_clis
GET /api/v2/subscribers/5/preferences?inline=all
GET /api/v2/subscribers/5/preferences/@allowed_clis?value=43*&order_by=value
```

#### Blobs

Les blobs contiennent un document de n'importe quel type de contenu, comme l'`emergency_location_object` d'un abonné ou l'`emergency_provider_info` d'un domaine. Un blob défini est une référence avec son type de contenu et sa taille en octets, un blob non défini est absent. Les blobs ne sont jamais renvoyés comme données : `inline=all` les laisse sous forme de références, et un blob nommé dans `inline` renvoie 422.

```json
"emergency_location_object": {
  "type": "blob",
  "url": "/api/v2/subscribers/5/preferences/@emergency_location_object",
  "content_type": "application/pidf+xml",
  "size": 412
}
```

L'`url` renvoie le blob. Avec `Accept: application/json`, c'est du JSON avec le contenu encodé en base64 dans `data` :

```shell
curl -u 'administrator:secret' -H 'Accept: application/json' \
  https://ngcp.example.com:1443/api/v2/subscribers/5/preferences/@emergency_location_object
```

```json
{"content_type": "application/pidf+xml", "size": 412, "data": "PD94bWwgdmVyc2lvbj0iMS4wIj8+..."}
```

Avec `Accept` égal à son type de contenu ou à `application/octet-stream`, elle renvoie les octets enregistrés tels quels, avec le type de contenu enregistré :

```shell
curl -u 'administrator:secret' -H 'Accept: application/octet-stream' -o location.xml \
  https://ngcp.example.com:1443/api/v2/subscribers/5/preferences/@emergency_location_object
```

Un blob s'écrit sous la forme `{"content_type", "data"}`, avec le contenu encodé en base64 dans `data` et un type de contenu de 1 à 128 caractères, avec PUT ou avec `add` ou `replace` de PATCH. `remove` de PATCH le supprime, de même que PUT sans lui et `null` :

```shell
curl -u 'administrator:secret' -X PATCH -H 'Accept: application/json' \
  -H 'Content-Type: application/json-patch+json' \
  -d '[{"op": "add", "path": "/emergency_location_object", "value": {"content_type": "application/pidf+xml", "data": "'"$(base64 -w0 location.xml)"'"}}]' \
  https://ngcp.example.com:1443/api/v2/subscribers/5/preferences
```

```json
[{"op": "remove", "path": "/emergency_location_object"}]
```

#### Tous les propriétaires

`/<owner>/preferences`, par exemple `/domains/preferences`, liste les préférences de tous les propriétaires que vous pouvez lire, chaque entrée avec un lien vers les préférences de son propriétaire. Elle filtre par l'id du propriétaire, par ses parents comme `reseller_id` et par les champs du propriétaire, par exemple `domain_id.domain=*.example.org`.

`attribute=<name>` renvoie les propriétaires pour lesquels la préférence est définie directement. Les valeurs héritées ne comptent pas. `value` restreint cela aux propriétaires ayant l'une des valeurs indiquées : les booléens s'indiquent par true ou false, les références par l'id et `allowed_ips` par l'adresse ou le réseau. `value` sans `attribute` renvoie 400. Il n'y a pas de `/<owner>/preferences/{id}`, ni de POST ni de DELETE.

```http
GET /api/v2/domains/preferences?attribute=allowed_ips&value=10.0.0.*
GET /api/v2/subscribers/preferences?customer_id=3&attribute=ncos
```

#### Modifier les préférences

PUT remplace les préférences : une préférence omise est supprimée, et le niveau suivant s'applique de nouveau. Un lien ou une référence de blob, tels que GET les renvoie, laisse la liste ou le blob inchangé, de sorte que les préférences peuvent être renvoyées telles qu'elles ont été lues. Les préférences `read_only` ne peuvent qu'être omises ou envoyées avec leur valeur actuelle. `null` supprime une valeur simple ou un blob, une liste est vidée avec `[]`. Les préférences inconnues, celles d'un autre niveau et les valeurs du mauvais type renvoient 422, avec une erreur par problème. `PUT` et `PATCH` sur `/<owner>/preferences` modifient les préférences de plusieurs propriétaires à la fois, par id du propriétaire.

PATCH travaille sur les préférences telles que GET les renvoie avec toutes les listes incluses : les listes sont des tableaux de chaînes, les blobs `{"content_type", "size"}`. Les opérations sont décrites dans [JSON Patch](#concepts-json-patch), avec ces différences :

- Une préférence non définie ne fait pas partie des préférences. `add` et `replace` la définissent, `remove` ne change rien, tandis que `test`, ainsi que `copy` ou `move` depuis elle renvoient 409.
- `remove` d'une préférence supprime toutes ses valeurs : une liste est vidée, un blob supprimé, et le niveau suivant s'applique de nouveau.
- `remove` avec un `value`, une valeur ou un tableau de valeurs, supprime ces entrées d'une liste où qu'elles soient, ou une valeur simple si elle est égale. Une valeur qui n'est pas présente renvoie 409 (`PREFERENCE_VALUE_NOT_FOUND`) et rien n'est supprimé. `value` sur `remove` d'un chemin sous la préférence, comme `/allowed_clis/0`, renvoie 400.
- L'id du propriétaire ne peut être envoyé qu'avec sa propre valeur, une autre renvoie 422 (`PREFERENCE_OWNER_ID_MISMATCH`).
- Une liste n'accepte pas d'entrées en double (422 `PREFERENCE_VALUE_DUPLICATE`).

```http
PATCH /api/v2/subscribers/5/preferences
Content-Type: application/json-patch+json

[
  {"op": "add", "path": "/allowed_clis/-", "value": "4311*"},
  {"op": "remove", "path": "/block_in_list", "value": ["4312345", "4398*"]},
  {"op": "replace", "path": "/nat_sipping", "value": "yes"},
  {"op": "remove", "path": "/concurrent_max"}
]
```

#### Catalogue

Le catalogue `/preferences-meta` décrit chaque préférence : les niveaux où elle peut être définie (`levels`), si elle contient une liste (`multi_value`), son `data_type` (`boolean`, `int`, `string`, `enum` ou `blob`), si elle est `read_only`, sa `default_value`, et pour les préférences `enum` les valeurs autorisées dans `enum_values`, que les autres préférences n'ont pas. `level=<level>`, par exemple `/preferences-meta?level=domain`, liste les préférences d'un niveau, et leurs `enum_values` sont alors uniquement les valeurs autorisées à ce niveau.

Il y a dix niveaux : `subscriber`, `subscriber_profile`, `customer`, `customer_location`, `domain`, `reseller`, `peering_server`, `pbx_device_model`, `pbx_device_profile` et `pbx_field_device`. Seuls `subscriber`, `customer`, `domain`, `reseller` et `peering_server` ont pour l'instant des routes de préférences en v2. Les préférences des autres niveaux figurent dans le catalogue, mais ne peuvent pas encore être lues ni modifiées.

`default_value` est la valeur d'une préférence lorsqu'aucun niveau dont le propriétaire hérite ne la définit, telle que le traitement des appels de la plateforme l'applique : `false` pour les booléens, la valeur de la plateforme pour les préférences qui en ont une, comme `sst_enable` ou `sst_expires` (en partie issue de la configuration de la plateforme), et `null` pour toutes les autres, qui n'ont alors aucune valeur, par exemple `concurrent_max` sans limite. Ce n'est pas une valeur à envoyer : la définir en fait la valeur propre du propriétaire, qui ne suit plus le niveau suivant. `is_default` d'une entrée de `enum_values` est autre chose : la valeur que la plateforme enregistre pour un propriétaire lors de sa création. Les deux peuvent différer : les nouveaux propriétaires reçoivent `sst_enable` `no`, alors que sa `default_value` est `yes`.

```http
GET /api/v2/preferences-meta?attribute=sst_enable&inline=enum_values
GET /api/v2/preferences-meta?level=domain&data_type=enum
```

Les rôles d'administrateur voient en plus `expose_to_customer` et `expose_to_subscriber`, c'est-à-dire si la préférence peut être vue par les utilisateurs client et abonné. Les rôles d'abonné ne voient que les préférences qui leur sont exposées, dans le catalogue comme dans les préférences des propriétaires.

#### Préférences effectives

`/subscribers/{id}/effective-preferences` renvoie les valeurs qui s'appliquent à un abonné : pour chaque préférence sa propre valeur, sinon celle de son profil d'abonné, sinon celle de son domaine. Les listes pointent vers les entrées du niveau qui s'applique, les blobs sont ceux de l'abonné lui-même. Les préférences qu'aucun niveau ne définit sont absentes, leur `default_value` s'applique. Elle est en lecture seule.

### Création et modification de données

Chaque méthode s'applique à un élément ou, sur le chemin de la collection, à plusieurs éléments en une seule requête :

| Méthode | Un élément | Plusieurs éléments | Succès |
| --- | --- | --- | --- |
| POST | `/resource` avec un objet | `/resource` avec un tableau d'objets | 201 |
| PUT | `/resource/{id}` avec l'objet complet | `/resource` avec des objets indexés par id | 204 |
| PATCH | `/resource/{id}` avec des opérations JSON Patch | `/resource` avec des opérations indexées par id | 204 |
| DELETE | `/resource/{id}` | `/resource` avec un tableau d'id | 204 |

PUT remplace l'élément, les champs omis sont donc réinitialisés. PATCH ne modifie que les champs qu'il désigne, avec les opérations décrites dans [JSON Patch](#concepts-json-patch).

#### Éléments individuels

```http POST
POST /api/v2/customercontacts
Content-Type: application/json

{"reseller_id": 1, "email": "alice@example.com", "firstname": "Alice", "status": "active"}
```

```http PUT
PUT /api/v2/customercontacts/7
Content-Type: application/json

{"reseller_id": 1, "email": "alice@example.com", "firstname": "Alice", "lastname": "Smith", "status": "active"}
```

```http PATCH
PATCH /api/v2/customercontacts/7
Content-Type: application/json-patch+json

[
  {"op": "replace", "path": "/firstname", "value": "Alice"},
  {"op": "add", "path": "/company", "value": "Example Ltd"},
  {"op": "remove", "path": "/faxnumber"}
]
```

```http DELETE
DELETE /api/v2/customercontacts/7
```

#### En masse

```http POST
POST /api/v2/customercontacts
Content-Type: application/json
Prefer: return=id

[
  {"reseller_id": 1, "email": "alice@example.com", "status": "active"},
  {"reseller_id": 1, "email": "bob@example.com", "status": "active"}
]
```

```http PUT
PUT /api/v2/customercontacts
Content-Type: application/json

{
  "7": {"reseller_id": 1, "email": "alice@example.com", "status": "active"},
  "9": {"reseller_id": 1, "email": "bob@example.com", "status": "terminated"}
}
```

```http PATCH
PATCH /api/v2/customercontacts
Content-Type: application/json-patch+json

{
  "7": [{"op": "replace", "path": "/city", "value": "Graz"}],
  "9": [{"op": "replace", "path": "/city", "value": "Linz"}]
}
```

```http DELETE
DELETE /api/v2/customercontacts
Content-Type: application/json

[7, 9]
```

Un POST en masse sans `Prefer` renvoie 204 ; demandez donc `return=id` ou `return=representation` pour obtenir les nouveaux id.

### JSON Patch

Le corps d'un PATCH est un document JSON Patch ([RFC 6902](https://www.rfc-editor.org/rfc/rfc6902)), envoyé avec `Content-Type: application/json-patch+json` : un tableau d'opérations. Elles sont appliquées dans l'ordre à l'élément tel que GET le renvoie, avec ses champs différés sous forme de données, chaque opération au résultat de la précédente. Les champs modifiés sont ensuite validés comme pour un PUT. L'élément n'est modifié que si toutes les opérations réussissent et que le résultat est valide. Si l'une d'elles échoue, rien n'est modifié. Une opération seule peut aussi être envoyée sans le tableau.

| Opération | Membres | Sur un champ | Sur une entrée de tableau |
| --- | --- | --- | --- |
| `add` | `path`, `value` | Définit le champ. Un champ défini reçoit la nouvelle valeur | Insère la valeur à l'index, les entrées suivantes reculent. `-` l'ajoute à la fin |
| `remove` | `path` | Supprime la valeur du champ | Supprime l'entrée, les entrées suivantes avancent |
| `replace` | `path`, `value` | Remplace la valeur. Un champ non défini est défini | Remplace l'entrée. L'entrée doit exister |
| `move` | `from`, `path` | Déplace la valeur de `from` vers `path` : `remove` à `from`, puis `add` à `path` | De même avec des entrées, y compris vers un autre tableau |
| `copy` | `from`, `path` | Copie la valeur de `from` vers `path` comme `add` | De même avec des entrées, y compris vers un autre tableau |
| `test` | `path`, `value` | Vérifie que la valeur est égale à `value`, sinon la requête renvoie 409 | De même pour une entrée |

`add` et `replace` ne diffèrent que sur les tableaux : `add` insère une entrée, `replace` en écrase une. Sur un champ, les deux définissent la valeur, que le champ soit défini ou non.

#### Chemins

`path` et `from` sont des JSON Pointers ([RFC 6901](https://www.rfc-editor.org/rfc/rfc6901)), les noms des champs et les index des entrées, chacun après un `/` :

| Chemin | Désigne |
| --- | --- |
| `/firstname` | le champ `firstname` |
| `/primary_number/sn` | le membre `sn` de l'objet `primary_number` |
| `/allowed_clis` | le tableau `allowed_clis` entier |
| `/allowed_clis/0` | la première entrée de `allowed_clis` |
| `/allowed_clis/-` | la position après la dernière entrée, avec `add` uniquement |
| `/alias_numbers/0/sn` | le membre `sn` de la première entrée de `alias_numbers` |
| `/a~1b` | un champ nommé `a/b` : `~1` représente `/`, `~0` représente `~` |

Les index d'un tableau commencent à 0 et s'écrivent sans zéros en tête. `add` accepte de 0 jusqu'à la longueur du tableau, et la longueur ajoute à la fin comme `-`. Les autres opérations acceptent de 0 jusqu'à la longueur moins un. Un index en dehors de ces limites, `-` avec une autre opération que `add` et un chemin sous un champ qui n'existe pas (`/company/name` quand `company` n'est pas un objet) renvoient 409, de même qu'un `from` qui n'existe pas.

Les membres que la RFC 6902 ne définit pas pour une opération sont rejetés avec 400 (`JSON_PATCH_MEMBER_UNKNOWN`), et non ignorés comme le prévoit la RFC 6902. Un client qui envoie `value` avec `remove`, ou `mode` comme l'acceptait l'API v1, attend une autre modification que celle que fait l'opération, et reçoit une erreur au lieu de cette modification. Le seul membre supplémentaire est `value` sur `remove` dans les préférences (voir « Préférences »).

#### Champs

Les exemples modifient le contact client 7 avec `PATCH /api/v2/customercontacts/7`. Seules les opérations sont montrées. Un champ non défini fait partie de l'élément avec la valeur `null`, tel que GET le renvoie : `test` avec `null` vérifie qu'il n'est pas défini, et `copy` depuis lui copie `null`. Les préférences diffèrent : une préférence non définie n'en fait pas partie (voir « Préférences »).

`replace` et `add` définissent un champ, qu'il soit défini ou non :

```json
[
  {"op": "replace", "path": "/firstname", "value": "Alice"},
  {"op": "add", "path": "/company", "value": "Example Ltd"}
]
```

Les valeurs ont le type du champ : les chaînes entre guillemets, les nombres sans, les booléens sous la forme `true` ou `false` (pas `1` ou `0`). Une valeur d'un autre type renvoie 422 :

```json
[{"op": "replace", "path": "/newsletter", "value": false}]
```

`remove` supprime la valeur d'un champ, `null` avec `replace` ou `add` fait de même. Supprimer un champ non défini ne change rien. Un champ obligatoire ne peut être ni supprimé ni mis à `null`, les deux renvoient 422 :

```json
[
  {"op": "remove", "path": "/company"},
  {"op": "replace", "path": "/faxnumber", "value": null}
]
```

`move` et `copy` prennent la valeur d'un autre champ. `move` la supprime à cet endroit :

```json
[
  {"op": "move", "from": "/phonenumber", "path": "/mobilenumber"},
  {"op": "copy", "from": "/mobilenumber", "path": "/faxnumber"}
]
```

Les champs que l'élément n'a pas, et les champs en lecture seule, comme `id` ou `create_timestamp`, renvoient 422 avec toute opération qui les modifie :

```json
{"pointer": "/nickname", "code": "whitelistValidation", "message": "property nickname should not exist"}
```

#### Objets

Un objet est remplacé en entier, ou membre par membre avec un chemin plus long. Les exemples modifient l'abonné 5 avec `PATCH /api/v2/subscribers/5` :

```json
[{"op": "replace", "path": "/primary_number", "value": {"cc": 43, "ac": "1", "sn": "234567"}}]
```

```json
[
  {"op": "test", "path": "/primary_number/cc", "value": 43},
  {"op": "replace", "path": "/primary_number/sn", "value": "234568"}
]
```

Les membres suivent les règles des champs : `add` et `replace` définissent un membre, `remove` le supprime si l'objet reste valide, un membre inconnu renvoie 422 (pointeur `/primary_number/foo`). Le `primary_number` d'un abonné est obligatoire, donc le supprimer ou supprimer l'un de ses membres obligatoires renvoie 422. Un chemin sous un membre qui n'existe pas, par ex. `/primary_number/foo/bar`, renvoie 409.

#### Tableaux

Les exemples modifient les `allowed_clis` de l'abonné 5 avec `PATCH /api/v2/subscribers/5/preferences`, qui valent au départ `["4310*", "4320*", "4330*"]`. Chaque exemple part de ces entrées.

`-` ajoute une entrée à la fin, un index l'insère à cette position et les entrées suivantes reculent :

```json
[{"op": "add", "path": "/allowed_clis/-", "value": "4340*"}]
```

`["4310*", "4320*", "4330*", "4340*"]`

```json
[{"op": "add", "path": "/allowed_clis/0", "value": "4300*"}]
```

`["4300*", "4310*", "4320*", "4330*"]`

Plusieurs valeurs s'ajoutent à la fin avec un `add` par valeur. Elles sont ajoutées dans l'ordre des opérations, toutes ou aucune :

```json
[
  {"op": "add", "path": "/allowed_clis/-", "value": "123"},
  {"op": "add", "path": "/allowed_clis/-", "value": "456"}
]
```

`["4310*", "4320*", "4330*", "123", "456"]`

`remove` avec un index supprime l'entrée à cette position, `replace` avec un index l'écrase. L'entrée doit exister : `/allowed_clis/3` renvoie 409 ici.

```json
[{"op": "remove", "path": "/allowed_clis/0"}]
```

`["4320*", "4330*"]`

```json
[{"op": "replace", "path": "/allowed_clis/1", "value": "4321*"}]
```

`["4310*", "4321*", "4330*"]`

Il n'y a pas de pointeur pour la dernière entrée : supprimez-la par son index et vérifiez d'abord sa valeur avec `test`. Si la liste a changé entre-temps, la requête renvoie 409 et ne supprime rien :

```json
[
  {"op": "test", "path": "/allowed_clis/2", "value": "4330*"},
  {"op": "remove", "path": "/allowed_clis/2"}
]
```

Dans les préférences, `remove` avec un `value` supprime des entrées par leur valeur, où qu'elles soient, et renvoie 409 si l'une d'elles est absente (`PREFERENCE_VALUE_NOT_FOUND`) :

```json
[{"op": "remove", "path": "/allowed_clis", "value": ["4310*", "4330*"]}]
```

`["4320*"]`

Sans index, `replace` et `add` définissent le tableau entier et `remove` le supprime. Un tableau vide le vide :

```json
[{"op": "replace", "path": "/allowed_clis", "value": ["4350*", "4360*"]}]
```

```json
[{"op": "replace", "path": "/allowed_clis", "value": []}]
```

```json
[{"op": "remove", "path": "/allowed_clis"}]
```

`[]` après chacun des deux derniers. Pour les préférences, `remove` signifie aussi que le niveau suivant s'applique de nouveau (voir « Préférences »).

`move` déplace une entrée vers une autre position, y compris vers un autre tableau, `copy` la copie. Avec des chemins sans index, elles déplacent ou copient le tableau entier :

```json
[
  {"op": "move", "from": "/allowed_clis/2", "path": "/allowed_clis/0"},
  {"op": "copy", "from": "/allowed_clis/0", "path": "/block_out_list/-"}
]
```

`allowed_clis` `["4330*", "4310*", "4320*"]`, `"4330*"` est ajouté à la fin de `block_out_list`.

```json
[{"op": "copy", "from": "/allowed_clis", "path": "/block_in_list"}]
```

`test` compare une entrée, ou le tableau entier tel que `inline` le renvoie. Ici une nouvelle entrée n'est ajoutée que si personne n'a modifié la liste entre-temps :

```json
[
  {"op": "test", "path": "/allowed_clis", "value": ["4310*", "4320*", "4330*"]},
  {"op": "add", "path": "/allowed_clis/-", "value": "4340*"}
]
```

Les tableaux d'objets fonctionnent de la même façon. Le chemin d'une entrée peut se poursuivre jusqu'à ses membres :

```http
PATCH /api/v2/subscribers/5
Content-Type: application/json-patch+json

[
  {"op": "add", "path": "/alias_numbers/-", "value": {"cc": 43, "ac": "1", "sn": "234599"}},
  {"op": "replace", "path": "/alias_numbers/0/sn", "value": "234598"}
]
```

Certains tableaux d'objets ne peuvent être envoyés qu'en entier, comme avec PUT, par ex. les `billing_profiles` d'un client. Ici, le même patch définit `billing_profile_definition` à `profiles`. Les profils indiqués remplacent les profils futurs et s'appliquent à partir de leur `start`. Le profil actuel reste en place :

```http
PATCH /api/v2/customers/3
Content-Type: application/json-patch+json

[
  {"op": "add", "path": "/billing_profile_definition", "value": "profiles"},
  {"op": "replace", "path": "/billing_profiles", "value": [
    {"profile_id": 2, "start": "2027-12-01 00:00:00"},
    {"profile_id": 3, "start": "2028-01-01 00:00:00"}
  ]}
]
```

#### Modifications conditionnelles

`test` rend une modification conditionnelle. Si le nom de famille n'est plus Smith, la requête renvoie 409 et ne modifie rien :

```http
PATCH /api/v2/customercontacts/7
Content-Type: application/json-patch+json

[
  {"op": "test", "path": "/lastname", "value": "Smith"},
  {"op": "replace", "path": "/lastname", "value": "Jones"},
  {"op": "add", "path": "/company", "value": "Example Ltd"},
  {"op": "remove", "path": "/faxnumber"}
]
```

`test` avec `null` vérifie qu'un champ n'est pas défini. Chaque opération voit le résultat des précédentes, donc un `test` après une modification vérifie la valeur modifiée.

#### `mode` de l'API v1

L'API v1 ajoutait un tableau entier à une liste en une seule opération avec `mode`. En v2, cela renvoie 400 (`JSON_PATCH_MODE_UNSUPPORTED`) :

```json
[{"op": "add", "path": "/allowed_clis", "value": ["123", "456"], "mode": "append"}]
```

La RFC 6902 n'a pas d'opération qui insère plusieurs entrées à la fois, et v2 n'en ajoute pas : les bibliothèques JSON Patch génériques des clients interpréteraient une telle opération autrement. Un `add` avec `-` par valeur fait la même chose que `mode: append` :

```json
[
  {"op": "add", "path": "/allowed_clis/-", "value": "123"},
  {"op": "add", "path": "/allowed_clis/-", "value": "456"}
]
```

Le résultat est le même dans tous les cas : les opérations sont appliquées dans leur ordre, chacune au résultat de la précédente, donc `"123"` et `"456"` se retrouvent à la fin de la liste dans cet ordre, après les entrées qui y étaient. Elles sont appliquées dans une seule transaction : si l'une d'elles échoue, par ex. parce que `"456"` est déjà dans la liste, aucune n'est ajoutée. D'autres opérations de la même requête peuvent venir avant ou après elles. Pour définir plutôt la liste entière en une fois, utilisez `replace` sans index.

#### Erreurs

| Statut | Quand | Pointeur |
| --- | --- | --- |
| 400 | Le corps n'est pas un tableau d'opérations, une opération est inconnue (`op`), il lui manque un membre (`value`, `from`) ou elle en a un que la RFC 6902 ne définit pas pour elle, comme `mode` (`INVALID_JSON_PATCH`) | dans le patch : `/0/op`, `/0/value`, `/0/mode` |
| 409 | Un `test` a échoué, un `path` ou un `from` n'existe pas, un index est hors limites (`JSON_PATCH_CONFLICT`), une valeur à supprimer est absente (`PREFERENCE_VALUE_NOT_FOUND`) | dans le patch : `/1/value`, `/0/path`, `/1/from`, `/0/value/1` |
| 422 | L'élément modifié n'est pas valide : une valeur du mauvais type, un champ inconnu ou en lecture seule, un champ obligatoire supprimé (`VALIDATION_FAILED`, ou un code de la ressource comme `PREFERENCE_VALUE_INVALID`) | vers le champ de l'élément : `/newsletter`, `/primary_number/cc`, `/allowed_clis/3` |

Les pointeurs des erreurs 400 et 409 pointent dans le document de patch, `/1/value` est la `value` de la deuxième opération. Ceux des erreurs 422 pointent vers le champ de l'élément. Dans un PATCH en masse, ils commencent par l'id : `/7/1/value`, `/7/newsletter`.

```json
{
  "statusCode": 409,
  "errorCode": "JSON_PATCH_CONFLICT",
  "errors": [{"pointer": "/0/value", "code": "TEST_OPERATION_FAILED", "message": "test operation failed"}]
}
```

### Limites des requêtes

Chaque requête est limitée, afin qu'une seule requête ne puisse pas retenir les autres ni la plateforme. Les limites sont des paramètres de plateforme de l'API :

| Paramètre | Par défaut | Limite | Au-delà |
| --- | --- | --- | --- |
| `performance.read_rows_limit` | `10000` | `rows` d'une requête GET avec une réponse JSON | 400 `INVALID_PARAMETER` |
| `performance.write_items_limit` | `10000` | Éléments d'une requête en masse : tableau POST, PUT ou PATCH par id, ids DELETE ; lignes d'un import CSV ; événements d'un import iCalendar | 413 `BULK_TOO_LARGE`, import CSV 413 `CSV_TOO_MANY_ROWS` |
| `performance.write_body_limit` | `20mb` | Corps JSON de la requête | 413 `BODY_TOO_LARGE` |
| `performance.write_file_limit` | `50mb` | Fichier téléversé : import CSV, iCalendar, modèle de facture | 413 `FILE_TOO_LARGE` |
| `fileshare.limits.upload_size` | `10485760` | Téléversement fileshare, en octets (10 Mo), `0` = sans limite | 413 `FILE_TOO_LARGE` |
| `performance.read_file_limit` | `50mb` | Export CSV (`Accept: text/csv`) | 422 `EXPORT_TOO_LARGE` |
| `performance.lazy_load.inline_max_items` | `1000` | Entrées d'un champ différé inclus, aussi le seuil de `inline=auto` | 422 `INLINE_TOO_LARGE` |
| `performance.lazy_load.inline_max_hard_limit` | `10000` | Entrées incluses d'une réponse, sur tous ses éléments et éléments développés | 422 `INLINE_TOO_LARGE` |
| `expand.filter_max_ids` | `10000` | Éléments référencés auxquels un filtre sur un champ référencé peut correspondre | 422 `EXPAND_NOT_POSSIBLE` |

Les nombres sont des entiers à partir de 1. Les tailles sont un nombre avec l'unité `b`, `kb`, `mb` ou `gb` (multiples de 1024, casse indifférente, décimales permises comme `1.5mb`) ; `fileshare.limits.upload_size` est un simple nombre d'octets. Un paramètre non défini a sa valeur par défaut. Le message d'erreur indique la limite configurée, p. ex. `The file is larger than the 50mb allowed`.

- Une requête en masse ou un import CSV au-delà de la limite d'éléments est rejeté avant la validation de ses éléments et rien n'en est écrit : répartissez-le sur plusieurs requêtes. Un fichier CSV n'est lu que jusqu'à la première ligne au-delà de la limite.
- `rows` vaut 10 s'il n'est pas indiqué. Il n'avait pas de limite supérieure auparavant : lisez les grandes collections page par page.
- Un export CSV contient toutes les lignes correspondant aux filtres de recherche, lues comme un état cohérent ; `rows` et `page` ne s'y appliquent pas. Un export au-delà de la limite est rejeté avant tout envoi : restreignez-le avec des filtres de recherche.
- Champs différés et filtres sur des champs référencés : voir « Champs différés » et « Ressources liées » plus haut.

### Date/heure et fuseaux horaires

Il existe deux types de champs date/heure. Les schémas ci-dessous marquent chaque champ avec `x-timezone` :

| Type | Champs | Format | Schéma |
| --- | --- | --- | --- |
| Date/heure | `create_timestamp`, `sent_date` et tous les autres instants | RFC 3339 avec décalage et millisecondes, `2026-12-01T00:00:00.000+01:00` (`…Z` pour UTC) | `format: date-time`, `x-timezone: user` |
| Local (plateforme) | valeurs de facturation : `billing_profiles` du client `start`, `stop`, `effective_start_time` ; facture `period_start`, `period_end` | heure de la plateforme telle que stockée, sans décalage, `2026-12-01 00:00:00` | `format: local-date-time` ou `local-time`, `x-timezone: platform` |

Le paramètre de requête `tz` sélectionne le fuseau horaire des valeurs date/heure, sur chaque route et chaque méthode :

| `tz` | Valeurs date/heure | Valeurs locales |
| --- | --- | --- |
| non défini | le fuseau horaire de l'utilisateur | heure de la plateforme, telle que stockée |
| nom IANA, p. ex. `Europe/Vienna`, `UTC` | ce fuseau horaire | heure de la plateforme, telle que stockée |
| `owner` | chaque élément dans le fuseau horaire de son propriétaire (clients, factures), les objets développés dans celui de leur propre propriétaire ; le fuseau horaire de l'utilisateur pour les autres ressources | heure de la plateforme, telle que stockée |

Toute autre valeur est rejetée avec 400 (`errors[].parameter` vaut `tz`).

Le fuseau horaire de l'utilisateur est celui du compte authentifié :

- abonné, administrateur d'abonnés : contact de l'abonné, sinon contact du client, sinon contact du revendeur, sinon celui de la plateforme
- administrateur lié à un revendeur : contact du revendeur, sinon celui de la plateforme
- autres administrateurs et requêtes sans authentification : celui de la plateforme

Le fuseau horaire du propriétaire des clients et des factures est celui du contact du client, sinon du contact du revendeur, sinon celui de la plateforme. Le champ `timezone` des contacts et des abonnés accepte des noms IANA ou null ; `GET /timezones` les liste.

```http
GET /api/v2/customers/7                 "create_timestamp": "2026-11-06T11:31:33.000+01:00"   (system admin)
GET /api/v2/customers/7                 "create_timestamp": "2026-11-06T05:31:33.000-05:00"   (reseller admin in New York)
GET /api/v2/customers/7?tz=owner        "create_timestamp": "2026-11-06T19:31:33.000+09:00"   (customer in Tokyo)
GET /api/v2/customers/7?tz=UTC          "create_timestamp": "2026-11-06T10:31:33.000Z"
```

Les valeurs locales représentent l'heure de la plateforme pour tout le monde et ne changent jamais avec `tz`, de sorte que la facturation fonctionne comme pour la tarification et l'émission des factures. Les dates invalides ou nulles stockées dans la base de données sont renvoyées comme null.

Les calculs de facturation utilisent le fuseau horaire de facturation du client : son propre fuseau (comme pour `tz=owner`) si son forfait de profils a le mode de début d'intervalle de solde `1st_tz` ou `create_tz`, sinon celui de la plateforme, comme pour la tarification. Il détermine le mois d'une `period` de facture et de son numéro de série, les dates et heures imprimées dans le PDF de la facture et le début du premier intervalle de solde d'un nouveau client. Les valeurs stockées et renvoyées restent en heure de la plateforme.

La saisie suit les mêmes règles. Une valeur date/heure sans décalage, dans un corps de requête ou un filtre, est lue dans le fuseau horaire que la réponse utilise pour ce champ ; une valeur avec décalage ou annotation de zone est prise telle quelle. Une valeur locale sans décalage est stockée telle que fournie ; avec un décalage, elle est convertie en heure de la plateforme :

| Sans décalage | Avec décalage ou zone |
| --- | --- |
| `2026-12-01 00:00:00`, `2026-12-01 00:00:00.123`, `2026-12-01T00:00:00`, `2026-12-01T00:00` | `2026-12-01T00:00:00Z`, `2026-12-01T00:00:00+09:00`, `+0900`, `+09` |
| `2026-12-01` (00:00), `2026-12` (premier jour, 00:00), `20261201T000000`, `20261201` | `2026-12-01T00:00:00[Asia/Tokyo]`, `2026-12-01T00:00:00+09:00[Asia/Tokyo]` |

Jusqu'à 9 chiffres décimaux sont acceptés. Les champs locaux contenant uniquement l'heure acceptent `18:00:00` ou `18:00` sans décalage. Les dates de semaine, les dates ordinales et `24:00:00` sont rejetées. Une valeur date/heure sans décalage qui n'existe pas ou existe deux fois dans son fuseau horaire (changements d'heure d'été) est rejetée : envoyez-la avec un décalage, p. ex. `2026-10-25T02:30:00+01:00`. Une valeur locale qui ne peut pas être enregistrée en heure de la plateforme est également rejetée : sans décalage, dans l'heure que les horloges de la plateforme sautent, ou avec décalage, dans l'heure répétée d'automne de la plateforme. Dans les chaînes de requête, encodez le `+` d'un décalage en `%2B`.

```http
PUT /api/v2/customers/7    "billing_profiles": [{"profile_id": 2, "start": "2026-12-01 05:00"}]            stored as 2026-12-01 05:00:00
PUT /api/v2/customers/7    "billing_profiles": [{"profile_id": 2, "start": "2026-12-01T05:00:00+09:00"}]   stored as 2026-11-30 21:00:00
GET /api/v2/invoices?period_start_ge=2026-12-01                                                          platform time, as listed
POST /api/v2/invoices      "period": "2026-12"   (customer in Tokyo, 1st_tz package)                     period_start 2026-11-30 16:00:00 (Vienna)
```

Les valeurs de requête invalides (`tz`, une valeur de filtre non analysable ou ambiguë, `*` sur un filtre date/heure) renvoient 400 avec `errors[].parameter` ; les valeurs de corps invalides renvoient 422 avec `errors[].pointer`.

Conservez le même `tz` pour un GET et pour le PUT ou PATCH qui le suit, y compris pour les opérations PATCH `test`, qui comparent la valeur telle qu'elle est restituée. Les intégrations et exports qui ont besoin de valeurs stables utilisent `tz=UTC`. Les entrées du journal conservent `timestamp` sous forme de nombre d'époque Unix et stockent `content` en UTC.

Différences avec API v1 :

- v1 renvoie `YYYY-MM-DD HH:MM:SS` à l'heure du serveur sans décalage ; v2 renvoie du RFC 3339 avec décalage, par défaut dans le fuseau horaire de l'utilisateur. Les valeurs locales conservent le format v1.
- v1 prend en charge `tz` sur quelques ressources seulement, v2 sur toutes, y compris pour les écritures et les filtres. `use_owner_tz=1` correspond à `tz=owner` (`use_owner_tz` est rejeté comme paramètre inconnu).
- v1 lit les valeurs date/heure sans décalage à l'heure du serveur, v2 dans le fuseau horaire de l'utilisateur. Les valeurs locales sont à l'heure de la plateforme dans les deux.
- Un `tz` invalide renvoie 400 (v1 : 422 ou ignoré). Les valeurs de filtre avec décalage sont converties correctement, et les valeurs date/heure ambiguës à cause de l'heure d'été sont rejetées au lieu d'être résolues silencieusement.
- Les périodes de facture (`period`), les numéros de série et les dates du PDF suivent le fuseau horaire de facturation du client, et le premier intervalle de solde d'un client avec un forfait `1st_tz`/`create_tz` commence à minuit dans son fuseau (v1 : heure du serveur ou UTC).

### Erreurs

Toutes les erreurs ont le même corps JSON :

```json
{
  "tx": "725d5b49f5674d719db795cf2f81262e",
  "statusCode": 422,
  "path": "/api/v2/customercontacts",
  "method": "POST",
  "error": "Unprocessable Entity",
  "errorCode": "VALIDATION_FAILED",
  "message": "Validation failed",
  "errors": [
    {"pointer": "/1/status", "code": "isEnum", "message": "status must be one of the following values: active, terminated"},
    {"pointer": "/1/email", "code": "isEmail", "message": "email must be an email"}
  ]
}
```

- `tx` identifie la requête dans le journal du serveur (`/var/log/ngcp/rest-api.log`). Indiquez-le lorsque vous signalez un problème.
- `error` est le texte du statut HTTP, `message` un texte lisible.
- `errorCode` est le code de l'erreur, lisible par une machine : `VALIDATION_FAILED` (corps invalide), `INVALID_PARAMETER` (paramètre de chemin ou de requête invalide), `INVALID_JSON` (le corps n'est pas du JSON), `INVALID_JSON_PATCH` (JSON Patch mal formé), `JSON_PATCH_CONFLICT` (le JSON Patch ne s'applique pas à l'élément), un code spécifique tel que `RESELLER_ID_INVALID`, ou sinon le nom du statut, tel que `NOT_FOUND` ou `FORBIDDEN`.
- `errors` liste les échecs individuels, une entrée par contrôle échoué, dans l'ordre de la requête. Le champ est omis s'il n'y en a aucun. Par défaut, 100 entrées au maximum sont renvoyées ; `message` indique alors leur nombre total.

Le document OpenAPI (`swagger.json`, `swagger.yaml`) décrit ce corps par le schéma `ErrorResponse`, avec des entrées `ErrorEntry` ; les réponses `4XX` et `5XX` de chaque opération y font référence.

Basez votre logique sur `errorCode` et sur le `code` des entrées, jamais sur `message` : les textes peuvent changer. Les valeurs de `code` sont les noms des contrôles échoués (`isEnum`, `isNotEmpty`, `whitelistValidation` pour un champ qui ne doit pas être envoyé, `containsNumber`), l'erreur JSON Patch (`TEST_OPERATION_FAILED`) ou un code spécifique.

Une entrée désigne la valeur en échec avec `pointer`, un [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901) dans le corps de la requête, ou nomme le `parameter` en échec du chemin ou de la chaîne de requête :

| Requête | Pointer |
| --- | --- |
| POST, PUT d'un élément | `/email`, imbriqué `/rules/1/match_pattern` |
| POST en bulk (tableau) | `/<index>/email` |
| PUT, PATCH en bulk (indexé par id) | `/<id>/email` |
| PATCH, valeur invalide (422) | le champ dans l'élément modifié, par exemple `/email` |
| PATCH, opération mal formée ou en conflit (400, 409) | le membre de l'opération dans le document de patch : `/0/op`, `/0/path`, `/0/value` ; en bulk `/<id>/0/path` |
| Import CSV | `/<row>/email`, lignes comptées à partir de 0 après l'en-tête |

Les index commencent à 0 : l'élément d'un POST en bulk (`/0` est le premier élément), l'opération d'un JSON Patch (`/0/op`), l'id dans la liste d'ids d'un DELETE en bulk et la ligne de données CSV sans l'en-tête.

```json
{
  "tx": "0c6f3e4ab4f04a4c9d1b6f0e8d0d6a51",
  "statusCode": 400,
  "path": "/api/v2/customercontacts?colour=blue",
  "method": "GET",
  "error": "Bad Request",
  "errorCode": "INVALID_PARAMETER",
  "message": "Validation failed",
  "errors": [
    {"parameter": "colour", "code": "whitelistValidation", "message": "parameter colour should not exist"}
  ]
}
```

Un champ imbriqué est désigné par son chemin complet, ici la deuxième règle intégrée d'un nouveau rewrite rule set :

```json
{
  "tx": "9d4c2b7e1a3f4c6d8e0f1a2b3c4d5e6f",
  "statusCode": 422,
  "path": "/api/v2/rewrite-rules/sets",
  "method": "POST",
  "error": "Unprocessable Entity",
  "errorCode": "VALIDATION_FAILED",
  "message": "Validation failed",
  "errors": [
    {"pointer": "/rules/1/replace_pattern", "code": "containsSpaces", "message": "replace_pattern cannot contain spaces"},
    {"pointer": "/rules/1/direction", "code": "isEnum", "message": "direction must be one of the following values: in, out, lnp"}
  ]
}
```

Les vérifications par rapport aux données enregistrées, par exemple un `reseller_id` inconnu ou un nom déjà existant, renvoient les mêmes entrées avec le code spécifique comme `code`. Le pointeur désigne le champ, ou l'élément dans son ensemble (`/<index>`, `/<id>`, le pointeur vide pour un élément unique). Chaque élément en échec est listé avec son propre code ; `errorCode` et `message` sont ceux de la première entrée.

```json
{
  "tx": "3b9e6f1c2d7a4e5f8a0b1c2d3e4f5a6b",
  "statusCode": 422,
  "path": "/api/v2/domains",
  "method": "POST",
  "error": "Unprocessable Entity",
  "errorCode": "DOMAIN_ALREADY_EXISTS",
  "message": "Domain 'sip.example.org' already exists",
  "errors": [
    {"pointer": "/0/domain", "code": "DOMAIN_ALREADY_EXISTS", "message": "domain 'sip.example.org' already exists"},
    {"pointer": "/2/reseller_id", "code": "RESELLER_ID_INVALID", "message": "invalid reseller_id"}
  ]
}
```

Les ids d'un PUT, PATCH ou DELETE en masse qui n'existent pas ou ne vous sont pas visibles renvoient 422 `ENTRY_NOT_FOUND` avec une entrée par id : `/<id>` dans un corps PUT ou PATCH, `/<index>` dans une liste d'ids DELETE. Un élément désigné par son id dans le chemin renvoie 404.

400 signifie que la requête ne peut pas être interprétée (JSON ou JSON Patch mal formé, paramètre invalide), 409 qu'un JSON Patch bien formé ne s'applique pas à l'élément actuel (`test` échoué, chemin inexistant), 422 qu'un contenu bien formé n'est pas valide.

| Code | Cause typique |
| --- | --- |
| 400 | JSON ou JSON Patch mal formé, paramètre inconnu ou invalide. |
| 401 | Identifiants manquants ou incorrects. |
| 403 | Non autorisé pour votre rôle, utilisateur en lecture seule, mot de passe expiré, connexion bloquée, TOTP manquant ou invalide. |
| 404 | L'élément n'existe pas ou ne vous est pas visible. |
| 409 | Le JSON Patch ne s'applique pas à l'élément. |
| 415 | Pas de `Content-Type` et le corps n'est pas du JSON. |
| 422 | Échec de la validation, valeur en double, champ impossible à développer. |
| 423 | L'élément est encore utilisé, par exemple un contact lié à un contrat. |
| 500, 503 | Problème côté serveur. Signalez-le avec le `tx`. |

### Journalisation

Les modifications effectuées via l'API sont journalisées. `GET /<resource>/{id}/journal` liste les modifications d'un élément : qui les a faites, quand, l'opération et les données résultantes. `GET /journals` effectue une recherche dans le journal de toutes les ressources.

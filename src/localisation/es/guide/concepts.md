## Conceptos

La API v2 es la interfaz REST para el aprovisionamiento y la operación de la plataforma NGCP. En comparación con la API v1, añade aprovisionamiento masivo, validación estricta de cada solicitud, en la que los campos y parámetros de consulta desconocidos se rechazan en lugar de ignorarse, y funciones ampliadas. Se describe mediante un documento OpenAPI 3, a partir del cual se genera esta página.

### URL base

| Cuenta | URL base |
| --- | --- |
| Administrador, de cualquier rol (p. ej., revendedor, atención al cliente) | `https://ngcp.example.com:1443/api/v2` |
| Suscriptor, de cualquier rol (suscriptor, administrador de suscriptores) | `https://ngcp.example.com/api/v2` |

El propio documento OpenAPI está disponible en `<base URL>/swagger.json` y `<base URL>/swagger.yaml`, para generadores de código y herramientas de API.

### Solicitudes

Envíe `Accept: application/json` con cada solicitud. Sin esta cabecera, las respuestas usan HAL+JSON (`_links`, `_embedded`), que es el formato predeterminado. Los cuerpos de las solicitudes son JSON (`Content-Type: application/json`), excepto en PATCH, que recibe un documento [JSON Patch](#concepts-json-patch) (`application/json-patch+json`).

Algunas colecciones, como las agendas telefónicas, también pueden intercambiarse como archivos CSV. Solicite CSV con `Accept: text/csv`:

```shell
curl -u 'administrator:secret' -H 'Accept: text/csv' -o phonebook.csv \
  https://ngcp.example.com:1443/api/v2/customers/3/phonebook
```

Para importar un archivo CSV, súbalo como `multipart/form-data` en una parte llamada `file`. Sus columnas son los campos de los elementos:

```shell
curl -u 'administrator:secret' -H 'Accept: application/json' \
  -F 'file=@phonebook.csv;type=text/csv' \
  https://ngcp.example.com:1443/api/v2/customers/3/phonebook
```

### Respuestas

Una colección devuelve una página de elementos y el número total de elementos que coinciden:

```json
{
  "total_count": 2,
  "data": [
    {"id": 7, "email": "alice@example.com", "firstname": "Alice", "status": "active"},
    {"id": 9, "email": "bob@example.com", "firstname": "Bob", "status": "active"}
  ]
}
```

La cabecera `Prefer` controla lo que devuelve una solicitud de escritura. Sin ella, un POST de un elemento devuelve el elemento creado en `data`, y PUT, PATCH y DELETE devuelven 204 sin cuerpo. Creación de un contacto con cada valor de `Prefer`:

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

### Paginación, ordenación y filtrado

| Parámetro | Significado |
| --- | --- |
| `page`, `rows` | Número de página, a partir de 1, y tamaño de página (predeterminado 10, como máximo 10000). |
| `order_by`, `order_by_direction` | Campo de ordenación y `asc` (predeterminado) o `desc`. |
| cualquier campo de la colección | Filtro. Los valores deben coincidir exactamente, `*` es un comodín y una coma separa alternativas. |
| `search_or=true` | Combina varios filtros con OR en lugar de AND. |

Los filtros que admite una colección se indican más abajo en su operación GET. Los parámetros de consulta desconocidos se rechazan con 400.

```http
GET /api/v2/customercontacts?email=*@example.com,*@example.org&status=active&order_by=id&rows=50&page=2
```

Filtrar por `id` también devuelve una colección, lo que permite leer varios elementos en una sola solicitud:

```http
GET /api/v2/customercontacts?id=1,3,5
GET /api/v2/admins?login=alice,bob,carol*
```

### Recursos relacionados

Los campos de referencia como `reseller_id` o `contract_id` pueden resolverse en la misma solicitud con `expand`, una lista de campos separados por comas. El elemento referenciado se añade como `<field>_expand`, y un punto baja un nivel más. Es el mismo elemento que la colección referenciada le devuelve, y una colección se resuelve con una lectura por campo. Los campos expandibles se indican con el parámetro `expand` de cada operación, `all` los expande todos:

```http
GET /api/v2/resellers/1?expand=contract_id.contact_id
GET /api/v2/subscribers?expand=customer_id,domain_id
```

Un campo que no se puede expandir devuelve 422, un elemento referenciado que usted no puede leer 403. Con `soft_expand=true` obtiene en su lugar solo lo que se puede expandir: esos campos y elementos se omiten. Una ruta mal formada como `a..b` devuelve 400 en cualquier caso.

`expand` y `soft_expand` solo se admiten en peticiones GET con respuesta JSON, por ejemplo no en escrituras, en `/auth` ni con `Accept: text/csv`: allí devuelven 400, salvo con `soft_expand=true`.

Las colecciones también pueden filtrarse por los campos de los elementos referenciados: `<field>.<filtro de la colección referenciada>=<valor>`, a cualquier profundidad. Solo coinciden los elementos referenciados que usted puede leer, y el filtro se combina con los demás mediante AND, también con `search_or=true`:

```http
GET /api/v2/customers?contact_id.email=*@example.com
GET /api/v2/subscribers?customer_id.contact_id.email=*@example.com&status=active
```

Un filtro así devuelve 422 si la colección referenciada no conoce el filtro, si coincide con demasiados elementos referenciados (10000 por defecto) o si la colección no puede aplicarlo. `order_by` no admite estos campos.

### Campos diferidos

Los campos de lista de un elemento pueden contener muchas entradas, por ejemplo los `alias_numbers` de un suscriptor o los `billing_profiles` de un cliente. Por defecto se devuelven como un enlace con el número de entradas:

```json
{
  "id": 5,
  "alias_numbers": {"type": "link", "url": "/api/v2/subscribers/5/@alias_numbers", "total_count": 3}
}
```

El enlace apunta al campo como colección: la ruta del elemento, `/@` y el nombre del campo. Los campos que nunca se incluyen como datos, los blobs de las preferencias, son en su lugar una referencia de un tipo propio, `{"type": "blob", "url", "content_type", "size"}` (véase [Preferencias](#concepts-preferences)): `type` distingue una colección (`link`) de un contenido guardado (`blob`). El prefijo `/@` está reservado a estas colecciones, ninguna otra ruta lo usa. Se lee solo con GET y se pagina, ordena y filtra como cualquier otra colección, con los filtros indicados en su operación. Las entradas que son valores simples, como los ids de `pbx_group_ids`, se devuelven allí como `{"value": 12}` y se filtran y ordenan por `value`. Estas colecciones existen solo por elemento, no hay `/subscribers/@alias_numbers`.

```http
GET /api/v2/subscribers/5/@alias_numbers?order_by=sn&rows=100&page=2
GET /api/v2/subscribers/5/@pbx_group_ids?value=12
```

`inline` devuelve en su lugar los campos diferidos como datos, en elementos individuales y en colecciones. Los campos diferidos de una respuesta se indican con el parámetro `inline` de su operación.

| Valor | Devuelto como datos |
| --- | --- |
| nombres de campos, separados por comas | los campos nombrados |
| `all` | todos los campos diferidos |
| `auto` | por elemento, cada campo con 1000 entradas como máximo, en el orden de la página mientras la respuesta no supere 10000 entradas incluidas; los demás siguen siendo enlaces |

```http
GET /api/v2/subscribers/5?inline=alias_numbers
GET /api/v2/subscribers?customer_id=3&inline=auto
```

Un campo nombrado, o incluido por `all`, con más de 1000 entradas devuelve 422 con la URL de su colección: léalo allí, página a página. Lo mismo ocurre con campos nombrados que juntos tienen más de 10000 entradas en una respuesta (cuentan todos los elementos de una lista y los elementos expandidos): lea menos filas o use `auto`. Los límites son los ajustes de plataforma `performance.lazy_load.inline_max_items` (1000 por defecto) y `performance.lazy_load.inline_max_hard_limit` (10000 por defecto). Un nombre que no es un campo diferido de la respuesta devuelve 422, `all` y `auto` juntos 400.

Las escrituras con `Prefer: return=representation` devuelven sus elementos como GET, por lo que también admiten `inline`. Un enlace no es un valor: PUT reemplaza el elemento completo y rechaza con 422 un enlace devuelto. Lea el elemento con `inline=all` antes de modificarlo con PUT, o modifique campos sueltos con PATCH. No todos los campos incluidos tienen la forma de la solicitud: quite `effective_start_time` de las entradas de los `billing_profiles` de un cliente y envíe los `values` de las condiciones como cadenas simples en lugar de objetos `{"id", "value"}`.

`expand` de un campo diferido lo incluye, con los mismos límites. `expand=all` omite los campos diferidos que no están incluidos, que conservan su enlace. `all` y `auto` se aplican también a los elementos expandidos, por ejemplo `expand=customer_id&inline=auto` devuelve los `billing_profiles` del cliente como datos. En una colección `@<field>`, `inline` y `expand` se refieren a los campos de sus entradas; las colecciones de valores simples no admiten `expand` (400).

### Preferencias

Los suscriptores, clientes, dominios, revendedores y servidores de peering tienen preferencias, los ajustes que la plataforma aplica a sus llamadas, por ejemplo `nat_sipping`, `concurrent_max` o `allowed_clis`. Las preferencias de cada uno de ellos son un recurso sin id propio en `/<owner>/{id}/preferences`, por ejemplo `/subscribers/5/preferences`.

#### Valores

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

El id del propietario (`subscriber_id`, `customer_id`, `domain_id`, `reseller_id` o `server_id`) identifica al propietario. Las demás claves son los nombres de las preferencias, tal como los lista el catálogo (véase «Catálogo»). Un valor tiene una de tres formas, según el `multi_value` y el `data_type` de la preferencia:

| Forma | Preferencias | Ejemplo |
| --- | --- | --- |
| valor simple | `multi_value` false | `"nat_sipping": "yes"` |
| enlace a una lista (`"type": "link"`) | `multi_value` true | `"allowed_clis": {"type": "link", "url": ".../@allowed_clis", "total_count": 2}` |
| referencia a un blob (`"type": "blob"`) | `data_type` `blob` | `"emergency_location_object": {"type": "blob", "url": ".../@emergency_location_object", "content_type": "application/pidf+xml", "size": 412}` |

Los valores simples tienen el tipo del `data_type` de la preferencia: `boolean` es true o false, `int` un número, `string` y `enum` una cadena, `enum` uno de los `enum_values` del catálogo. Las preferencias que hacen referencia a otros recursos, como `ncos` o `rewrite_rule_set`, contienen el id del recurso.

Una preferencia no definida no aparece. Entonces se aplica el siguiente nivel: para un suscriptor el valor de su perfil de suscriptor, después el de su dominio (véase «Preferencias efectivas»), y si ningún nivel la define, el `default_value` del catálogo.

#### Listas

Las listas son campos diferidos (véase «Campos diferidos»): siempre están presentes, como un enlace con el número de entradas (`total_count` 0 si está vacía), o con `inline` como un array de cadenas. La url del enlace devuelve la lista como una colección de entradas `{"value": "..."}`, filtrada y ordenada por `value`:

```http
GET /api/v2/subscribers/5/preferences?inline=allowed_clis
GET /api/v2/subscribers/5/preferences?inline=all
GET /api/v2/subscribers/5/preferences/@allowed_clis?value=43*&order_by=value
```

#### Blobs

Los blobs contienen un documento de cualquier tipo de contenido, como el `emergency_location_object` de un suscriptor o el `emergency_provider_info` de un dominio. Un blob definido es una referencia con su tipo de contenido y su tamaño en bytes, un blob no definido no aparece. Los blobs nunca se incluyen como datos: `inline=all` los deja como referencias, y un blob indicado en `inline` devuelve 422.

```json
"emergency_location_object": {
  "type": "blob",
  "url": "/api/v2/subscribers/5/preferences/@emergency_location_object",
  "content_type": "application/pidf+xml",
  "size": 412
}
```

La `url` devuelve el blob. Con `Accept: application/json` es JSON, con el contenido codificado en base64 en `data`:

```shell
curl -u 'administrator:secret' -H 'Accept: application/json' \
  https://ngcp.example.com:1443/api/v2/subscribers/5/preferences/@emergency_location_object
```

```json
{"content_type": "application/pidf+xml", "size": 412, "data": "PD94bWwgdmVyc2lvbj0iMS4wIj8+..."}
```

Con `Accept` igual a su tipo de contenido o a `application/octet-stream`, devuelve los bytes guardados tal cual, con el tipo de contenido guardado:

```shell
curl -u 'administrator:secret' -H 'Accept: application/octet-stream' -o location.xml \
  https://ngcp.example.com:1443/api/v2/subscribers/5/preferences/@emergency_location_object
```

Un blob se escribe como `{"content_type", "data"}`, con el contenido codificado en base64 en `data` y un tipo de contenido de 1 a 128 caracteres, con PUT o con `add` o `replace` de PATCH. `remove` de PATCH lo borra, igual que PUT sin él y `null`:

```shell
curl -u 'administrator:secret' -X PATCH -H 'Accept: application/json' \
  -H 'Content-Type: application/json-patch+json' \
  -d '[{"op": "add", "path": "/emergency_location_object", "value": {"content_type": "application/pidf+xml", "data": "'"$(base64 -w0 location.xml)"'"}}]' \
  https://ngcp.example.com:1443/api/v2/subscribers/5/preferences
```

```json
[{"op": "remove", "path": "/emergency_location_object"}]
```

#### Todos los propietarios

`/<owner>/preferences`, por ejemplo `/domains/preferences`, lista las preferencias de todos los propietarios que puede leer, cada entrada con un enlace a las preferencias de su propietario. Filtra por el id del propietario, por sus padres como `reseller_id` y por los campos del propietario, por ejemplo `domain_id.domain=*.example.org`.

`attribute=<name>` devuelve los propietarios que tienen la preferencia definida ellos mismos. Los valores heredados no cuentan. `value` lo limita a los propietarios con uno de los valores indicados: los booleanos se indican como true o false, las referencias como id y `allowed_ips` como dirección o red. `value` sin `attribute` devuelve 400. No existe `/<owner>/preferences/{id}`, ni POST ni DELETE.

```http
GET /api/v2/domains/preferences?attribute=allowed_ips&value=10.0.0.*
GET /api/v2/subscribers/preferences?customer_id=3&attribute=ncos
```

#### Modificar preferencias

PUT reemplaza las preferencias: una preferencia omitida se elimina, y vuelve a aplicarse el siguiente nivel. Un enlace o una referencia a un blob, tal como los devuelve GET, deja la lista o el blob sin cambios, de modo que las preferencias se pueden reenviar tal como se leyeron. Las preferencias `read_only` solo se pueden omitir o enviar con su valor actual. `null` elimina un valor simple o un blob, una lista se vacía con `[]`. Las preferencias desconocidas, las de otro nivel y los valores de tipo incorrecto devuelven 422, con un error por problema. `PUT` y `PATCH` sobre `/<owner>/preferences` modifican las preferencias de varios propietarios a la vez, por id del propietario.

PATCH trabaja sobre las preferencias tal como las devuelve GET con todas las listas incluidas como datos: las listas son arrays de cadenas, los blobs `{"content_type", "size"}`. Las operaciones se describen en [JSON Patch](#concepts-json-patch), con estas diferencias:

- Una preferencia no definida no forma parte de las preferencias. `add` y `replace` la definen, `remove` no cambia nada, mientras que `test`, y `copy` o `move` desde ella devuelven 409.
- `remove` de una preferencia elimina todos sus valores: una lista se vacía, un blob se borra, y vuelve a aplicarse el siguiente nivel.
- `remove` con un `value`, un valor o un array de valores, elimina esas entradas de una lista dondequiera que estén, o un valor simple si es igual. Un valor que no está devuelve 409 (`PREFERENCE_VALUE_NOT_FOUND`) y no se elimina nada. `value` en `remove` de una ruta por debajo de la preferencia, como `/allowed_clis/0`, devuelve 400.
- El id del propietario solo se puede enviar con su propio valor, otro devuelve 422 (`PREFERENCE_OWNER_ID_MISMATCH`).
- Una lista no admite entradas duplicadas (422 `PREFERENCE_VALUE_DUPLICATE`).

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

#### Catálogo

El catálogo `/preferences-meta` describe cada preferencia: los niveles en los que se puede definir (`levels`), si contiene una lista (`multi_value`), su `data_type` (`boolean`, `int`, `string`, `enum` o `blob`), si es `read_only`, su `default_value` y, para las preferencias `enum`, los valores permitidos en `enum_values`, que las demás preferencias no tienen. `level=<level>`, por ejemplo `/preferences-meta?level=domain`, lista las preferencias de un nivel, y sus `enum_values` son entonces solo los valores permitidos en él.

Hay diez niveles: `subscriber`, `subscriber_profile`, `customer`, `customer_location`, `domain`, `reseller`, `peering_server`, `pbx_device_model`, `pbx_device_profile` y `pbx_field_device`. Solo `subscriber`, `customer`, `domain`, `reseller` y `peering_server` tienen por ahora rutas de preferencias en v2. Las preferencias de los demás niveles figuran en el catálogo, pero todavía no se pueden leer ni modificar.

`default_value` es el valor de una preferencia cuando ningún nivel del que hereda el propietario la define, tal como lo aplica el procesamiento de llamadas de la plataforma: `false` para los booleanos, el valor de la plataforma para las preferencias que lo tienen, como `sst_enable` o `sst_expires` (en parte de la configuración de la plataforma), y `null` para todas las demás, que entonces no tienen ningún valor, por ejemplo `concurrent_max` sin límite. No es un valor para enviar: definirlo lo convierte en el valor propio del propietario, que ya no sigue al siguiente nivel. `is_default` de una entrada de `enum_values` es otra cosa: el valor que la plataforma guarda para un propietario cuando se crea. Los dos pueden diferir: los propietarios nuevos reciben `sst_enable` `no`, mientras que su `default_value` es `yes`.

```http
GET /api/v2/preferences-meta?attribute=sst_enable&inline=enum_values
GET /api/v2/preferences-meta?level=domain&data_type=enum
```

Los roles de administrador ven además `expose_to_customer` y `expose_to_subscriber`, si la preferencia puede ser vista por los usuarios cliente y suscriptor. Los roles de suscriptor solo ven las preferencias expuestas para ellos, en el catálogo y en las preferencias de los propietarios.

#### Preferencias efectivas

`/subscribers/{id}/effective-preferences` devuelve los valores que se aplican a un suscriptor: por preferencia su propio valor, si no el de su perfil de suscriptor, si no el de su dominio. Las listas enlazan a las entradas del nivel que se aplica, los blobs son los propios del suscriptor. Las preferencias que ningún nivel define no aparecen, se aplica su `default_value`. Solo se puede leer.

### Creación y modificación de datos

Cada método actúa sobre un elemento o, en la ruta de la colección, sobre varios elementos en una sola solicitud:

| Método | Un elemento | Varios elementos | Éxito |
| --- | --- | --- | --- |
| POST | `/resource` con un objeto | `/resource` con un array de objetos | 201 |
| PUT | `/resource/{id}` con el objeto completo | `/resource` con objetos indexados por id | 204 |
| PATCH | `/resource/{id}` con operaciones JSON Patch | `/resource` con operaciones indexadas por id | 204 |
| DELETE | `/resource/{id}` | `/resource` con un array de ids | 204 |

PUT reemplaza el elemento, por lo que los campos omitidos se restablecen. PATCH modifica solo los campos que indica, con las operaciones descritas en [JSON Patch](#concepts-json-patch).

#### Elementos individuales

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

#### Operaciones masivas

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

Un POST masivo sin `Prefer` devuelve 204, así que solicite `return=id` o `return=representation` para obtener los nuevos ids.

### JSON Patch

El cuerpo de un PATCH es un documento JSON Patch ([RFC 6902](https://www.rfc-editor.org/rfc/rfc6902)), enviado con `Content-Type: application/json-patch+json`: un array de operaciones. Se aplican en orden al elemento tal como lo devuelve GET, con sus campos diferidos como datos, cada operación al resultado de la anterior. Después, los campos modificados se validan como en un PUT. El elemento solo se modifica si todas las operaciones tienen éxito y el resultado es válido. Si una de ellas falla, no se modifica nada. Una única operación también se puede enviar sin el array.

| Operación | Miembros | En un campo | En una entrada de un array |
| --- | --- | --- | --- |
| `add` | `path`, `value` | Establece el campo. Un campo definido recibe el valor nuevo | Inserta el valor en el índice, las entradas siguientes se desplazan hacia atrás. `-` lo añade al final |
| `remove` | `path` | Elimina el valor del campo | Elimina la entrada, las entradas siguientes se desplazan hacia delante |
| `replace` | `path`, `value` | Reemplaza el valor. Un campo no definido se define | Reemplaza la entrada. La entrada debe existir |
| `move` | `from`, `path` | Mueve el valor de `from` a `path`: `remove` en `from`, luego `add` en `path` | Lo mismo con entradas, también a otro array |
| `copy` | `from`, `path` | Copia el valor de `from` a `path` como `add` | Lo mismo con entradas, también a otro array |
| `test` | `path`, `value` | Comprueba que el valor sea igual a `value`, si no la solicitud devuelve 409 | Lo mismo para una entrada |

`add` y `replace` solo difieren en los arrays: `add` inserta una entrada, `replace` sobrescribe una. En un campo, ambos establecen el valor, esté el campo definido o no.

#### Rutas

`path` y `from` son JSON Pointers ([RFC 6901](https://www.rfc-editor.org/rfc/rfc6901)), los nombres de los campos y los índices de las entradas, cada uno tras una `/`:

| Ruta | Apunta a |
| --- | --- |
| `/firstname` | el campo `firstname` |
| `/primary_number/sn` | el miembro `sn` del objeto `primary_number` |
| `/allowed_clis` | el array `allowed_clis` completo |
| `/allowed_clis/0` | la primera entrada de `allowed_clis` |
| `/allowed_clis/-` | la posición después de la última entrada, solo con `add` |
| `/alias_numbers/0/sn` | el miembro `sn` de la primera entrada de `alias_numbers` |
| `/a~1b` | un campo llamado `a/b`: `~1` representa `/`, `~0` representa `~` |

Los índices de los arrays cuentan desde 0 y se escriben sin ceros a la izquierda. `add` admite de 0 hasta la longitud del array, y la longitud añade al final como `-`. Las demás operaciones admiten de 0 hasta la longitud menos uno. Un índice fuera de estos límites, `-` con una operación distinta de `add` y una ruta por debajo de un campo que no existe (`/company/name` cuando `company` no es un objeto) devuelven 409, igual que un `from` que no existe.

Los miembros que la RFC 6902 no define para una operación se rechazan con 400 (`JSON_PATCH_MEMBER_UNKNOWN`), en lugar de ignorarse como indica la RFC 6902. Un cliente que envía `value` con `remove`, o `mode` como lo aceptaba la API v1, espera un cambio distinto del que hace la operación, y recibe un error en lugar de ese cambio. El único miembro adicional es `value` en `remove` en las preferencias (véase «Preferencias»).

#### Campos

Los ejemplos modifican el contacto de cliente 7 con `PATCH /api/v2/customercontacts/7`. Solo se muestran las operaciones. Un campo no definido forma parte del elemento con el valor `null`, tal como lo devuelve GET: `test` con `null` comprueba que no está definido, y `copy` desde él copia `null`. Las preferencias son distintas: una preferencia no definida no forma parte de ellas (véase «Preferencias»).

`replace` y `add` establecen un campo, esté definido o no:

```json
[
  {"op": "replace", "path": "/firstname", "value": "Alice"},
  {"op": "add", "path": "/company", "value": "Example Ltd"}
]
```

Los valores tienen el tipo del campo: las cadenas entre comillas, los números sin ellas, los booleanos como `true` o `false` (no `1` o `0`). Un valor de otro tipo devuelve 422:

```json
[{"op": "replace", "path": "/newsletter", "value": false}]
```

`remove` elimina el valor de un campo, `null` con `replace` o `add` hace lo mismo. Eliminar un campo no definido no cambia nada. Un campo obligatorio no se puede eliminar ni establecer en `null`, ambos devuelven 422:

```json
[
  {"op": "remove", "path": "/company"},
  {"op": "replace", "path": "/faxnumber", "value": null}
]
```

`move` y `copy` toman el valor de otro campo. `move` lo elimina allí:

```json
[
  {"op": "move", "from": "/phonenumber", "path": "/mobilenumber"},
  {"op": "copy", "from": "/mobilenumber", "path": "/faxnumber"}
]
```

Los campos que el elemento no tiene y los campos de solo lectura, como `id` o `create_timestamp`, devuelven 422 con cualquier operación que los modifique:

```json
{"pointer": "/nickname", "code": "whitelistValidation", "message": "property nickname should not exist"}
```

#### Objetos

Un objeto se reemplaza entero, o miembro a miembro con una ruta más larga. Los ejemplos modifican el suscriptor 5 con `PATCH /api/v2/subscribers/5`:

```json
[{"op": "replace", "path": "/primary_number", "value": {"cc": 43, "ac": "1", "sn": "234567"}}]
```

```json
[
  {"op": "test", "path": "/primary_number/cc", "value": 43},
  {"op": "replace", "path": "/primary_number/sn", "value": "234568"}
]
```

Los miembros siguen las reglas de los campos: `add` y `replace` establecen un miembro, `remove` lo elimina si el objeto sigue siendo válido, un miembro desconocido devuelve 422 (puntero `/primary_number/foo`). El `primary_number` de un suscriptor es obligatorio, por lo que eliminarlo o eliminar uno de sus miembros obligatorios devuelve 422. Una ruta por debajo de un miembro que no existe, p. ej. `/primary_number/foo/bar`, devuelve 409.

#### Arrays

Los ejemplos modifican los `allowed_clis` del suscriptor 5 con `PATCH /api/v2/subscribers/5/preferences`, que al principio son `["4310*", "4320*", "4330*"]`. Cada ejemplo parte de estas entradas.

`-` añade una entrada al final, un índice la inserta en esa posición y las entradas siguientes se desplazan hacia atrás:

```json
[{"op": "add", "path": "/allowed_clis/-", "value": "4340*"}]
```

`["4310*", "4320*", "4330*", "4340*"]`

```json
[{"op": "add", "path": "/allowed_clis/0", "value": "4300*"}]
```

`["4300*", "4310*", "4320*", "4330*"]`

Varios valores se añaden al final con un `add` por valor. Se añaden en el orden de las operaciones, todos o ninguno:

```json
[
  {"op": "add", "path": "/allowed_clis/-", "value": "123"},
  {"op": "add", "path": "/allowed_clis/-", "value": "456"}
]
```

`["4310*", "4320*", "4330*", "123", "456"]`

`remove` con un índice elimina la entrada de esa posición, `replace` con un índice la sobrescribe. La entrada debe existir: `/allowed_clis/3` devuelve 409 aquí.

```json
[{"op": "remove", "path": "/allowed_clis/0"}]
```

`["4320*", "4330*"]`

```json
[{"op": "replace", "path": "/allowed_clis/1", "value": "4321*"}]
```

`["4310*", "4321*", "4330*"]`

No hay puntero para la última entrada: elimínela por su índice y compruebe antes su valor con `test`. Si la lista ha cambiado entretanto, la solicitud devuelve 409 y no elimina nada:

```json
[
  {"op": "test", "path": "/allowed_clis/2", "value": "4330*"},
  {"op": "remove", "path": "/allowed_clis/2"}
]
```

En las preferencias, `remove` con un `value` elimina entradas por su valor, dondequiera que estén, y devuelve 409 si una de ellas no está (`PREFERENCE_VALUE_NOT_FOUND`):

```json
[{"op": "remove", "path": "/allowed_clis", "value": ["4310*", "4330*"]}]
```

`["4320*"]`

Sin índice, `replace` y `add` establecen el array completo y `remove` lo elimina. Un array vacío lo vacía:

```json
[{"op": "replace", "path": "/allowed_clis", "value": ["4350*", "4360*"]}]
```

```json
[{"op": "replace", "path": "/allowed_clis", "value": []}]
```

```json
[{"op": "remove", "path": "/allowed_clis"}]
```

`[]` después de cada uno de los dos últimos. En las preferencias, `remove` significa además que vuelve a aplicarse el siguiente nivel (véase «Preferencias»).

`move` lleva una entrada a otra posición, también a otro array, `copy` la copia. Con rutas sin índice, mueven o copian el array completo:

```json
[
  {"op": "move", "from": "/allowed_clis/2", "path": "/allowed_clis/0"},
  {"op": "copy", "from": "/allowed_clis/0", "path": "/block_out_list/-"}
]
```

`allowed_clis` `["4330*", "4310*", "4320*"]`, a `block_out_list` se le añade `"4330*"` al final.

```json
[{"op": "copy", "from": "/allowed_clis", "path": "/block_in_list"}]
```

`test` compara una entrada, o el array completo tal como lo devuelve `inline`. Aquí solo se añade una entrada nueva si nadie ha cambiado la lista entretanto:

```json
[
  {"op": "test", "path": "/allowed_clis", "value": ["4310*", "4320*", "4330*"]},
  {"op": "add", "path": "/allowed_clis/-", "value": "4340*"}
]
```

Los arrays de objetos funcionan igual. La ruta de una entrada puede continuar hasta sus miembros:

```http
PATCH /api/v2/subscribers/5
Content-Type: application/json-patch+json

[
  {"op": "add", "path": "/alias_numbers/-", "value": {"cc": 43, "ac": "1", "sn": "234599"}},
  {"op": "replace", "path": "/alias_numbers/0/sn", "value": "234598"}
]
```

Algunos arrays de objetos solo se pueden enviar enteros, igual que en PUT, p. ej. los `billing_profiles` de un cliente. Aquí el mismo patch establece `billing_profile_definition` en `profiles`. Los perfiles indicados reemplazan a los futuros y se aplican desde su `start`. El perfil actual se mantiene:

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

#### Cambios condicionales

`test` hace que un cambio sea condicional. Si el apellido ya no es Smith, la solicitud devuelve 409 y no cambia nada:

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

`test` con `null` comprueba que un campo no está definido. Cada operación ve el resultado de las anteriores, por lo que un `test` después de un cambio comprueba el valor modificado.

#### `mode` de la API v1

La API v1 añadía un array completo a una lista en una sola operación con `mode`. En v2 eso devuelve 400 (`JSON_PATCH_MODE_UNSUPPORTED`):

```json
[{"op": "add", "path": "/allowed_clis", "value": ["123", "456"], "mode": "append"}]
```

La RFC 6902 no tiene ninguna operación que inserte varias entradas a la vez, y v2 no añade ninguna: las bibliotecas genéricas de JSON Patch de los clientes interpretarían esa operación de otra manera. Un `add` con `-` por valor hace lo mismo que `mode: append`:

```json
[
  {"op": "add", "path": "/allowed_clis/-", "value": "123"},
  {"op": "add", "path": "/allowed_clis/-", "value": "456"}
]
```

El resultado es el mismo en todos los casos: las operaciones se aplican en su orden, cada una al resultado de la anterior, de modo que `"123"` y `"456"` acaban al final de la lista en este orden, después de las entradas que ya estaban. Se aplican en una sola transacción: si una de ellas falla, p. ej. porque `"456"` ya está en la lista, no se añade ninguna. Otras operaciones de la misma solicitud pueden ir antes o después de ellas. Para establecer en cambio la lista completa de una vez, use `replace` sin índice.

#### Errores

| Estado | Cuándo | Puntero |
| --- | --- | --- |
| 400 | El cuerpo no es un array de operaciones, una operación es desconocida (`op`), le falta un miembro (`value`, `from`) o tiene uno que la RFC 6902 no define para ella, como `mode` (`INVALID_JSON_PATCH`) | al patch: `/0/op`, `/0/value`, `/0/mode` |
| 409 | Un `test` ha fallado, un `path` o `from` no existe, un índice está fuera de los límites (`JSON_PATCH_CONFLICT`), un valor a eliminar no está (`PREFERENCE_VALUE_NOT_FOUND`) | al patch: `/1/value`, `/0/path`, `/1/from`, `/0/value/1` |
| 422 | El elemento modificado no es válido: un valor del tipo incorrecto, un campo desconocido o de solo lectura, un campo obligatorio eliminado (`VALIDATION_FAILED`, o un código del recurso como `PREFERENCE_VALUE_INVALID`) | al campo del elemento: `/newsletter`, `/primary_number/cc`, `/allowed_clis/3` |

Los punteros de los errores 400 y 409 apuntan al documento de patch, `/1/value` es el `value` de la segunda operación. Los de los errores 422 apuntan al campo del elemento. En un PATCH masivo empiezan por el id: `/7/1/value`, `/7/newsletter`.

```json
{
  "statusCode": 409,
  "errorCode": "JSON_PATCH_CONFLICT",
  "errors": [{"pointer": "/0/value", "code": "TEST_OPERATION_FAILED", "message": "test operation failed"}]
}
```

### Límites de las solicitudes

Cada solicitud está limitada, para que una sola solicitud no pueda retener a las demás ni a la plataforma. Los límites son ajustes de plataforma de la API:

| Ajuste | Predeterminado | Limita | Por encima |
| --- | --- | --- | --- |
| `performance.read_rows_limit` | `10000` | `rows` de una solicitud GET con respuesta JSON | 400 `INVALID_PARAMETER` |
| `performance.write_items_limit` | `10000` | Elementos de una solicitud masiva: array POST, PUT o PATCH por id, ids de DELETE; filas de una importación CSV; eventos de una importación iCalendar | 413 `BULK_TOO_LARGE`, importación CSV 413 `CSV_TOO_MANY_ROWS` |
| `performance.write_body_limit` | `20mb` | Cuerpo JSON de la solicitud | 413 `BODY_TOO_LARGE` |
| `performance.write_file_limit` | `50mb` | Archivo subido: importación CSV, iCalendar, plantilla de factura | 413 `FILE_TOO_LARGE` |
| `fileshare.limits.upload_size` | `10485760` | Subida a fileshare, en bytes (10 MB), `0` = sin límite | 413 `FILE_TOO_LARGE` |
| `performance.read_file_limit` | `50mb` | Exportación CSV (`Accept: text/csv`) | 422 `EXPORT_TOO_LARGE` |
| `performance.lazy_load.inline_max_items` | `1000` | Entradas de un campo diferido incluido, también el umbral de `inline=auto` | 422 `INLINE_TOO_LARGE` |
| `performance.lazy_load.inline_max_hard_limit` | `10000` | Entradas incluidas de una respuesta, en todos sus elementos y elementos expandidos | 422 `INLINE_TOO_LARGE` |
| `expand.filter_max_ids` | `10000` | Elementos referenciados con los que puede coincidir un filtro sobre un campo referenciado | 422 `EXPAND_NOT_POSSIBLE` |

Las cantidades son números enteros desde 1. Los tamaños son un número con la unidad `b`, `kb`, `mb` o `gb` (múltiplos de 1024, en mayúsculas o minúsculas, se admiten decimales como `1.5mb`); `fileshare.limits.upload_size` es un número simple de bytes. Un ajuste no definido tiene su valor predeterminado. El mensaje de error indica el límite configurado, p. ej. `The file is larger than the 50mb allowed`.

- Una solicitud masiva o una importación CSV por encima del límite de elementos se rechaza antes de validar sus elementos y no se escribe nada de ella: divídala en varias solicitudes. Un archivo CSV se lee solo hasta la primera fila por encima del límite.
- `rows` es 10 si no se indica. No tenía límite superior antes: lea las colecciones grandes página a página.
- Una exportación CSV contiene todas las filas que coinciden con los filtros de búsqueda, leídas como un estado coherente; `rows` y `page` no se le aplican. Una exportación por encima del límite se rechaza antes de enviar nada: restrínjala con filtros de búsqueda.
- Campos diferidos y filtros sobre campos referenciados: vea «Campos diferidos» y «Recursos relacionados» más arriba.

### Fecha/hora y zonas horarias

Hay dos tipos de campos de fecha/hora. Los esquemas de abajo marcan cada campo con `x-timezone`:

| Tipo | Campos | Formato | Esquema |
| --- | --- | --- | --- |
| Fecha/hora | `create_timestamp`, `sent_date` y todos los demás instantes | RFC 3339 con desfase y milisegundos, `2026-12-01T00:00:00.000+01:00` (`…Z` para UTC) | `format: date-time`, `x-timezone: user` |
| Local (plataforma) | valores de facturación: `billing_profiles` del cliente `start`, `stop`, `effective_start_time`; factura `period_start`, `period_end` | hora de la plataforma tal como se almacena, sin desfase, `2026-12-01 00:00:00` | `format: local-date-time` o `local-time`, `x-timezone: platform` |

El parámetro de consulta `tz` selecciona la zona horaria de los valores de fecha/hora, en todas las rutas y métodos:

| `tz` | Valores de fecha/hora | Valores locales |
| --- | --- | --- |
| no definido | la zona horaria del usuario | hora de la plataforma, tal como se almacena |
| nombre IANA, p. ej. `Europe/Vienna`, `UTC` | esa zona horaria | hora de la plataforma, tal como se almacena |
| `owner` | cada elemento en la zona horaria de su propietario (clientes, facturas), los objetos expandidos en la de su propio propietario; la zona horaria del usuario en los demás recursos | hora de la plataforma, tal como se almacena |

Cualquier otro valor se rechaza con 400 (`errors[].parameter` es `tz`).

La zona horaria del usuario es la de la cuenta autenticada:

- suscriptor, administrador de suscriptores: contacto del suscriptor, si no contacto del cliente, si no contacto del revendedor, si no la de la plataforma
- administrador vinculado a un revendedor: contacto del revendedor, si no la de la plataforma
- otros administradores y solicitudes sin autenticación: la de la plataforma

La zona horaria del propietario de clientes y facturas es la del contacto del cliente, si no la del contacto del revendedor, si no la de la plataforma. El campo `timezone` de contactos y suscriptores admite nombres IANA o null; `GET /timezones` los lista.

```http
GET /api/v2/customers/7                 "create_timestamp": "2026-11-06T11:31:33.000+01:00"   (system admin)
GET /api/v2/customers/7                 "create_timestamp": "2026-11-06T05:31:33.000-05:00"   (reseller admin in New York)
GET /api/v2/customers/7?tz=owner        "create_timestamp": "2026-11-06T19:31:33.000+09:00"   (customer in Tokyo)
GET /api/v2/customers/7?tz=UTC          "create_timestamp": "2026-11-06T10:31:33.000Z"
```

Los valores locales significan hora de la plataforma para todos y nunca cambian con `tz`, de modo que la facturación funciona igual que en la tarificación y la emisión de facturas. Las fechas inválidas o cero almacenadas en la base de datos se devuelven como null.

Los cálculos de facturación usan la zona horaria de facturación del cliente: su propia zona horaria (como con `tz=owner`) si su paquete de perfiles tiene el modo de inicio del intervalo de saldo `1st_tz` o `create_tz`, si no la de la plataforma, como en la tarificación. Determina el mes de un `period` de factura y de su número de serie, las fechas y horas impresas en el PDF de la factura y el inicio del primer intervalo de saldo de un cliente nuevo. Los valores almacenados y devueltos siguen siendo hora de la plataforma.

La entrada sigue las mismas reglas. Un valor de fecha/hora sin desfase, en el cuerpo de una solicitud o en un filtro, se lee en la zona horaria que la respuesta usa para ese campo; un valor con desfase o anotación de zona se toma tal cual. Un valor local sin desfase se almacena tal como se da; con desfase se convierte a hora de la plataforma:

| Sin desfase | Con desfase o zona |
| --- | --- |
| `2026-12-01 00:00:00`, `2026-12-01 00:00:00.123`, `2026-12-01T00:00:00`, `2026-12-01T00:00` | `2026-12-01T00:00:00Z`, `2026-12-01T00:00:00+09:00`, `+0900`, `+09` |
| `2026-12-01` (00:00), `2026-12` (primer día, 00:00), `20261201T000000`, `20261201` | `2026-12-01T00:00:00[Asia/Tokyo]`, `2026-12-01T00:00:00+09:00[Asia/Tokyo]` |

Se aceptan hasta 9 dígitos fraccionarios. Los campos locales que solo contienen la hora admiten `18:00:00` o `18:00` sin desfase. Las fechas de semana, las fechas ordinales y `24:00:00` se rechazan. Un valor de fecha/hora sin desfase que no existe o existe dos veces en su zona horaria (cambios de horario de verano) se rechaza: envíelo con desfase, p. ej. `2026-10-25T02:30:00+01:00`. También se rechaza un valor local que no se puede guardar como hora de la plataforma: sin desfase, en la hora que los relojes de la plataforma saltan, o con desfase, en la hora repetida de otoño de la plataforma. En las cadenas de consulta, codifique el `+` de un desfase como `%2B`.

```http
PUT /api/v2/customers/7    "billing_profiles": [{"profile_id": 2, "start": "2026-12-01 05:00"}]            stored as 2026-12-01 05:00:00
PUT /api/v2/customers/7    "billing_profiles": [{"profile_id": 2, "start": "2026-12-01T05:00:00+09:00"}]   stored as 2026-11-30 21:00:00
GET /api/v2/invoices?period_start_ge=2026-12-01                                                          platform time, as listed
POST /api/v2/invoices      "period": "2026-12"   (customer in Tokyo, 1st_tz package)                     period_start 2026-11-30 16:00:00 (Vienna)
```

Los valores de consulta inválidos (`tz`, un valor de filtro que no se puede interpretar o es ambiguo, `*` en un filtro de fecha/hora) devuelven 400 con `errors[].parameter`; los valores de cuerpo inválidos devuelven 422 con `errors[].pointer`.

Mantenga el mismo `tz` para un GET y para el PUT o PATCH que lo sigue, también para las operaciones `test` de PATCH, que comparan el valor tal como se muestra. Las integraciones y exportaciones que necesitan valores estables usan `tz=UTC`. Las entradas del diario conservan `timestamp` como número de época Unix y almacenan `content` en UTC.

Diferencias con API v1:

- v1 devuelve `YYYY-MM-DD HH:MM:SS` en hora del servidor sin desfase; v2 devuelve RFC 3339 con desfase, por defecto en la zona horaria del usuario. Los valores locales conservan el formato de v1.
- v1 admite `tz` solo en unos pocos recursos, v2 en todos, también para escrituras y filtros. `use_owner_tz=1` equivale a `tz=owner` (`use_owner_tz` se rechaza como parámetro desconocido).
- v1 lee los valores de fecha/hora sin desfase en hora del servidor, v2 en la zona horaria del usuario. Los valores locales son hora de la plataforma en ambas.
- Un `tz` inválido devuelve 400 (v1: 422 o se ignora). Los valores de filtro con desfase se convierten correctamente, y los valores de fecha/hora que son ambiguos por el horario de verano se rechazan en lugar de resolverse en silencio.
- Los periodos de factura (`period`), los números de serie y las fechas del PDF siguen la zona horaria de facturación del cliente, y el primer intervalo de saldo de un cliente con un paquete `1st_tz`/`create_tz` empieza a medianoche en su zona horaria (v1: hora del servidor o UTC).

### Errores

Todos los errores tienen el mismo cuerpo JSON:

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

- `tx` identifica la solicitud en el registro del servidor (`/var/log/ngcp/rest-api.log`). Inclúyalo cuando informe de un problema.
- `error` es el texto del estado HTTP, `message` un texto legible.
- `errorCode` es el código del error legible por máquina: `VALIDATION_FAILED` (cuerpo no válido), `INVALID_PARAMETER` (parámetro de ruta o de consulta no válido), `INVALID_JSON` (el cuerpo no es JSON), `INVALID_JSON_PATCH` (JSON Patch mal formado), `JSON_PATCH_CONFLICT` (el JSON Patch no se puede aplicar al elemento), un código específico como `RESELLER_ID_INVALID` o, en otro caso, el nombre del estado, como `NOT_FOUND` o `FORBIDDEN`.
- `errors` enumera los fallos individuales, una entrada por comprobación fallida, en el orden de la solicitud. Se omite si no hay ninguno. De forma predeterminada se devuelven como máximo 100 entradas; `message` indica entonces cuántas hay.

El documento OpenAPI (`swagger.json`, `swagger.yaml`) describe este cuerpo con el esquema `ErrorResponse`, con entradas `ErrorEntry`; las respuestas `4XX` y `5XX` de cada operación hacen referencia a él.

Base la lógica de su cliente en `errorCode` y en el `code` de las entradas, nunca en `message`: los textos pueden cambiar. Los valores de `code` son los nombres de las comprobaciones fallidas (`isEnum`, `isNotEmpty`, `whitelistValidation` para un campo que no debe enviarse, `containsNumber`), el error de JSON Patch (`TEST_OPERATION_FAILED`) o un código específico.

Una entrada señala el valor erróneo con `pointer`, un [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901) dentro del cuerpo de la solicitud, o nombra el `parameter` erróneo de la ruta o de la cadena de consulta:

| Solicitud | Pointer |
| --- | --- |
| POST, PUT de un elemento | `/email`, anidado `/rules/1/match_pattern` |
| POST en bulk (array) | `/<index>/email` |
| PUT, PATCH en bulk (indexado por id) | `/<id>/email` |
| PATCH, valor no válido (422) | el campo del elemento modificado, por ejemplo `/email` |
| PATCH, operación mal formada o en conflicto (400, 409) | el miembro de la operación en el documento de patch: `/0/op`, `/0/path`, `/0/value`; en bulk `/<id>/0/path` |
| Importación CSV | `/<row>/email`, filas contadas desde 0 después de la cabecera |

Los índices cuentan desde 0: el elemento de un POST en bulk (`/0` es el primer elemento), la operación de un JSON Patch (`/0/op`), el id en la lista de ids de un DELETE en bulk y la fila de datos CSV sin la cabecera.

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

Un campo anidado se indica con su ruta completa, aquí la segunda regla incrustada de un nuevo rewrite rule set:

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

Las comprobaciones con los datos almacenados, por ejemplo un `reseller_id` desconocido o un nombre que ya existe, devuelven las mismas entradas con el código específico como `code`. El puntero indica el campo o el elemento completo (`/<index>`, `/<id>`, el puntero vacío para un elemento único). Cada elemento fallido aparece con su propio código; `errorCode` y `message` son los de la primera entrada.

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

Los ids de un PUT, PATCH o DELETE masivo que no existen o no son visibles para usted devuelven 422 `ENTRY_NOT_FOUND` con una entrada por id: `/<id>` en un cuerpo PUT o PATCH, `/<index>` en una lista de ids de DELETE. Un elemento indicado por su id en la ruta devuelve 404.

400 significa que la solicitud no se puede interpretar (JSON o JSON Patch mal formado, parámetro no válido), 409 que un JSON Patch bien formado no se puede aplicar al elemento actual (`test` fallido, ruta inexistente) y 422 que un contenido bien formado no es válido.

| Código | Causa habitual |
| --- | --- |
| 400 | JSON o JSON Patch mal formado, parámetro desconocido o no válido. |
| 401 | Credenciales ausentes o incorrectas. |
| 403 | No permitido para su rol, usuario de solo lectura, contraseña caducada, inicio de sesión bloqueado, TOTP ausente o no válido. |
| 404 | El elemento no existe o no es visible para usted. |
| 409 | El JSON Patch no se puede aplicar al elemento. |
| 415 | Sin `Content-Type` y el cuerpo no es JSON. |
| 422 | Validación fallida, valor duplicado, el campo no se puede expandir. |
| 423 | El elemento sigue en uso, por ejemplo un contacto vinculado a un contrato. |
| 500, 503 | Problema en el servidor. Infórmelo junto con el `tx`. |

### Registro de cambios

Los cambios realizados a través de la API quedan registrados. `GET /<resource>/{id}/journal` enumera los cambios de un elemento: quién los hizo, cuándo, la operación y los datos resultantes. `GET /journals` busca en el registro de cambios de todos los recursos.

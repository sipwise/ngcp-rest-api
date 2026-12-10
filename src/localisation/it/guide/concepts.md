## Concetti

API v2 è l'interfaccia REST per il provisioning e la gestione della piattaforma NGCP. Rispetto ad API v1 aggiunge il provisioning in blocco, la validazione rigorosa di ogni richiesta, in cui campi e parametri di query sconosciuti vengono rifiutati anziché ignorati, e funzionalità estese. È descritta da un documento OpenAPI 3, da cui viene generata questa pagina.

### URL di base

| Account | URL di base |
| --- | --- |
| Amministratore, con qualsiasi ruolo (ad es. reseller, customer care) | `https://ngcp.example.com:1443/api/v2` |
| Abbonato, con qualsiasi ruolo (subscriber, subscriber admin) | `https://ngcp.example.com/api/v2` |

Il documento OpenAPI stesso è disponibile in `<base URL>/swagger.json` e `<base URL>/swagger.yaml`, per generatori di codice e strumenti API.

### Richieste

Inviare `Accept: application/json` con ogni richiesta. In sua assenza, le risposte usano HAL+JSON (`_links`, `_embedded`), che è il formato predefinito. I corpi delle richieste sono in JSON (`Content-Type: application/json`), tranne che per PATCH, che accetta un documento [JSON Patch](#concepts-json-patch) (`application/json-patch+json`).

Alcune collezioni, come le rubriche, possono essere scambiate anche come file CSV. Per richiedere il formato CSV, usare `Accept: text/csv`:

```shell
curl -u 'administrator:secret' -H 'Accept: text/csv' -o phonebook.csv \
  https://ngcp.example.com:1443/api/v2/customers/3/phonebook
```

Per importare un file CSV, caricarlo come `multipart/form-data` in una parte denominata `file`. Le sue colonne corrispondono ai campi degli elementi:

```shell
curl -u 'administrator:secret' -H 'Accept: application/json' \
  -F 'file=@phonebook.csv;type=text/csv' \
  https://ngcp.example.com:1443/api/v2/customers/3/phonebook
```

### Risposte

Una collezione restituisce una pagina di elementi e il numero totale degli elementi corrispondenti:

```json
{
  "total_count": 2,
  "data": [
    {"id": 7, "email": "alice@example.com", "firstname": "Alice", "status": "active"},
    {"id": 9, "email": "bob@example.com", "firstname": "Bob", "status": "active"}
  ]
}
```

L'header `Prefer` determina cosa restituisce una richiesta di scrittura. In sua assenza, una POST di un singolo elemento restituisce l'elemento creato in `data`, mentre PUT, PATCH e DELETE restituiscono 204 senza corpo. Creazione di un contatto con ciascun valore di `Prefer`:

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

### Paginazione, ordinamento e filtri

| Parametro | Significato |
| --- | --- |
| `page`, `rows` | Numero di pagina, a partire da 1, e dimensione della pagina (predefinita 10, al massimo 10000). |
| `order_by`, `order_by_direction` | Campo di ordinamento e `asc` (predefinito) o `desc`. |
| qualsiasi campo della collezione | Filtro. I valori devono corrispondere esattamente, `*` è un carattere jolly e la virgola separa le alternative. |
| `search_or=true` | Combina più filtri con OR anziché AND. |

I filtri supportati da una collezione sono elencati più sotto, nella relativa operazione GET. I parametri di query sconosciuti vengono rifiutati con 400.

```http
GET /api/v2/customercontacts?email=*@example.com,*@example.org&status=active&order_by=id&rows=50&page=2
```

Anche il filtro per `id` restituisce una collezione, il che consente di leggere più elementi con un'unica richiesta:

```http
GET /api/v2/customercontacts?id=1,3,5
GET /api/v2/admins?login=alice,bob,carol*
```

### Risorse correlate

I campi di riferimento come `reseller_id` o `contract_id` possono essere risolti nella stessa richiesta con `expand`, un elenco di campi separati da virgole. L'elemento referenziato viene aggiunto come `<field>_expand`, e un punto scende di un livello. È lo stesso elemento che la collezione referenziata vi restituisce, e una collezione viene risolta con una lettura per campo. I campi espandibili sono elencati con il parametro `expand` di ogni operazione, `all` li espande tutti:

```http
GET /api/v2/resellers/1?expand=contract_id.contact_id
GET /api/v2/subscribers?expand=customer_id,domain_id
```

Un campo che non può essere espanso restituisce 422, un elemento referenziato che non potete leggere 403. Con `soft_expand=true` ottenete invece solo ciò che può essere espanso: tali campi ed elementi vengono omessi. Un percorso malformato come `a..b` restituisce 400 in ogni caso.

`expand` e `soft_expand` sono accettati solo nelle richieste GET con risposta JSON, ad esempio non nelle scritture, sotto `/auth` né con `Accept: text/csv`: lì restituiscono 400, salvo con `soft_expand=true`.

Le collezioni possono anche essere filtrate per i campi degli elementi referenziati: `<field>.<filtro della collezione referenziata>=<valore>`, a qualsiasi profondità. Corrispondono solo gli elementi referenziati che potete leggere, e il filtro viene combinato con gli altri in AND, anche con `search_or=true`:

```http
GET /api/v2/customers?contact_id.email=*@example.com
GET /api/v2/subscribers?customer_id.contact_id.email=*@example.com&status=active
```

Un tale filtro restituisce 422 se la collezione referenziata non conosce il filtro, se corrisponde a troppi elementi referenziati (10000 per impostazione predefinita) o se la collezione non può applicarlo. `order_by` non accetta tali campi.

### Campi differiti

I campi lista di un elemento possono contenere molte voci, ad esempio gli `alias_numbers` di un abbonato o i `billing_profiles` di un cliente. Per impostazione predefinita vengono restituiti come link con il numero di voci:

```json
{
  "id": 5,
  "alias_numbers": {"type": "link", "url": "/api/v2/subscribers/5/@alias_numbers", "total_count": 3}
}
```

Il link punta al campo come collezione: il percorso dell'elemento, `/@` e il nome del campo. I campi che non vengono mai restituiti come dati, i blob delle preferenze, sono invece un riferimento di un tipo proprio, `{"type": "blob", "url", "content_type", "size"}` (vedete [Preferenze](#concepts-preferences)): `type` distingue una collezione (`link`) da un contenuto memorizzato (`blob`). Il prefisso `/@` è riservato a queste collezioni, nessun altro percorso lo usa. Si legge solo con GET e supporta paginazione, ordinamento e filtri come ogni altra collezione, con i filtri indicati nella sua operazione. Le voci che sono valori semplici, come gli id in `pbx_group_ids`, vi vengono restituite come `{"value": 12}` e si filtrano e ordinano per `value`. Queste collezioni esistono solo per singolo elemento, non esiste `/subscribers/@alias_numbers`.

```http
GET /api/v2/subscribers/5/@alias_numbers?order_by=sn&rows=100&page=2
GET /api/v2/subscribers/5/@pbx_group_ids?value=12
```

`inline` restituisce invece i campi differiti come dati, sia per i singoli elementi sia per le collezioni. I campi differiti di una risposta sono indicati nel parametro `inline` della sua operazione.

| Valore | Restituito come dati |
| --- | --- |
| nomi di campi, separati da virgole | i campi indicati |
| `all` | tutti i campi differiti |
| `auto` | per elemento, ogni campo con al massimo 1000 voci, nell'ordine della pagina finché la risposta resta entro 10000 voci incluse; gli altri restano link |

```http
GET /api/v2/subscribers/5?inline=alias_numbers
GET /api/v2/subscribers?customer_id=3&inline=auto
```

Un campo indicato, o incluso da `all`, con più di 1000 voci restituisce 422 con l'URL della sua collezione: leggetelo lì, pagina per pagina. Lo stesso vale per campi indicati che insieme hanno più di 10000 voci in una risposta (contano tutti gli elementi di una lista e gli elementi espansi): leggete meno righe o usate `auto`. I limiti sono le impostazioni di piattaforma `performance.lazy_load.inline_max_items` (predefinito 1000) e `performance.lazy_load.inline_max_hard_limit` (predefinito 10000). Un nome che non è un campo differito della risposta restituisce 422, `all` e `auto` insieme 400.

Le scritture con `Prefer: return=representation` restituiscono i loro elementi come GET, quindi accettano anche `inline`. Un link non è un valore: PUT sostituisce l'intero elemento e rifiuta con 422 un link rimandato. Leggete l'elemento con `inline=all` prima di modificarlo con PUT, oppure modificate singoli campi con PATCH. Non tutti i campi inclusi hanno la forma della richiesta: togliete `effective_start_time` dalle voci dei `billing_profiles` di un cliente e inviate i `values` delle condizioni come semplici stringhe invece che come oggetti `{"id", "value"}`.

`expand` di un campo differito lo include, con gli stessi limiti. `expand=all` salta i campi differiti non inclusi, che mantengono il loro link. `all` e `auto` valgono anche per gli elementi espansi, ad esempio `expand=customer_id&inline=auto` restituisce i `billing_profiles` del cliente come dati. In una collezione `@<field>`, `inline` ed `expand` si riferiscono ai campi delle sue voci; le collezioni di valori semplici non accettano `expand` (400).

### Preferenze

Abbonati, clienti, domini, rivenditori e server di peering hanno preferenze, le impostazioni che la piattaforma applica alle loro chiamate, ad esempio `nat_sipping`, `concurrent_max` o `allowed_clis`. Le preferenze di ciascuno di essi sono una risorsa senza id proprio in `/<owner>/{id}/preferences`, ad esempio `/subscribers/5/preferences`.

#### Valori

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

L'id del proprietario (`subscriber_id`, `customer_id`, `domain_id`, `reseller_id` o `server_id`) identifica il proprietario. Le altre chiavi sono i nomi delle preferenze, come li elenca il catalogo (vedete «Catalogo»). Un valore ha una di tre forme, in base a `multi_value` e `data_type` della preferenza:

| Forma | Preferenze | Esempio |
| --- | --- | --- |
| valore singolo | `multi_value` false | `"nat_sipping": "yes"` |
| link a una lista (`"type": "link"`) | `multi_value` true | `"allowed_clis": {"type": "link", "url": ".../@allowed_clis", "total_count": 2}` |
| riferimento a un blob (`"type": "blob"`) | `data_type` `blob` | `"emergency_location_object": {"type": "blob", "url": ".../@emergency_location_object", "content_type": "application/pidf+xml", "size": 412}` |

I valori singoli hanno il tipo del `data_type` della preferenza: `boolean` è true o false, `int` un numero, `string` ed `enum` una stringa, `enum` uno degli `enum_values` del catalogo. Le preferenze che fanno riferimento ad altre risorse, come `ncos` o `rewrite_rule_set`, contengono l'id della risorsa.

Una preferenza non impostata non compare. Si applica allora il livello successivo: per un abbonato il valore del suo profilo abbonato, poi quello del suo dominio (vedete «Preferenze effettive»), e se nessun livello la imposta, il `default_value` del catalogo.

#### Liste

Le liste sono campi differiti (vedete «Campi differiti»): sempre presenti, come link con il numero di voci (`total_count` 0 se vuota), oppure con `inline` come array di stringhe. L'url del link restituisce la lista come collezione di voci `{"value": "..."}`, filtrata e ordinata per `value`:

```http
GET /api/v2/subscribers/5/preferences?inline=allowed_clis
GET /api/v2/subscribers/5/preferences?inline=all
GET /api/v2/subscribers/5/preferences/@allowed_clis?value=43*&order_by=value
```

#### Blob

I blob contengono un documento di qualsiasi tipo di contenuto, come l'`emergency_location_object` di un abbonato o l'`emergency_provider_info` di un dominio. Un blob impostato è un riferimento con il suo tipo di contenuto e la sua dimensione in byte, un blob non impostato non compare. I blob non vengono mai restituiti come dati: `inline=all` li lascia come riferimenti, e un blob indicato in `inline` restituisce 422.

```json
"emergency_location_object": {
  "type": "blob",
  "url": "/api/v2/subscribers/5/preferences/@emergency_location_object",
  "content_type": "application/pidf+xml",
  "size": 412
}
```

L'`url` restituisce il blob. Con `Accept: application/json` è JSON, con il contenuto codificato in base64 in `data`:

```shell
curl -u 'administrator:secret' -H 'Accept: application/json' \
  https://ngcp.example.com:1443/api/v2/subscribers/5/preferences/@emergency_location_object
```

```json
{"content_type": "application/pidf+xml", "size": 412, "data": "PD94bWwgdmVyc2lvbj0iMS4wIj8+..."}
```

Con `Accept` uguale al suo tipo di contenuto o ad `application/octet-stream`, restituisce i byte memorizzati così come sono, con il tipo di contenuto memorizzato:

```shell
curl -u 'administrator:secret' -H 'Accept: application/octet-stream' -o location.xml \
  https://ngcp.example.com:1443/api/v2/subscribers/5/preferences/@emergency_location_object
```

Un blob si scrive come `{"content_type", "data"}`, con il contenuto codificato in base64 in `data` e un tipo di contenuto da 1 a 128 caratteri, con PUT oppure con `add` o `replace` di PATCH. `remove` di PATCH lo cancella, come anche PUT senza di esso e `null`:

```shell
curl -u 'administrator:secret' -X PATCH -H 'Accept: application/json' \
  -H 'Content-Type: application/json-patch+json' \
  -d '[{"op": "add", "path": "/emergency_location_object", "value": {"content_type": "application/pidf+xml", "data": "'"$(base64 -w0 location.xml)"'"}}]' \
  https://ngcp.example.com:1443/api/v2/subscribers/5/preferences
```

```json
[{"op": "remove", "path": "/emergency_location_object"}]
```

#### Tutti i proprietari

`/<owner>/preferences`, ad esempio `/domains/preferences`, elenca le preferenze di tutti i proprietari che potete leggere, ogni voce con un link alle preferenze del suo proprietario. Filtra per id del proprietario, per i suoi genitori come `reseller_id` e per i campi del proprietario, ad esempio `domain_id.domain=*.example.org`.

`attribute=<name>` restituisce i proprietari che hanno la preferenza impostata direttamente. I valori ereditati non contano. `value` lo restringe ai proprietari con uno dei valori indicati: i booleani si indicano come true o false, i riferimenti con l'id e `allowed_ips` con l'indirizzo o la rete. `value` senza `attribute` restituisce 400. Non esistono `/<owner>/preferences/{id}`, POST e DELETE.

```http
GET /api/v2/domains/preferences?attribute=allowed_ips&value=10.0.0.*
GET /api/v2/subscribers/preferences?customer_id=3&attribute=ncos
```

#### Modificare le preferenze

PUT sostituisce le preferenze: una preferenza omessa viene rimossa, e si applica di nuovo il livello successivo. Un link o un riferimento a un blob, come GET li restituisce, lascia invariati la lista o il blob, così le preferenze possono essere rinviate così come sono state lette. Le preferenze `read_only` possono solo essere omesse o inviate con il loro valore attuale. `null` rimuove un valore singolo o un blob, una lista si svuota con `[]`. Preferenze sconosciute, preferenze di un altro livello e valori del tipo sbagliato restituiscono 422, con un errore per ogni problema. `PUT` e `PATCH` su `/<owner>/preferences` modificano le preferenze di più proprietari in una volta, per id del proprietario.

PATCH lavora sulle preferenze così come GET le restituisce con tutte le liste incluse: le liste sono array di stringhe, i blob `{"content_type", "size"}`. Le operazioni sono descritte in [JSON Patch](#concepts-json-patch), con queste differenze:

- Una preferenza non impostata non fa parte delle preferenze. `add` e `replace` la impostano, `remove` non cambia nulla, mentre `test`, e `copy` o `move` da essa restituiscono 409.
- `remove` di una preferenza rimuove tutti i suoi valori: una lista viene svuotata, un blob cancellato, e si applica di nuovo il livello successivo.
- `remove` con un `value`, un valore o un array di valori, rimuove queste voci da una lista ovunque si trovino, oppure un valore singolo se è uguale. Un valore non presente restituisce 409 (`PREFERENCE_VALUE_NOT_FOUND`) e non viene rimosso nulla. `value` su `remove` di un percorso sotto la preferenza, come `/allowed_clis/0`, restituisce 400.
- L'id del proprietario si può inviare solo con il suo valore, un altro restituisce 422 (`PREFERENCE_OWNER_ID_MISMATCH`).
- Una lista non accetta voci duplicate (422 `PREFERENCE_VALUE_DUPLICATE`).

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

#### Catalogo

Il catalogo `/preferences-meta` descrive ogni preferenza: i livelli su cui può essere impostata (`levels`), se contiene una lista (`multi_value`), il suo `data_type` (`boolean`, `int`, `string`, `enum` o `blob`), se è `read_only`, il suo `default_value` e, per le preferenze `enum`, i valori ammessi in `enum_values`, che le altre preferenze non hanno. `level=<level>`, ad esempio `/preferences-meta?level=domain`, elenca le preferenze di un livello, e i loro `enum_values` sono allora solo i valori ammessi su di esso.

I livelli sono dieci: `subscriber`, `subscriber_profile`, `customer`, `customer_location`, `domain`, `reseller`, `peering_server`, `pbx_device_model`, `pbx_device_profile` e `pbx_field_device`. Solo `subscriber`, `customer`, `domain`, `reseller` e `peering_server` hanno per ora route delle preferenze in v2. Le preferenze degli altri livelli sono elencate nel catalogo, ma non si possono ancora leggere né modificare.

`default_value` è il valore di una preferenza quando nessun livello da cui il proprietario eredita la imposta, così come lo applica l'elaborazione delle chiamate della piattaforma: `false` per i booleani, il valore della piattaforma per le preferenze che ne hanno uno, come `sst_enable` o `sst_expires` (in parte dalla configurazione della piattaforma), e `null` per tutte le altre, che allora non hanno alcun valore, ad esempio `concurrent_max` senza limite. Non è un valore da inviare: impostarlo lo rende il valore proprio del proprietario, che non segue più il livello successivo. `is_default` di una voce di `enum_values` è un'altra cosa: il valore che la piattaforma memorizza per un proprietario quando viene creato. I due possono differire: i nuovi proprietari ricevono `sst_enable` `no`, mentre il suo `default_value` è `yes`.

```http
GET /api/v2/preferences-meta?attribute=sst_enable&inline=enum_values
GET /api/v2/preferences-meta?level=domain&data_type=enum
```

I ruoli amministratore vedono inoltre `expose_to_customer` e `expose_to_subscriber`, cioè se la preferenza può essere vista dagli utenti cliente e abbonato. I ruoli abbonato vedono solo le preferenze esposte per loro, nel catalogo e nelle preferenze dei proprietari.

#### Preferenze effettive

`/subscribers/{id}/effective-preferences` restituisce i valori che valgono per un abbonato: per ogni preferenza il suo valore, altrimenti quello del suo profilo abbonato, altrimenti quello del suo dominio. Le liste rimandano alle voci del livello che si applica, i blob sono quelli dell'abbonato stesso. Le preferenze che nessun livello imposta non compaiono, si applica il loro `default_value`. È di sola lettura.

### Creazione e modifica dei dati

Ogni metodo opera su un singolo elemento oppure, sul percorso della collezione, su più elementi con un'unica richiesta:

| Metodo | Un elemento | Più elementi | Esito positivo |
| --- | --- | --- | --- |
| POST | `/resource` con un oggetto | `/resource` con un array di oggetti | 201 |
| PUT | `/resource/{id}` con l'oggetto completo | `/resource` con oggetti indicizzati per id | 204 |
| PATCH | `/resource/{id}` con operazioni JSON Patch | `/resource` con operazioni indicizzate per id | 204 |
| DELETE | `/resource/{id}` | `/resource` con un array di id | 204 |

PUT sostituisce l'elemento, quindi i campi omessi vengono reimpostati. PATCH modifica solo i campi indicati, con le operazioni descritte in [JSON Patch](#concepts-json-patch).

#### Singoli elementi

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

#### Operazioni in blocco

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

Una POST in blocco senza `Prefer` restituisce 204, quindi richiedere `return=id` o `return=representation` per ottenere i nuovi id.

### JSON Patch

Il corpo di una PATCH è un documento JSON Patch ([RFC 6902](https://www.rfc-editor.org/rfc/rfc6902)), inviato con `Content-Type: application/json-patch+json`: un array di operazioni. Vengono applicate in ordine all'elemento così come GET lo restituisce, con i suoi campi differiti come dati, ogni operazione al risultato della precedente. Poi i campi modificati vengono validati come per una PUT. L'elemento viene modificato solo se ogni operazione riesce e il risultato è valido. Se una di esse fallisce, non viene modificato nulla. Una singola operazione si può inviare anche senza l'array.

| Operazione | Membri | Su un campo | Su una voce di un array |
| --- | --- | --- | --- |
| `add` | `path`, `value` | Imposta il campo. Un campo impostato riceve il nuovo valore | Inserisce il valore all'indice, le voci successive scalano indietro. `-` lo aggiunge in fondo |
| `remove` | `path` | Rimuove il valore del campo | Rimuove la voce, le voci successive scalano in avanti |
| `replace` | `path`, `value` | Sostituisce il valore. Un campo non impostato viene impostato | Sostituisce la voce. La voce deve esistere |
| `move` | `from`, `path` | Sposta il valore da `from` a `path`: `remove` in `from`, poi `add` in `path` | Lo stesso con le voci, anche in un altro array |
| `copy` | `from`, `path` | Copia il valore da `from` a `path` come `add` | Lo stesso con le voci, anche in un altro array |
| `test` | `path`, `value` | Verifica che il valore sia uguale a `value`, altrimenti la richiesta restituisce 409 | Lo stesso per una voce |

`add` e `replace` differiscono solo sugli array: `add` inserisce una voce, `replace` ne sovrascrive una. Su un campo, entrambi impostano il valore, che il campo sia impostato o no.

#### Percorsi

`path` e `from` sono JSON Pointer ([RFC 6901](https://www.rfc-editor.org/rfc/rfc6901)), i nomi dei campi e gli indici delle voci, ciascuno dopo una `/`:

| Percorso | Punta a |
| --- | --- |
| `/firstname` | il campo `firstname` |
| `/primary_number/sn` | il membro `sn` dell'oggetto `primary_number` |
| `/allowed_clis` | l'intero array `allowed_clis` |
| `/allowed_clis/0` | la prima voce di `allowed_clis` |
| `/allowed_clis/-` | la posizione dopo l'ultima voce, solo con `add` |
| `/alias_numbers/0/sn` | il membro `sn` della prima voce di `alias_numbers` |
| `/a~1b` | un campo di nome `a/b`: `~1` sta per `/`, `~0` per `~` |

Gli indici degli array partono da 0 e si scrivono senza zeri iniziali. `add` accetta da 0 fino alla lunghezza dell'array, e la lunghezza aggiunge in coda come `-`. Le altre operazioni accettano da 0 fino alla lunghezza meno uno. Un indice fuori da questi limiti, `-` con un'operazione diversa da `add` e un percorso sotto un campo che non esiste (`/company/name` quando `company` non è un oggetto) restituiscono 409, come anche un `from` che non esiste.

I membri che la RFC 6902 non definisce per un'operazione vengono rifiutati con 400 (`JSON_PATCH_MEMBER_UNKNOWN`), non ignorati come prevede la RFC 6902. Un client che invia `value` con `remove`, oppure `mode` come lo accettava l'API v1, si aspetta una modifica diversa da quella che l'operazione esegue, e riceve un errore al posto di quella modifica. L'unico membro aggiuntivo è `value` su `remove` nelle preferenze (vedete «Preferenze»).

#### Campi

Gli esempi modificano il contatto del cliente 7 con `PATCH /api/v2/customercontacts/7`. Sono mostrate solo le operazioni. Un campo non impostato fa parte dell'elemento con il valore `null`, così come GET lo restituisce: `test` con `null` verifica che non sia impostato, e `copy` da esso copia `null`. Le preferenze sono diverse: una preferenza non impostata non ne fa parte (vedete «Preferenze»).

`replace` e `add` impostano un campo, che sia impostato o no:

```json
[
  {"op": "replace", "path": "/firstname", "value": "Alice"},
  {"op": "add", "path": "/company", "value": "Example Ltd"}
]
```

I valori hanno il tipo del campo: le stringhe tra virgolette, i numeri senza, i booleani come `true` o `false` (non `1` o `0`). Un valore di un altro tipo restituisce 422:

```json
[{"op": "replace", "path": "/newsletter", "value": false}]
```

`remove` rimuove il valore di un campo, `null` con `replace` o `add` fa lo stesso. Rimuovere un campo non impostato non cambia nulla. Un campo obbligatorio non può essere né rimosso né impostato a `null`, entrambi restituiscono 422:

```json
[
  {"op": "remove", "path": "/company"},
  {"op": "replace", "path": "/faxnumber", "value": null}
]
```

`move` e `copy` prendono il valore di un altro campo. `move` lo rimuove da lì:

```json
[
  {"op": "move", "from": "/phonenumber", "path": "/mobilenumber"},
  {"op": "copy", "from": "/mobilenumber", "path": "/faxnumber"}
]
```

I campi che l'elemento non ha e i campi di sola lettura, come `id` o `create_timestamp`, restituiscono 422 con qualsiasi operazione che li modifica:

```json
{"pointer": "/nickname", "code": "whitelistValidation", "message": "property nickname should not exist"}
```

#### Oggetti

Un oggetto viene sostituito per intero, oppure membro per membro con un percorso più lungo. Gli esempi modificano l'abbonato 5 con `PATCH /api/v2/subscribers/5`:

```json
[{"op": "replace", "path": "/primary_number", "value": {"cc": 43, "ac": "1", "sn": "234567"}}]
```

```json
[
  {"op": "test", "path": "/primary_number/cc", "value": 43},
  {"op": "replace", "path": "/primary_number/sn", "value": "234568"}
]
```

I membri seguono le regole dei campi: `add` e `replace` impostano un membro, `remove` lo rimuove se l'oggetto resta valido, un membro sconosciuto restituisce 422 (puntatore `/primary_number/foo`). Il `primary_number` di un abbonato è obbligatorio, quindi rimuoverlo o rimuovere uno dei suoi membri obbligatori restituisce 422. Un percorso sotto un membro che non esiste, ad es. `/primary_number/foo/bar`, restituisce 409.

#### Array

Gli esempi modificano gli `allowed_clis` dell'abbonato 5 con `PATCH /api/v2/subscribers/5/preferences`, che all'inizio sono `["4310*", "4320*", "4330*"]`. Ogni esempio parte da queste voci.

`-` aggiunge una voce in coda, un indice la inserisce in quella posizione e le voci successive scalano indietro:

```json
[{"op": "add", "path": "/allowed_clis/-", "value": "4340*"}]
```

`["4310*", "4320*", "4330*", "4340*"]`

```json
[{"op": "add", "path": "/allowed_clis/0", "value": "4300*"}]
```

`["4300*", "4310*", "4320*", "4330*"]`

Più valori si aggiungono in coda con un `add` per valore. Vengono aggiunti nell'ordine delle operazioni, tutti o nessuno:

```json
[
  {"op": "add", "path": "/allowed_clis/-", "value": "123"},
  {"op": "add", "path": "/allowed_clis/-", "value": "456"}
]
```

`["4310*", "4320*", "4330*", "123", "456"]`

`remove` con un indice rimuove la voce in quella posizione, `replace` con un indice la sovrascrive. La voce deve esistere: `/allowed_clis/3` qui restituisce 409.

```json
[{"op": "remove", "path": "/allowed_clis/0"}]
```

`["4320*", "4330*"]`

```json
[{"op": "replace", "path": "/allowed_clis/1", "value": "4321*"}]
```

`["4310*", "4321*", "4330*"]`

Per l'ultima voce non esiste un puntatore: rimuovetela con il suo indice e verificate prima il suo valore con `test`. Se nel frattempo la lista è cambiata, la richiesta restituisce 409 e non rimuove nulla:

```json
[
  {"op": "test", "path": "/allowed_clis/2", "value": "4330*"},
  {"op": "remove", "path": "/allowed_clis/2"}
]
```

Nelle preferenze, `remove` con un `value` rimuove voci in base al loro valore, ovunque si trovino, e restituisce 409 se una di esse non è presente (`PREFERENCE_VALUE_NOT_FOUND`):

```json
[{"op": "remove", "path": "/allowed_clis", "value": ["4310*", "4330*"]}]
```

`["4320*"]`

Senza indice, `replace` e `add` impostano l'intero array e `remove` lo rimuove. Un array vuoto lo svuota:

```json
[{"op": "replace", "path": "/allowed_clis", "value": ["4350*", "4360*"]}]
```

```json
[{"op": "replace", "path": "/allowed_clis", "value": []}]
```

```json
[{"op": "remove", "path": "/allowed_clis"}]
```

`[]` dopo ciascuno degli ultimi due. Per le preferenze, `remove` significa anche che si applica di nuovo il livello successivo (vedete «Preferenze»).

`move` sposta una voce in un'altra posizione, anche in un altro array, `copy` la copia. Con percorsi senza indice, spostano o copiano l'intero array:

```json
[
  {"op": "move", "from": "/allowed_clis/2", "path": "/allowed_clis/0"},
  {"op": "copy", "from": "/allowed_clis/0", "path": "/block_out_list/-"}
]
```

`allowed_clis` `["4330*", "4310*", "4320*"]`, a `block_out_list` viene aggiunto in coda `"4330*"`.

```json
[{"op": "copy", "from": "/allowed_clis", "path": "/block_in_list"}]
```

`test` confronta una voce, oppure l'intero array così come lo restituisce `inline`. Qui una nuova voce viene aggiunta solo se nel frattempo nessuno ha modificato la lista:

```json
[
  {"op": "test", "path": "/allowed_clis", "value": ["4310*", "4320*", "4330*"]},
  {"op": "add", "path": "/allowed_clis/-", "value": "4340*"}
]
```

Gli array di oggetti funzionano allo stesso modo. Il percorso di una voce può proseguire fino ai suoi membri:

```http
PATCH /api/v2/subscribers/5
Content-Type: application/json-patch+json

[
  {"op": "add", "path": "/alias_numbers/-", "value": {"cc": 43, "ac": "1", "sn": "234599"}},
  {"op": "replace", "path": "/alias_numbers/0/sn", "value": "234598"}
]
```

Alcuni array di oggetti si possono inviare solo per intero, come con PUT, ad es. i `billing_profiles` di un cliente. Qui la stessa patch imposta `billing_profile_definition` su `profiles`. I profili indicati sostituiscono quelli futuri e valgono dal loro `start`. Il profilo attuale resta:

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

#### Modifiche condizionali

`test` rende condizionale una modifica. Se il cognome non è più Smith, la richiesta restituisce 409 e non modifica nulla:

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

`test` con `null` verifica che un campo non sia impostato. Ogni operazione vede il risultato di quelle precedenti, quindi un `test` dopo una modifica verifica il valore modificato.

#### `mode` di API v1

L'API v1 aggiungeva un intero array a una lista in una sola operazione con `mode`. In v2 questo restituisce 400 (`JSON_PATCH_MODE_UNSUPPORTED`):

```json
[{"op": "add", "path": "/allowed_clis", "value": ["123", "456"], "mode": "append"}]
```

La RFC 6902 non ha un'operazione che inserisca più voci in una volta, e v2 non ne aggiunge una: le librerie JSON Patch generiche dei client interpreterebbero diversamente un'operazione del genere. Un `add` con `-` per ogni valore fa lo stesso di `mode: append`:

```json
[
  {"op": "add", "path": "/allowed_clis/-", "value": "123"},
  {"op": "add", "path": "/allowed_clis/-", "value": "456"}
]
```

Il risultato è lo stesso in ogni caso: le operazioni vengono applicate nel loro ordine, ciascuna al risultato della precedente, quindi `"123"` e `"456"` finiscono in fondo alla lista in questo ordine, dopo le voci che c'erano già. Vengono applicate in un'unica transazione: se una di esse fallisce, ad es. perché `"456"` è già nella lista, non ne viene aggiunta nessuna. Altre operazioni della stessa richiesta possono stare prima o dopo di esse. Per impostare invece l'intera lista in una volta, usate `replace` senza indice.

#### Errori

| Stato | Quando | Puntatore |
| --- | --- | --- |
| 400 | Il corpo non è un array di operazioni, un'operazione è sconosciuta (`op`), le manca un membro (`value`, `from`) o ne ha uno che la RFC 6902 non definisce per essa, come `mode` (`INVALID_JSON_PATCH`) | nella patch: `/0/op`, `/0/value`, `/0/mode` |
| 409 | Un `test` è fallito, un `path` o `from` non esiste, un indice è fuori dai limiti (`JSON_PATCH_CONFLICT`), un valore da rimuovere non è presente (`PREFERENCE_VALUE_NOT_FOUND`) | nella patch: `/1/value`, `/0/path`, `/1/from`, `/0/value/1` |
| 422 | L'elemento modificato non è valido: un valore del tipo sbagliato, un campo sconosciuto o di sola lettura, un campo obbligatorio rimosso (`VALIDATION_FAILED`, oppure un codice della risorsa come `PREFERENCE_VALUE_INVALID`) | al campo dell'elemento: `/newsletter`, `/primary_number/cc`, `/allowed_clis/3` |

I puntatori degli errori 400 e 409 puntano nel documento di patch, `/1/value` è il `value` della seconda operazione. Quelli degli errori 422 puntano al campo dell'elemento. In una PATCH in blocco iniziano con l'id: `/7/1/value`, `/7/newsletter`.

```json
{
  "statusCode": 409,
  "errorCode": "JSON_PATCH_CONFLICT",
  "errors": [{"pointer": "/0/value", "code": "TEST_OPERATION_FAILED", "message": "test operation failed"}]
}
```

### Limiti delle richieste

Ogni richiesta è limitata, così che una singola richiesta non possa trattenere le altre né la piattaforma. I limiti sono impostazioni di piattaforma dell'API:

| Impostazione | Predefinito | Limita | Oltre |
| --- | --- | --- | --- |
| `performance.read_rows_limit` | `10000` | `rows` di una richiesta GET con risposta JSON | 400 `INVALID_PARAMETER` |
| `performance.write_items_limit` | `10000` | Elementi di una richiesta in blocco: array POST, PUT o PATCH per id, id DELETE; righe di un import CSV; eventi di un import iCalendar | 413 `BULK_TOO_LARGE`, import CSV 413 `CSV_TOO_MANY_ROWS` |
| `performance.write_body_limit` | `20mb` | Corpo JSON della richiesta | 413 `BODY_TOO_LARGE` |
| `performance.write_file_limit` | `50mb` | File caricato: import CSV, iCalendar, modello di fattura | 413 `FILE_TOO_LARGE` |
| `fileshare.limits.upload_size` | `10485760` | Caricamento fileshare, in byte (10 MB), `0` = nessun limite | 413 `FILE_TOO_LARGE` |
| `performance.read_file_limit` | `50mb` | Export CSV (`Accept: text/csv`) | 422 `EXPORT_TOO_LARGE` |
| `performance.lazy_load.inline_max_items` | `1000` | Voci di un campo differito incluso, anche la soglia di `inline=auto` | 422 `INLINE_TOO_LARGE` |
| `performance.lazy_load.inline_max_hard_limit` | `10000` | Voci incluse di una risposta, su tutti i suoi elementi e gli elementi espansi | 422 `INLINE_TOO_LARGE` |
| `expand.filter_max_ids` | `10000` | Elementi referenziati a cui un filtro su un campo referenziato può corrispondere | 422 `EXPAND_NOT_POSSIBLE` |

I conteggi sono numeri interi da 1. Le dimensioni sono un numero con l'unità `b`, `kb`, `mb` o `gb` (multipli di 1024, maiuscole o minuscole, decimali ammessi come `1.5mb`); `fileshare.limits.upload_size` è un semplice numero di byte. Un'impostazione non definita ha il suo valore predefinito. Il messaggio di errore indica il limite configurato, ad es. `The file is larger than the 50mb allowed`.

- Una richiesta in blocco o un import CSV oltre il limite di elementi viene rifiutato prima della validazione dei suoi elementi e non ne viene scritto nulla: suddividetelo in più richieste. Un file CSV viene letto solo fino alla prima riga oltre il limite.
- `rows` vale 10 se non indicato. Non aveva prima un limite superiore: leggete le collezioni grandi pagina per pagina.
- Un export CSV contiene tutte le righe che corrispondono ai filtri di ricerca, lette come uno stato coerente; `rows` e `page` non vi si applicano. Un export oltre il limite viene rifiutato prima di inviare qualsiasi cosa: restringetelo con i filtri di ricerca.
- Campi differiti e filtri su campi referenziati: vedete «Campi differiti» e «Risorse correlate» sopra.

### Data/ora e fusi orari

Esistono due tipi di campi data/ora. Gli schemi qui sotto contrassegnano ogni campo con `x-timezone`:

| Tipo | Campi | Formato | Schema |
| --- | --- | --- | --- |
| Data/ora | `create_timestamp`, `sent_date` e tutti gli altri istanti | RFC 3339 con offset e millisecondi, `2026-12-01T00:00:00.000+01:00` (`…Z` per UTC) | `format: date-time`, `x-timezone: user` |
| Locale (piattaforma) | valori di fatturazione: `billing_profiles` del cliente `start`, `stop`, `effective_start_time`; fattura `period_start`, `period_end` | ora della piattaforma come memorizzata, senza offset, `2026-12-01 00:00:00` | `format: local-date-time` o `local-time`, `x-timezone: platform` |

Il parametro di query `tz` seleziona il fuso orario dei valori data/ora, su ogni route e metodo:

| `tz` | Valori data/ora | Valori locali |
| --- | --- | --- |
| non impostato | il fuso orario dell'utente | ora della piattaforma, come memorizzata |
| nome IANA, ad es. `Europe/Vienna`, `UTC` | quel fuso orario | ora della piattaforma, come memorizzata |
| `owner` | ogni elemento nel fuso orario del suo proprietario (clienti, fatture), gli oggetti espansi in quello del proprio proprietario; il fuso orario dell'utente per le altre risorse | ora della piattaforma, come memorizzata |

Qualsiasi altro valore viene rifiutato con 400 (`errors[].parameter` è `tz`).

Il fuso orario dell'utente è quello dell'account autenticato:

- subscriber, subscriber admin: contatto del subscriber, altrimenti contatto del cliente, altrimenti contatto del reseller, altrimenti quello della piattaforma
- amministratore associato a un reseller: contatto del reseller, altrimenti quello della piattaforma
- altri amministratori e richieste senza autenticazione: quello della piattaforma

Il fuso orario del proprietario di clienti e fatture è quello del contatto del cliente, altrimenti del contatto del reseller, altrimenti quello della piattaforma. Il campo `timezone` di contatti e subscriber accetta nomi IANA o null; `GET /timezones` li elenca.

```http
GET /api/v2/customers/7                 "create_timestamp": "2026-11-06T11:31:33.000+01:00"   (system admin)
GET /api/v2/customers/7                 "create_timestamp": "2026-11-06T05:31:33.000-05:00"   (reseller admin in New York)
GET /api/v2/customers/7?tz=owner        "create_timestamp": "2026-11-06T19:31:33.000+09:00"   (customer in Tokyo)
GET /api/v2/customers/7?tz=UTC          "create_timestamp": "2026-11-06T10:31:33.000Z"
```

I valori locali significano ora della piattaforma per tutti e non cambiano mai con `tz`, così la fatturazione funziona come nel rating e nell'emissione delle fatture. Le date non valide o pari a zero memorizzate nel database vengono restituite come null.

I calcoli di fatturazione usano il fuso orario di fatturazione del cliente: il suo fuso orario (come con `tz=owner`) se il suo pacchetto di profili ha la modalità di inizio dell'intervallo di saldo `1st_tz` o `create_tz`, altrimenti quello della piattaforma, come nel rating. Determina il mese di un `period` di fattura e del suo numero di serie, le date e gli orari stampati nel PDF della fattura e l'inizio del primo intervallo di saldo di un nuovo cliente. I valori memorizzati e restituiti restano ora della piattaforma.

L'input segue le stesse regole. Un valore data/ora senza offset, nel corpo di una richiesta o in un filtro, viene letto nel fuso orario che la risposta usa per quel campo; un valore con offset o annotazione di zona viene preso così com'è. Un valore locale senza offset viene memorizzato come fornito; con un offset viene convertito in ora della piattaforma:

| Senza offset | Con offset o zona |
| --- | --- |
| `2026-12-01 00:00:00`, `2026-12-01 00:00:00.123`, `2026-12-01T00:00:00`, `2026-12-01T00:00` | `2026-12-01T00:00:00Z`, `2026-12-01T00:00:00+09:00`, `+0900`, `+09` |
| `2026-12-01` (00:00), `2026-12` (primo giorno, 00:00), `20261201T000000`, `20261201` | `2026-12-01T00:00:00[Asia/Tokyo]`, `2026-12-01T00:00:00+09:00[Asia/Tokyo]` |

Sono accettate fino a 9 cifre frazionarie. I campi locali con solo l'ora accettano `18:00:00` o `18:00` senza offset. Le date settimanali, le date ordinali e `24:00:00` vengono rifiutate. Un valore data/ora senza offset che non esiste o esiste due volte nel suo fuso orario (cambi dell'ora legale) viene rifiutato: inviatelo con un offset, ad es. `2026-10-25T02:30:00+01:00`. Viene rifiutato anche un valore locale che non può essere salvato come ora della piattaforma: senza offset, nell'ora che gli orologi della piattaforma saltano, o con offset, nell'ora ripetuta d'autunno della piattaforma. Nelle query string, codificate il `+` di un offset come `%2B`.

```http
PUT /api/v2/customers/7    "billing_profiles": [{"profile_id": 2, "start": "2026-12-01 05:00"}]            stored as 2026-12-01 05:00:00
PUT /api/v2/customers/7    "billing_profiles": [{"profile_id": 2, "start": "2026-12-01T05:00:00+09:00"}]   stored as 2026-11-30 21:00:00
GET /api/v2/invoices?period_start_ge=2026-12-01                                                          platform time, as listed
POST /api/v2/invoices      "period": "2026-12"   (customer in Tokyo, 1st_tz package)                     period_start 2026-11-30 16:00:00 (Vienna)
```

I valori di query non validi (`tz`, un valore di filtro non interpretabile o ambiguo, `*` su un filtro data/ora) restituiscono 400 con `errors[].parameter`; i valori del corpo non validi restituiscono 422 con `errors[].pointer`.

Mantenete lo stesso `tz` per un GET e per il PUT o PATCH che lo segue, anche per le operazioni `test` di PATCH, che confrontano il valore così come è reso. Le integrazioni e le esportazioni che richiedono valori stabili usano `tz=UTC`. Le voci del journal mantengono `timestamp` come numero epoch Unix e memorizzano `content` in UTC.

Differenze rispetto ad API v1:

- v1 restituisce `YYYY-MM-DD HH:MM:SS` nell'ora del server senza offset; v2 restituisce RFC 3339 con offset, per impostazione predefinita nel fuso orario dell'utente. I valori locali mantengono il formato v1.
- v1 supporta `tz` solo su poche risorse, v2 su tutte, anche per le scritture e i filtri. `use_owner_tz=1` equivale a `tz=owner` (`use_owner_tz` viene rifiutato come parametro sconosciuto).
- v1 legge i valori data/ora senza offset nell'ora del server, v2 nel fuso orario dell'utente. I valori locali sono ora della piattaforma in entrambe.
- Un `tz` non valido restituisce 400 (v1: 422 o ignorato). I valori di filtro con offset vengono convertiti correttamente, e i valori data/ora ambigui a causa dell'ora legale vengono rifiutati anziché risolti silenziosamente.
- I periodi di fattura (`period`), i numeri di serie e le date del PDF seguono il fuso orario di fatturazione del cliente, e il primo intervallo di saldo di un cliente con un pacchetto `1st_tz`/`create_tz` inizia a mezzanotte nel suo fuso orario (v1: ora del server o UTC).

### Errori

Ogni errore ha lo stesso corpo JSON:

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

- `tx` identifica la richiesta nel log del server (`/var/log/ngcp/rest-api.log`). Indicarlo quando si segnala un problema.
- `error` è il testo dello stato HTTP, `message` un testo leggibile.
- `errorCode` è il codice dell'errore leggibile da una macchina: `VALIDATION_FAILED` (corpo non valido), `INVALID_PARAMETER` (parametro di percorso o di query non valido), `INVALID_JSON` (il corpo non è JSON), `INVALID_JSON_PATCH` (JSON Patch malformato), `JSON_PATCH_CONFLICT` (il JSON Patch non è applicabile all'elemento), un codice specifico come `RESELLER_ID_INVALID` oppure, altrimenti, il nome dello stato, come `NOT_FOUND` o `FORBIDDEN`.
- `errors` elenca i singoli errori, una voce per controllo non superato, nell'ordine della richiesta. Viene omesso se non ce ne sono. Per impostazione predefinita vengono restituite al massimo 100 voci; `message` indica allora quante sono.

Il documento OpenAPI (`swagger.json`, `swagger.yaml`) descrive questo corpo con lo schema `ErrorResponse`, con voci `ErrorEntry`; le risposte `4XX` e `5XX` di ogni operazione vi fanno riferimento.

Basare la logica su `errorCode` e sul `code` delle voci, mai su `message`: i testi possono cambiare. I valori di `code` sono i nomi dei controlli non superati (`isEnum`, `isNotEmpty`, `whitelistValidation` per un campo che non deve essere inviato, `containsNumber`), l'errore di JSON Patch (`TEST_OPERATION_FAILED`) o un codice specifico.

Una voce indica il valore errato con `pointer`, un [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901) nel corpo della richiesta, oppure nomina il `parameter` errato del percorso o della query string:

| Richiesta | Pointer |
| --- | --- |
| POST, PUT di un elemento | `/email`, annidato `/rules/1/match_pattern` |
| POST in bulk (array) | `/<index>/email` |
| PUT, PATCH in bulk (indicizzato per id) | `/<id>/email` |
| PATCH, valore non valido (422) | il campo nell'elemento modificato, ad esempio `/email` |
| PATCH, operazione malformata o in conflitto (400, 409) | il membro dell'operazione nel documento di patch: `/0/op`, `/0/path`, `/0/value`; in bulk `/<id>/0/path` |
| Importazione CSV | `/<row>/email`, righe contate da 0 dopo l'intestazione |

Gli indici partono da 0: l'elemento di un POST in bulk (`/0` è il primo elemento), l'operazione di un JSON Patch (`/0/op`), l'id nella lista di id di un DELETE in bulk e la riga di dati CSV senza l'intestazione.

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

Un campo annidato è indicato dal suo percorso completo, qui la seconda regola incorporata di un nuovo rewrite rule set:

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

I controlli sui dati memorizzati, per esempio un `reseller_id` sconosciuto o un nome già esistente, restituiscono le stesse voci con il codice specifico come `code`. Il puntatore indica il campo o l'elemento nel suo insieme (`/<index>`, `/<id>`, il puntatore vuoto per un singolo elemento). Ogni elemento non valido è elencato con il proprio codice; `errorCode` e `message` sono quelli della prima voce.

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

Gli id di un PUT, PATCH o DELETE in blocco che non esistono o non sono visibili restituiscono 422 `ENTRY_NOT_FOUND` con una voce per id: `/<id>` in un corpo PUT o PATCH, `/<index>` in un elenco di id DELETE. Un elemento indicato dal suo id nel percorso restituisce 404.

400 significa che la richiesta non può essere interpretata (JSON o JSON Patch malformato, parametro non valido), 409 che un JSON Patch ben formato non è applicabile all'elemento corrente (`test` non superato, percorso inesistente), 422 che un contenuto ben formato non è valido.

| Codice | Causa tipica |
| --- | --- |
| 400 | JSON o JSON Patch malformato, parametro sconosciuto o non valido. |
| 401 | Credenziali mancanti o errate. |
| 403 | Non consentito per il proprio ruolo, utente in sola lettura, password scaduta, login bloccato, TOTP mancante o non valido. |
| 404 | L'elemento non esiste o non è visibile all'utente. |
| 409 | Il JSON Patch non è applicabile all'elemento. |
| 415 | Nessun `Content-Type` e il corpo non è JSON. |
| 422 | Validazione non riuscita, valore duplicato, campo non espandibile. |
| 423 | L'elemento è ancora in uso, ad esempio un contatto associato a un contratto. |
| 500, 503 | Problema lato server. Segnalarlo indicando il `tx`. |

### Registro delle modifiche

Le modifiche effettuate tramite l'API vengono registrate. `GET /<resource>/{id}/journal` elenca le modifiche di un elemento: chi le ha effettuate, quando, l'operazione e i dati risultanti. `GET /journals` esegue ricerche nel registro di tutte le risorse.

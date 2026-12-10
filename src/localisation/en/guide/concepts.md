## Concepts

API v2 is the REST interface for provisioning and operating the NGCP platform. Compared to API v1 it adds bulk provisioning, strict validation of every request, where unknown fields and query parameters are rejected instead of ignored, and extended features. It is described by an OpenAPI 3 document, which this page is generated from.

### Base URLs

| Account | Base URL |
| --- | --- |
| Administrator, of any role (e.g. reseller, customer care) | `https://ngcp.example.com:1443/api/v2` |
| Subscriber, of any role (subscriber, subscriber admin) | `https://ngcp.example.com/api/v2` |

The OpenAPI document itself is available at `<base URL>/swagger.json` and `<base URL>/swagger.yaml`, for code generators and API tools.

### Requests

Send `Accept: application/json` with every request. Without it, responses use HAL+JSON (`_links`, `_embedded`), which is the default. Request bodies are JSON (`Content-Type: application/json`), except for PATCH, which takes a [JSON Patch](#concepts-json-patch) document (`application/json-patch+json`).

Some collections, such as phonebooks, can also be exchanged as CSV files. Ask for CSV with `Accept: text/csv`:

```shell
curl -u 'administrator:secret' -H 'Accept: text/csv' -o phonebook.csv \
  https://ngcp.example.com:1443/api/v2/customers/3/phonebook
```

To import a CSV file, upload it as `multipart/form-data` in a part named `file`. Its columns are the fields of the items:

```shell
curl -u 'administrator:secret' -H 'Accept: application/json' \
  -F 'file=@phonebook.csv;type=text/csv' \
  https://ngcp.example.com:1443/api/v2/customers/3/phonebook
```

### Responses

A collection returns one page of items and the number of all items that match:

```json
{
  "total_count": 2,
  "data": [
    {"id": 7, "email": "alice@example.com", "firstname": "Alice", "status": "active"},
    {"id": 9, "email": "bob@example.com", "firstname": "Bob", "status": "active"}
  ]
}
```

The `Prefer` header controls what a write request returns. Without it, POST of one item returns the created item in `data`, and PUT, PATCH and DELETE return 204 without a body. Creating a contact with each `Prefer` value:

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

### Paging, sorting and filtering

| Parameter | Meaning |
| --- | --- |
| `page`, `rows` | Page number, starting at 1, and page size (default 10, at most 10000). |
| `order_by`, `order_by_direction` | Sort field and `asc` (default) or `desc`. |
| any field of the collection | Filter. Values match exactly, `*` is a wildcard and a comma separates alternatives. |
| `search_or=true` | Combine several filters with OR instead of AND. |

The filters a collection supports are listed with its GET operation below. Unknown query parameters are rejected with 400.

```http
GET /api/v2/customercontacts?email=*@example.com,*@example.org&status=active&order_by=id&rows=50&page=2
```

Filtering by `id` returns a collection, too, which is a way to read several items in one request:

```http
GET /api/v2/customercontacts?id=1,3,5
GET /api/v2/admins?login=alice,bob,carol*
```

### Related resources

Reference fields such as `reseller_id` or `contract_id` can be expanded in the same request with `expand`, a comma separated list of fields. The referenced item is added as `<field>_expand`, and a dot goes one level deeper. It is the same item the referenced collection returns to you, and a collection is expanded with one read per field. The expandable fields are listed with the `expand` parameter of each operation, `all` expands all of them:

```http
GET /api/v2/resellers/1?expand=contract_id.contact_id
GET /api/v2/subscribers?expand=customer_id,domain_id
```

A field that cannot be expanded returns 422, a referenced item you may not read 403. With `soft_expand=true` you get only what can be expanded instead: such fields and items are left out. A malformed path such as `a..b` returns 400 in any case.

`expand` and `soft_expand` are accepted on GET requests with a JSON response only, e.g. not on writes, on `/auth` or with `Accept: text/csv`: there they return 400, unless `soft_expand=true` is given.

Collections can also be filtered by the fields of referenced items: `<field>.<filter of the referenced collection>=<value>`, at any depth. Only referenced items you may read match, and the filter is combined with the others with AND, also with `search_or=true`:

```http
GET /api/v2/customers?contact_id.email=*@example.com
GET /api/v2/subscribers?customer_id.contact_id.email=*@example.com&status=active
```

Such a filter returns 422 when the referenced collection does not know the filter, when it matches too many referenced items (10000 by default), or when the collection cannot apply it. `order_by` takes no such fields.

### Lazy fields

List fields of an item can hold many entries, e.g. the `alias_numbers` of a subscriber or the `billing_profiles` of a customer. By default they are returned as a link with the number of entries:

```json
{
  "id": 5,
  "alias_numbers": {"type": "link", "url": "/api/v2/subscribers/5/@alias_numbers", "total_count": 3}
}
```

The link points to the field as a collection: the item path, `/@` and the field name. Fields that are never inlined, the blobs of preferences, are a reference of their own type instead, `{"type": "blob", "url", "content_type", "size"}` (see [Preferences](#concepts-preferences)): `type` tells a collection (`link`) from stored content (`blob`). The `/@` prefix is reserved for these collections, no other path uses it. It is read with GET only and pages, sorts and filters like any other collection, with the filters listed with its operation. Entries that are plain values, such as the ids in `pbx_group_ids`, are returned as `{"value": 12}` there and are filtered and sorted by `value`. These collections exist per item only, there is no `/subscribers/@alias_numbers`.

```http
GET /api/v2/subscribers/5/@alias_numbers?order_by=sn&rows=100&page=2
GET /api/v2/subscribers/5/@pbx_group_ids?value=12
```

`inline` returns lazy fields as data instead, on single items and on collections. The lazy fields of a response are listed with the `inline` parameter of its operation.

| Value | Returned as data |
| --- | --- |
| field names, comma separated | the named fields |
| `all` | every lazy field |
| `auto` | per item, each field with at most 1000 entries, in page order while the response stays within 10000 inlined entries; the others stay links |

```http
GET /api/v2/subscribers/5?inline=alias_numbers
GET /api/v2/subscribers?customer_id=3&inline=auto
```

A named field, or one inlined by `all`, with more than 1000 entries returns 422 with the url of its collection: read it from there, page by page. So do named fields that together have more than 10000 entries in one response (all items of a list and expanded items count): read fewer rows or use `auto`. The limits are the platform settings `performance.lazy_load.inline_max_items` (default 1000) and `performance.lazy_load.inline_max_hard_limit` (default 10000). A name that is not a lazy field of the response returns 422, `all` and `auto` together 400.

Write requests with `Prefer: return=representation` return their items like GET, so they take `inline` as well. A link is not a value: PUT replaces the whole item and rejects a link it gets back with 422. Read the item with `inline=all` before changing it with PUT, or change single fields with PATCH. Not every inlined field has the same format as in the request: drop `effective_start_time` from the entries of customer `billing_profiles`, and send condition `values` as plain strings instead of `{"id", "value"}` objects.

`expand` of a lazy field inlines it, with the same limits. `expand=all` skips lazy fields that are not inlined, they keep their link. `all` and `auto` also apply to expanded items, e.g. `expand=customer_id&inline=auto` returns the customer's `billing_profiles` as data. On a `@<field>` collection, `inline` and `expand` refer to the fields of its entries; collections of plain values take no `expand` (400).

### Preferences

Subscribers, customers, domains, resellers and peering servers have preferences, the settings the platform applies to their calls, such as `nat_sipping`, `concurrent_max` or `allowed_clis`. The preferences of each of them are one resource without an id of its own at `/<owner>/{id}/preferences`, e.g. `/subscribers/5/preferences`.

#### Values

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

The owner id (`subscriber_id`, `customer_id`, `domain_id`, `reseller_id` or `server_id`) identifies the owner. The other keys are the names of the preferences, as the catalogue lists them (see "Catalogue"). A value has one of three forms, by the `multi_value` and `data_type` of the preference:

| Form | Preferences | Example |
| --- | --- | --- |
| single value | `multi_value` false | `"nat_sipping": "yes"` |
| link to a list (`"type": "link"`) | `multi_value` true | `"allowed_clis": {"type": "link", "url": ".../@allowed_clis", "total_count": 2}` |
| blob reference (`"type": "blob"`) | `data_type` `blob` | `"emergency_location_object": {"type": "blob", "url": ".../@emergency_location_object", "content_type": "application/pidf+xml", "size": 412}` |

Single values have the type of the preference's `data_type`: `boolean` is true or false, `int` a number, `string` and `enum` a string, `enum` one of the `enum_values` of the catalogue. Preferences that refer to other resources, such as `ncos` or `rewrite_rule_set`, hold the id of the resource.

A preference that is not set is left out. Then the next level applies: for a subscriber the value of its subscriber profile, then the one of its domain (see "Effective preferences"), and if no level sets it, the `default_value` of the catalogue.

#### Lists

Lists are lazy fields (see "Lazy fields"): always present, as a link with the number of entries (`total_count` 0 when empty), or with `inline` as an array of strings. The url of the link returns the list as a collection of `{"value": "..."}` entries, filtered and sorted by `value`:

```http
GET /api/v2/subscribers/5/preferences?inline=allowed_clis
GET /api/v2/subscribers/5/preferences?inline=all
GET /api/v2/subscribers/5/preferences/@allowed_clis?value=43*&order_by=value
```

#### Blobs

Blobs hold a document of any content type, such as the `emergency_location_object` of a subscriber or the `emergency_provider_info` of a domain. A blob that is set is a reference with its content type and its size in bytes, a blob that is not set is left out. Blobs are never inlined: `inline=all` keeps them references, and a blob named in `inline` returns 422.

```json
"emergency_location_object": {
  "type": "blob",
  "url": "/api/v2/subscribers/5/preferences/@emergency_location_object",
  "content_type": "application/pidf+xml",
  "size": 412
}
```

The `url` returns the blob. With `Accept: application/json` it is JSON with the content base64 encoded in `data`:

```shell
curl -u 'administrator:secret' -H 'Accept: application/json' \
  https://ngcp.example.com:1443/api/v2/subscribers/5/preferences/@emergency_location_object
```

```json
{"content_type": "application/pidf+xml", "size": 412, "data": "PD94bWwgdmVyc2lvbj0iMS4wIj8+..."}
```

With `Accept` set to its content type or to `application/octet-stream`, it returns the stored bytes as they are, with the stored content type:

```shell
curl -u 'administrator:secret' -H 'Accept: application/octet-stream' -o location.xml \
  https://ngcp.example.com:1443/api/v2/subscribers/5/preferences/@emergency_location_object
```

A blob is written as `{"content_type", "data"}`, with the content base64 encoded in `data` and a content type of 1 to 128 characters, with PUT or with `add` or `replace` of PATCH. `remove` of PATCH deletes it, as do PUT without it and `null`:

```shell
curl -u 'administrator:secret' -X PATCH -H 'Accept: application/json' \
  -H 'Content-Type: application/json-patch+json' \
  -d '[{"op": "add", "path": "/emergency_location_object", "value": {"content_type": "application/pidf+xml", "data": "'"$(base64 -w0 location.xml)"'"}}]' \
  https://ngcp.example.com:1443/api/v2/subscribers/5/preferences
```

```json
[{"op": "remove", "path": "/emergency_location_object"}]
```

#### All owners

`/<owner>/preferences`, e.g. `/domains/preferences`, lists the preferences of all owners you may read, each entry linked to the preferences of its owner. It filters by the owner id, by the parents of the owner such as `reseller_id`, and by the fields of the owner, e.g. `domain_id.domain=*.example.org`.

`attribute=<name>` returns the owners that have the preference set themselves. Inherited values don't count. `value` narrows this to owners with one of the given values: booleans are given as true or false, references as the id, and `allowed_ips` as the address or network. `value` without `attribute` returns 400. There is no `/<owner>/preferences/{id}`, no POST and no DELETE.

```http
GET /api/v2/domains/preferences?attribute=allowed_ips&value=10.0.0.*
GET /api/v2/subscribers/preferences?customer_id=3&attribute=ncos
```

#### Changing preferences

PUT replaces the preferences: a preference that is left out is removed, and the next level applies again. A link or a blob reference, as GET returns them, keeps the list or the blob as it is, so the preferences can be sent back as they were read. `read_only` preferences can only be left out or sent with their current value. `null` removes a single value or a blob, a list is emptied with `[]`. Unknown preferences, preferences of another level and values of the wrong type return 422, with one error per problem. `PUT` and `PATCH` on `/<owner>/preferences` change the preferences of several owners at once, keyed by the owner id.

PATCH works on the preferences as GET returns them with every list inlined: lists are arrays of strings, blobs `{"content_type", "size"}`. The operations are described in [JSON Patch](#concepts-json-patch), with these differences:

- A preference that is not set is not part of the preferences. `add` and `replace` set it, `remove` changes nothing, while `test`, and `copy` or `move` from it return 409.
- `remove` of a preference removes all its values: a list is emptied, a blob deleted, and the next level applies again.
- `remove` with a `value`, one value or an array of values, removes these entries from a list wherever they are, or a single value if it is equal. A value that is not there returns 409 (`PREFERENCE_VALUE_NOT_FOUND`) and nothing is removed. `value` on `remove` of a path below the preference, such as `/allowed_clis/0`, returns 400.
- The owner id can only be sent with its own value, another one returns 422 (`PREFERENCE_OWNER_ID_MISMATCH`).
- A list takes no duplicate entries (422 `PREFERENCE_VALUE_DUPLICATE`).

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

The catalogue `/preferences-meta` describes every preference: the levels it can be set on (`levels`), whether it holds a list (`multi_value`), its `data_type` (`boolean`, `int`, `string`, `enum` or `blob`), whether it is `read_only`, its `default_value`, and for `enum` preferences the allowed values in `enum_values`, which other preferences don't have. `level=<level>`, e.g. `/preferences-meta?level=domain`, lists the preferences of one level, and their `enum_values` are then only the values allowed there.

There are ten levels: `subscriber`, `subscriber_profile`, `customer`, `customer_location`, `domain`, `reseller`, `peering_server`, `pbx_device_model`, `pbx_device_profile` and `pbx_field_device`. Only `subscriber`, `customer`, `domain`, `reseller` and `peering_server` have preferences routes in v2 so far. Preferences of the other levels are listed in the catalogue but can't be read or changed yet.

`default_value` is what a preference is when no level the owner inherits from sets it, as the call processing of the platform applies it: `false` for booleans, the value of the platform for preferences that have one, such as `sst_enable` or `sst_expires` (partly from the platform configuration), and `null` for all others, which then have no value at all, e.g. `concurrent_max` without a limit. It is no value to send: setting it makes it the owner's own value, which no longer follows the next level. `is_default` of an entry of `enum_values` is something else, the value the platform stores for an owner when it is created. The two can differ: new owners get `sst_enable` `no`, while its `default_value` is `yes`.

```http
GET /api/v2/preferences-meta?attribute=sst_enable&inline=enum_values
GET /api/v2/preferences-meta?level=domain&data_type=enum
```

Admin roles also see `expose_to_customer` and `expose_to_subscriber`, whether the preference may be seen by customer and subscriber users. Subscriber roles see only the preferences exposed to them, in the catalogue and in the preferences of the owners.

#### Effective preferences

`/subscribers/{id}/effective-preferences` returns the values that apply to a subscriber: per preference its own value, else the one of its subscriber profile, else the one of its domain. Lists link to the entries of the level that applies, blobs are the subscriber's own. Preferences that no level sets are left out, their `default_value` applies. It can only be read.

### Creating and changing data

Every method works on one item or, on the collection path, on several items in one request:

| Method | One item | Several items | Success |
| --- | --- | --- | --- |
| POST | `/resource` with an object | `/resource` with an array of objects | 201 |
| PUT | `/resource/{id}` with the complete object | `/resource` with objects keyed by id | 204 |
| PATCH | `/resource/{id}` with JSON Patch operations | `/resource` with operations keyed by id | 204 |
| DELETE | `/resource/{id}` | `/resource` with an array of ids | 204 |

PUT replaces the item, so fields left out are reset. PATCH changes only the fields it names, with the operations described in [JSON Patch](#concepts-json-patch).

#### Single items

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

#### Bulk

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

A bulk POST without `Prefer` returns 204, so ask for `return=id` or `return=representation` to get the new ids.

### JSON Patch

A PATCH body is a JSON Patch document ([RFC 6902](https://www.rfc-editor.org/rfc/rfc6902)), sent with `Content-Type: application/json-patch+json`: an array of operations. They are applied in order to the item as GET returns it, with its lazy fields as data, each operation to the result of the one before. Then the changed fields are validated like a PUT. The item is changed only if every operation succeeds and the result is valid. If one of them fails, nothing is changed. A single operation may also be sent without the array.

| Operation | Members | On a field | On an array entry |
| --- | --- | --- | --- |
| `add` | `path`, `value` | Sets the field. A field that is set gets the new value | Inserts the value at the index, the following entries move back. `-` appends it |
| `remove` | `path` | Removes the value of the field | Removes the entry, the following entries move forward |
| `replace` | `path`, `value` | Replaces the value. A field that is not set is set | Replaces the entry. The entry must exist |
| `move` | `from`, `path` | Moves the value from `from` to `path`: `remove` at `from`, then `add` at `path` | The same with entries, also into another array |
| `copy` | `from`, `path` | Copies the value at `from` to `path` like `add` | The same with entries, also into another array |
| `test` | `path`, `value` | Checks that the value equals `value`, else the request returns 409 | The same for one entry |

`add` and `replace` differ only on arrays: `add` inserts an entry, `replace` overwrites one. On a field, both set the value, whether the field is set or not.

#### Paths

`path` and `from` are JSON Pointers ([RFC 6901](https://www.rfc-editor.org/rfc/rfc6901)), the names of the fields and the indexes of the entries, each after a `/`:

| Path | Points to |
| --- | --- |
| `/firstname` | the field `firstname` |
| `/primary_number/sn` | the member `sn` of the object `primary_number` |
| `/allowed_clis` | the whole array `allowed_clis` |
| `/allowed_clis/0` | the first entry of `allowed_clis` |
| `/allowed_clis/-` | the position after the last entry, with `add` only |
| `/alias_numbers/0/sn` | the member `sn` of the first entry of `alias_numbers` |
| `/a~1b` | a field named `a/b`: `~1` stands for `/`, `~0` for `~` |

Array indexes count from 0 and are written without leading zeros. `add` takes 0 up to the length of the array, the length appends like `-`. The other operations take 0 up to the length minus one. An index outside these bounds, `-` with another operation than `add`, and a path below a field that doesn't exist (`/company/name` when `company` is not an object) return 409, as does a `from` that doesn't exist.

Members that RFC 6902 doesn't define for an operation are rejected with 400 (`JSON_PATCH_MEMBER_UNKNOWN`), not ignored as RFC 6902 says. A client sending `value` with `remove`, or `mode` as API v1 accepted it, expects a different change than the operation makes, and gets an error instead of that change. The only extra member is `value` on `remove` in preferences (see "Preferences").

#### Fields

The examples change the customer contact 7 with `PATCH /api/v2/customercontacts/7`. Only the operations are shown. A field that is not set is part of the item with the value `null`, as GET returns it: `test` with `null` checks that it is not set, and `copy` from it copies `null`. Preferences differ, a preference that is not set is not part of them (see "Preferences").

`replace` and `add` set a field, whether it is set or not:

```json
[
  {"op": "replace", "path": "/firstname", "value": "Alice"},
  {"op": "add", "path": "/company", "value": "Example Ltd"}
]
```

Values have the type of the field: strings in quotes, numbers without, booleans as `true` or `false` (not `1` or `0`). A value of another type returns 422:

```json
[{"op": "replace", "path": "/newsletter", "value": false}]
```

`remove` removes the value of a field, `null` with `replace` or `add` does the same. Removing a field that is not set changes nothing. A required field can't be removed, and neither can it be set to `null`, both return 422:

```json
[
  {"op": "remove", "path": "/company"},
  {"op": "replace", "path": "/faxnumber", "value": null}
]
```

`move` and `copy` take the value of another field. `move` removes it there:

```json
[
  {"op": "move", "from": "/phonenumber", "path": "/mobilenumber"},
  {"op": "copy", "from": "/mobilenumber", "path": "/faxnumber"}
]
```

Fields that the item doesn't have, and fields that can only be read, such as `id` or `create_timestamp`, return 422 with any operation that changes them:

```json
{"pointer": "/nickname", "code": "whitelistValidation", "message": "property nickname should not exist"}
```

#### Objects

An object is replaced as a whole, or member by member with a longer path. The examples change the subscriber 5 with `PATCH /api/v2/subscribers/5`:

```json
[{"op": "replace", "path": "/primary_number", "value": {"cc": 43, "ac": "1", "sn": "234567"}}]
```

```json
[
  {"op": "test", "path": "/primary_number/cc", "value": 43},
  {"op": "replace", "path": "/primary_number/sn", "value": "234568"}
]
```

Members follow the rules of fields: `add` and `replace` set a member, `remove` removes it if the object stays valid, an unknown member returns 422 (pointer `/primary_number/foo`). The `primary_number` of a subscriber is required, so removing it or one of its required members returns 422. A path below a member that doesn't exist, e.g. `/primary_number/foo/bar`, returns 409.

#### Arrays

The examples change the `allowed_clis` of the subscriber 5 with `PATCH /api/v2/subscribers/5/preferences`, which are `["4310*", "4320*", "4330*"]` at first. Each example starts from these entries.

`-` appends an entry, an index inserts it at that position and the following entries move back:

```json
[{"op": "add", "path": "/allowed_clis/-", "value": "4340*"}]
```

`["4310*", "4320*", "4330*", "4340*"]`

```json
[{"op": "add", "path": "/allowed_clis/0", "value": "4300*"}]
```

`["4300*", "4310*", "4320*", "4330*"]`

Several values are appended with one `add` per value. They are added in the order of the operations, all or none of them:

```json
[
  {"op": "add", "path": "/allowed_clis/-", "value": "123"},
  {"op": "add", "path": "/allowed_clis/-", "value": "456"}
]
```

`["4310*", "4320*", "4330*", "123", "456"]`

`remove` with an index removes the entry at that position, `replace` with an index overwrites it. The entry must exist: `/allowed_clis/3` returns 409 here.

```json
[{"op": "remove", "path": "/allowed_clis/0"}]
```

`["4320*", "4330*"]`

```json
[{"op": "replace", "path": "/allowed_clis/1", "value": "4321*"}]
```

`["4310*", "4321*", "4330*"]`

There is no pointer for the last entry: remove it by its index and `test` its value first. If the list changed in the meantime, the request returns 409 and removes nothing:

```json
[
  {"op": "test", "path": "/allowed_clis/2", "value": "4330*"},
  {"op": "remove", "path": "/allowed_clis/2"}
]
```

In preferences, `remove` with a `value` removes entries by their value, wherever they are, and returns 409 if one of them is not there (`PREFERENCE_VALUE_NOT_FOUND`):

```json
[{"op": "remove", "path": "/allowed_clis", "value": ["4310*", "4330*"]}]
```

`["4320*"]`

Without an index, `replace` and `add` set the whole array and `remove` removes it. An empty array empties it:

```json
[{"op": "replace", "path": "/allowed_clis", "value": ["4350*", "4360*"]}]
```

```json
[{"op": "replace", "path": "/allowed_clis", "value": []}]
```

```json
[{"op": "remove", "path": "/allowed_clis"}]
```

`[]` after each of the last two. For preferences, `remove` also means that the next level applies again (see "Preferences").

`move` takes an entry to another position, also into another array, `copy` copies it. With paths without index, they move or copy the whole array:

```json
[
  {"op": "move", "from": "/allowed_clis/2", "path": "/allowed_clis/0"},
  {"op": "copy", "from": "/allowed_clis/0", "path": "/block_out_list/-"}
]
```

`allowed_clis` `["4330*", "4310*", "4320*"]`, `block_out_list` gets `"4330*"` appended.

```json
[{"op": "copy", "from": "/allowed_clis", "path": "/block_in_list"}]
```

`test` compares one entry, or the whole array as `inline` returns it. Here a new entry is only added if nobody changed the list in the meantime:

```json
[
  {"op": "test", "path": "/allowed_clis", "value": ["4310*", "4320*", "4330*"]},
  {"op": "add", "path": "/allowed_clis/-", "value": "4340*"}
]
```

Arrays of objects work the same way. The path of an entry can go on to its members:

```http
PATCH /api/v2/subscribers/5
Content-Type: application/json-patch+json

[
  {"op": "add", "path": "/alias_numbers/-", "value": {"cc": 43, "ac": "1", "sn": "234599"}},
  {"op": "replace", "path": "/alias_numbers/0/sn", "value": "234598"}
]
```

Some arrays of objects can only be sent as a whole, as on PUT, e.g. the `billing_profiles` of a customer. Here the same patch sets `billing_profile_definition` to `profiles`. The listed profiles replace the future ones and take effect at their `start`. The current profile stays:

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

#### Conditional changes

`test` makes a change conditional. If the last name is no longer Smith, the request returns 409 and changes nothing:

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

`test` with `null` checks that a field is not set. Each operation sees the result of the ones before it, so a `test` after a change checks the changed value.

#### API v1 `mode`

API v1 appended a whole array to a list in one operation with `mode`. In v2 that returns 400 (`JSON_PATCH_MODE_UNSUPPORTED`):

```json
[{"op": "add", "path": "/allowed_clis", "value": ["123", "456"], "mode": "append"}]
```

RFC 6902 has no operation that inserts several entries at once, and v2 doesn't add one: generic JSON Patch libraries of the clients would read such an operation differently. One `add` with `-` per value does the same as `mode: append`:

```json
[
  {"op": "add", "path": "/allowed_clis/-", "value": "123"},
  {"op": "add", "path": "/allowed_clis/-", "value": "456"}
]
```

The result is the same in every case: the operations are applied in their order, each to the result of the one before, so `"123"` and `"456"` end up at the end of the list in this order, after the entries that were there. They are applied in one transaction: if one of them fails, e.g. because `"456"` is already in the list, none is added. Other operations of the same request can come before or after them. To set the whole list at once instead, use `replace` without an index.

#### Errors

| Status | When | Pointer |
| --- | --- | --- |
| 400 | The body is not an array of operations, an operation is unknown (`op`), lacks a member (`value`, `from`) or has one RFC 6902 doesn't define for it, such as `mode` (`INVALID_JSON_PATCH`) | into the patch: `/0/op`, `/0/value`, `/0/mode` |
| 409 | A `test` failed, a `path` or `from` doesn't exist, an index is out of bounds (`JSON_PATCH_CONFLICT`), a value to remove is not there (`PREFERENCE_VALUE_NOT_FOUND`) | into the patch: `/1/value`, `/0/path`, `/1/from`, `/0/value/1` |
| 422 | The changed item is invalid: a value of the wrong type, an unknown or read-only field, a required field removed (`VALIDATION_FAILED`, or a code of the resource such as `PREFERENCE_VALUE_INVALID`) | to the field of the item: `/newsletter`, `/primary_number/cc`, `/allowed_clis/3` |

The pointers of 400 and 409 errors point into the patch document, `/1/value` is the `value` of the second operation. Those of 422 errors point to the field of the item. In a bulk PATCH they start with the id: `/7/1/value`, `/7/newsletter`.

```json
{
  "statusCode": 409,
  "errorCode": "JSON_PATCH_CONFLICT",
  "errors": [{"pointer": "/0/value", "code": "TEST_OPERATION_FAILED", "message": "test operation failed"}]
}
```

### Request limits

Each request is limited, so that one request cannot hold up the others or the platform. The limits are platform settings of the API:

| Setting | Default | Limits | Above it |
| --- | --- | --- | --- |
| `performance.read_rows_limit` | `10000` | `rows` of a GET request with a JSON response | 400 `INVALID_PARAMETER` |
| `performance.write_items_limit` | `10000` | Items of a bulk request: POST array, PUT or PATCH by id, DELETE ids; rows of a CSV import; events of an iCalendar import | 413 `BULK_TOO_LARGE`, CSV import 413 `CSV_TOO_MANY_ROWS` |
| `performance.write_body_limit` | `20mb` | JSON request body | 413 `BODY_TOO_LARGE` |
| `performance.write_file_limit` | `50mb` | Uploaded file: CSV import, iCalendar, invoice template | 413 `FILE_TOO_LARGE` |
| `fileshare.limits.upload_size` | `10485760` | Fileshare upload, in bytes (10 MB), `0` = no limit | 413 `FILE_TOO_LARGE` |
| `performance.read_file_limit` | `50mb` | CSV export (`Accept: text/csv`) | 422 `EXPORT_TOO_LARGE` |
| `performance.lazy_load.inline_max_items` | `1000` | Entries of one inlined lazy field, also the threshold of `inline=auto` | 422 `INLINE_TOO_LARGE` |
| `performance.lazy_load.inline_max_hard_limit` | `10000` | Inlined entries of one response, across all its items and expanded items | 422 `INLINE_TOO_LARGE` |
| `expand.filter_max_ids` | `10000` | Referenced items that one filter on a referenced field may match | 422 `EXPAND_NOT_POSSIBLE` |

Counts are whole numbers from 1. Sizes are a number with the unit `b`, `kb`, `mb` or `gb` (multiples of 1024, in any case, decimals allowed such as `1.5mb`); `fileshare.limits.upload_size` is a plain number of bytes. A setting that is not set has its default. The error message names the configured limit, e.g. `The file is larger than the 50mb allowed`.

- A bulk request or CSV import above the item limit is rejected before its items are validated and nothing of it is written: split it into several requests. A CSV file is read only up to the first row above the limit.
- `rows` is 10 when not given. It had no upper limit before: read larger collections page by page.
- A CSV export holds every row that matches the search filters, read as one consistent snapshot; `rows` and `page` don't apply to it. An export above the limit is rejected before anything is sent: narrow it down with search filters.
- Lazy fields and filters on referenced fields: see "Lazy fields" and "Related resources" above.

### Date/time and timezones

There are two types of date/time fields. The schemas below mark each field with `x-timezone`:

| Type | Fields | Format | Schema |
| --- | --- | --- | --- |
| Date/time | `create_timestamp`, `sent_date` and all other instants | RFC 3339 with offset and milliseconds, `2026-12-01T00:00:00.000+01:00` (`…Z` for UTC) | `format: date-time`, `x-timezone: user` |
| Local (platform) | billing values: customer `billing_profiles` `start`, `stop`, `effective_start_time`; invoice `period_start`, `period_end` | platform time as stored, without offset, `2026-12-01 00:00:00` | `format: local-date-time` or `local-time`, `x-timezone: platform` |

The query parameter `tz` selects the timezone of date/time values, on every route and method:

| `tz` | Date/time values | Local values |
| --- | --- | --- |
| not set | the user's timezone | platform time, as stored |
| IANA name, e.g. `Europe/Vienna`, `UTC` | that timezone | platform time, as stored |
| `owner` | each item in its owner's timezone (customers, invoices), expanded objects in their own owner's; the user's timezone for other resources | platform time, as stored |

Any other value is rejected with 400 (`errors[].parameter` is `tz`).

The user's timezone is the timezone of the authenticated account:

- subscriber, subscriber admin: subscriber contact, else customer contact, else reseller contact, else the platform's
- administrator bound to a reseller: reseller contact, else the platform's
- other administrators and requests without authentication: the platform's

The owner's timezone of customers and invoices is that of the customer contact, else the reseller contact, else the platform's. The `timezone` of contacts and subscribers takes IANA names or null; `GET /timezones` lists them.

```http
GET /api/v2/customers/7                 "create_timestamp": "2026-11-06T11:31:33.000+01:00"   (system admin)
GET /api/v2/customers/7                 "create_timestamp": "2026-11-06T05:31:33.000-05:00"   (reseller admin in New York)
GET /api/v2/customers/7?tz=owner        "create_timestamp": "2026-11-06T19:31:33.000+09:00"   (customer in Tokyo)
GET /api/v2/customers/7?tz=UTC          "create_timestamp": "2026-11-06T10:31:33.000Z"
```

Local values mean platform time for everyone and never change with `tz`, so billing works as in rating and invoicing. Invalid or zero dates stored in the database are returned as null.

Billing computations use the customer's billing timezone: the customer's own timezone (as for `tz=owner`) if its profile package has the balance interval start mode `1st_tz` or `create_tz`, else the platform's, as in rating. It sets the month of an invoice `period` and of its serial, the dates and times printed in the invoice PDF, and the start of a new customer's first balance interval. Stored and returned values stay platform time.

Input follows the same rules. A date/time value without an offset, in a request body or a filter, is read in the timezone the response uses for that field; a value with an offset or a zone annotation is taken as is. A local value without an offset is stored as given; with an offset it is converted to platform time:

| Without an offset | With an offset or zone |
| --- | --- |
| `2026-12-01 00:00:00`, `2026-12-01 00:00:00.123`, `2026-12-01T00:00:00`, `2026-12-01T00:00` | `2026-12-01T00:00:00Z`, `2026-12-01T00:00:00+09:00`, `+0900`, `+09` |
| `2026-12-01` (00:00), `2026-12` (first day, 00:00), `20261201T000000`, `20261201` | `2026-12-01T00:00:00[Asia/Tokyo]`, `2026-12-01T00:00:00+09:00[Asia/Tokyo]` |

Up to 9 fractional digits are accepted. Time-only local fields take `18:00:00` or `18:00` without an offset. Week dates, ordinal dates and `24:00:00` are rejected. A date/time value without an offset that does not exist or exists twice in its timezone (daylight saving time changes) is rejected: send it with an offset, e.g. `2026-10-25T02:30:00+01:00`. A local value that cannot be stored as platform time is rejected as well: one without an offset that the platform's clocks skip, or one with an offset that falls into the platform's repeated autumn hour. In query strings, encode the `+` of an offset as `%2B`.

```http
PUT /api/v2/customers/7    "billing_profiles": [{"profile_id": 2, "start": "2026-12-01 05:00"}]            stored as 2026-12-01 05:00:00
PUT /api/v2/customers/7    "billing_profiles": [{"profile_id": 2, "start": "2026-12-01T05:00:00+09:00"}]   stored as 2026-11-30 21:00:00
GET /api/v2/invoices?period_start_ge=2026-12-01                                                          platform time, as listed
POST /api/v2/invoices      "period": "2026-12"   (customer in Tokyo, 1st_tz package)                     period_start 2026-11-30 16:00:00 (Vienna)
```

Invalid query values (`tz`, an unparsable or ambiguous filter value, `*` on a date/time filter) return 400 with `errors[].parameter`; invalid body values return 422 with `errors[].pointer`.

Keep the same `tz` for a GET and the PUT or PATCH that follows it, also for PATCH `test` operations, which compare the value as rendered. Integrations and exports that need stable values use `tz=UTC`. Journal entries keep `timestamp` as a Unix epoch number and store `content` in UTC.

Differences from API v1:

- v1 returns `YYYY-MM-DD HH:MM:SS` in server time without an offset; v2 returns RFC 3339 with an offset, in the user's timezone by default. Local values keep the v1 format.
- v1 supports `tz` on a few resources only, v2 on all of them, also for writes and filters. `use_owner_tz=1` is `tz=owner` (`use_owner_tz` is rejected as an unknown parameter).
- v1 reads date/time values without an offset in server time, v2 in the user's timezone. Local values are platform time in both.
- An invalid `tz` returns 400 (v1: 422 or ignored). Filter values with an offset are converted correctly, and date/time values that are ambiguous because of daylight saving time are rejected instead of silently guessed.
- Invoice periods (`period`), serials and PDF dates follow the customer's billing timezone, and the first balance interval of a customer with a `1st_tz`/`create_tz` package starts at midnight in its timezone (v1: server time or UTC).

### Errors

Every error has the same JSON body:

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

- `tx` identifies the request in the server log (`/var/log/ngcp/rest-api.log`). Include it when you report a problem.
- `error` is the HTTP status text, `message` a human-readable text.
- `errorCode` is the machine-readable code of the error: `VALIDATION_FAILED` (invalid body), `INVALID_PARAMETER` (invalid path or query parameter), `INVALID_JSON` (the body is not JSON), `INVALID_JSON_PATCH` (malformed JSON Patch), `JSON_PATCH_CONFLICT` (the JSON Patch does not apply to the item), a specific code such as `RESELLER_ID_INVALID`, or otherwise the name of the status, such as `NOT_FOUND` or `FORBIDDEN`.
- `errors` lists the single failures, one entry per failed check, in request order. It is left out when there are none. By default at most 100 entries are returned; `message` then says how many there are.

The OpenAPI document (`swagger.json`, `swagger.yaml`) describes this body as the `ErrorResponse` schema with `ErrorEntry` entries; the `4XX` and `5XX` responses of every operation refer to it.

Branch on `errorCode` and on the `code` of the entries, never on `message`: the texts may change. The `code` values are the names of the failed checks (`isEnum`, `isNotEmpty`, `whitelistValidation` for a field that must not be sent, `containsNumber`), the JSON Patch error (`TEST_OPERATION_FAILED`) or a specific code.

An entry points to the failed value with `pointer`, a [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901) into the request body, or names the failed `parameter` of the path or query string:

| Request | Pointer |
| --- | --- |
| POST, PUT of one item | `/email`, nested `/rules/1/match_pattern` |
| Bulk POST (array) | `/<index>/email` |
| Bulk PUT, PATCH (keyed by id) | `/<id>/email` |
| PATCH, invalid value (422) | the field in the patched item, for example `/email` |
| PATCH, malformed or conflicting operation (400, 409) | the member of the operation in the patch document: `/0/op`, `/0/path`, `/0/value`; bulk `/<id>/0/path` |
| CSV import | `/<row>/email`, rows counted from 0 after the header |

Indexes count from 0: the item of a bulk POST (`/0` is the first item), the operation of a JSON Patch (`/0/op`), the id in a bulk DELETE id list and the CSV data row without the header.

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

A nested field is addressed by its full path, here the second embedded rule of a new rewrite rule set:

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

Checks against stored data, such as an unknown `reseller_id` or a name that exists already, return the same entries with the specific code as `code`. The pointer names the field, or the item as a whole (`/<index>`, `/<id>`, the empty pointer for a single item). Every failing item is listed with its own code; `errorCode` and `message` are those of the first entry.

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

Ids of a bulk PUT, PATCH or DELETE that do not exist or are not visible to you return 422 `ENTRY_NOT_FOUND` with one entry per id: `/<id>` in a PUT or PATCH body, `/<index>` in a DELETE id list. An item addressed by its id in the path returns 404.

400 means the request can't be interpreted (malformed JSON or JSON Patch, invalid parameter), 409 that a well-formed JSON Patch does not apply to the current item (failed `test`, path that does not exist), 422 that well-formed content is not valid.

| Code | Typical cause |
| --- | --- |
| 400 | Malformed JSON or JSON Patch, unknown or invalid parameter. |
| 401 | Missing or wrong credentials. |
| 403 | Not allowed for your role, read-only user, password expired, login banned, missing or invalid TOTP. |
| 404 | The item does not exist or is not visible to you. |
| 409 | The JSON Patch does not apply to the item. |
| 415 | No `Content-Type` and the body is not JSON. |
| 422 | Validation failed, duplicate value, field cannot be expanded. |
| 423 | The item is still in use, for example a contact bound to a contract. |
| 500, 503 | Server-side problem. Report it with the `tx`. |

### Journaling

Changes made through the API are journaled. `GET /<resource>/{id}/journal` lists the changes of an item: who made them, when, the operation and the resulting data. `GET /journals` searches the journal of all resources.

import {Type} from '@nestjs/common'
import {
    OpenAPIObject,
    OperationObject,
    ParameterObject,
    ReferenceObject,
    SchemaObject,
} from '@nestjs/swagger'

import {paginatedSchema} from '~/decorators/api-paginated-response.decorator'
import {SEARCH_QUERY_ORDER_KEY, SearchQueryParam, searchQueryParams} from '~/decorators/api-search-query.decorator'
import {RuntimeLazyFieldsOptions, lazyFields, runtimeLazyFieldsOptions} from '~/decorators/lazy.decorator'
import {singletonParentField} from '~/decorators/singleton-resource.decorator'
import {inlineMaxHardLimit, inlineMaxItems} from '~/helpers/lazy-field.helper'
import {SearchLogic} from '~/helpers/search-logic.helper'
import {responseSchemaName, schemaName} from '~/helpers/swagger-expand.helper'
import {LazyFieldRoute} from '~/interceptors/lazy-field.interceptor'

const LINK_SCHEMA = 'LazyFieldLink'
// the name of the keys of a schema with runtime lazy fields (`additionalProperties`), for the schema table and the pdf
export const RUNTIME_KEY_EXTENSION = 'x-ngcp-key'
const LINK_REF: ReferenceObject = {$ref: `#/components/schemas/${LINK_SCHEMA}`}
const FIELD_PATH_SUFFIX = '/@{field}'
// the GET route of an item, ending with its id (`/api/ncos/sets/{id}`, `/api/domains/{domainId}/preferences` is
// the item of a singleton resource, its lazy fields are runtime ones)
const ITEM_PATH = /\}$/
// `/<item>s/{id}/@{field}` of the `<item>/@:field` routes
const ITEM_FIELD_PATH = /\/([a-z]+)s\/\{id\}\/@\{field\}$/
// without a search DTO the field's collection takes no filters and no order_by
const PAGING_PARAMS = [
    'page',
    'rows',
]

const LINK_SCHEMA_OBJECT: SchemaObject = {
    type: 'object',
    description: 'A lazy field that is not inlined: the url of its collection (`GET <item>/@<field>`)',
    required: [
        'type',
        'url',
        'total_count',
    ],
    properties: {
        type: {type: 'string', enum: ['link'], description: 'Always `link`'},
        url: {type: 'string', description: 'Url of the field\'s collection', example: '/api/v2/<item>/@<field>'},
        total_count: {type: 'number', description: 'Number of items of the field'},
    },
}

function schemaType(type: unknown): string {
    if (type === Number)
        return 'number'
    if (type === Boolean)
        return 'boolean'
    return typeof type == 'string' ? type : 'string'
}

function queryParameter(param: SearchQueryParam): ParameterObject {
    const schema: SchemaObject = {type: schemaType(param.type)}
    if (param.enum)
        schema.enum = Array.isArray(param.enum) ? param.enum : Object.values(param.enum)
    if (param.default !== undefined)
        schema.default = param.default
    return {
        name: param.name,
        in: 'query',
        required: false,
        description: param.description,
        schema,
        [SEARCH_QUERY_ORDER_KEY]: param[SEARCH_QUERY_ORDER_KEY],
    } as ParameterObject
}

// the filters without an explicit type get the one of their search DTO property, as on the other GET routes
function searchParameters(search?: Type<unknown>): ParameterObject[] {
    if (!search)
        return searchQueryParams(SearchLogic).filter(param => PAGING_PARAMS.includes(param.name)).map(queryParameter)
    return searchQueryParams(SearchLogic, search).map(param => queryParameter({
        ...param,
        type: param.type ?? Reflect.getMetadata('design:type', search.prototype, param.name),
    }))
}

/**
 * Data schema of a lazy field's collection items: the item schema, scalars as `{value: x}`
 */
function itemSchema(property: SchemaObject): SchemaObject | ReferenceObject {
    const items = property.items ?? {}
    if ('$ref' in items)
        return items
    return {type: 'object', required: ['value'], properties: {value: items}}
}

// the path parameters of the route without `field`
function routeParameters(route: OperationObject): OperationObject['parameters'] {
    return (route.parameters ?? []).filter(param => '$ref' in param || param.name != 'field')
}

function fieldOperation(route: OperationObject, itemParam: string | undefined, field: string, property: SchemaObject,
    search?: Type<unknown>): OperationObject {
    const pathParams = routeParameters(route)
        .map(param => !itemParam || '$ref' in param || param.in != 'path' || param.name != 'id' ? param : {...param, name: itemParam})
    return {
        ...route,
        operationId: `${route.operationId}_${field}`,
        description: `\`${field}\` of the item as a collection: the \`url\` of the field's link. See "Lazy fields" `
            + 'in Concepts.',
        parameters: [...pathParams, ...searchParameters(search)],
        responses: {
            200: {
                description: '',
                content: {
                    'application/json': {
                        schema: paginatedSchema(itemSchema(property)),
                    },
                },
            },
        },
    }
}

/**
 * The one operation of the `<item>/@:field` route of runtime lazy fields: `@{<key>}`, the field names are documented
 * where the client finds them (`options.fields`). With object fields it returns their object too, as JSON or as is.
 * @param object schema of the object fields' response
 */
function runtimeFieldOperation(route: OperationObject, options: RuntimeLazyFieldsOptions, object?: ReferenceObject): OperationObject {
    const keyParam: ParameterObject = {
        name: options.key,
        in: 'path',
        required: true,
        description: `Name of the field, one of ${options.fields}${object ? ', or an object field' : ''}`,
        schema: {type: 'string'},
    }
    const value: SchemaObject = {oneOf: [{type: 'string'}, {type: 'number'}]}
    const items = paginatedSchema({type: 'object', required: ['value'], properties: {value}})
    const content: Record<string, {schema: SchemaObject | ReferenceObject}> = object
        ? {
            'application/json': {schema: {oneOf: [items, object]}},
            'application/octet-stream': {schema: {type: 'string', format: 'binary'}},
        }
        : {'application/json': {schema: items}}
    return {
        ...route,
        description: 'A list field of the item as a collection, or a blob field as an object. See "Lazy fields" in '
            + 'Concepts.',
        parameters: [...routeParameters(route), keyParam, ...searchParameters(options.search)],
        responses: {
            200: {
                description: object
                    ? 'The collection of a list field; a blob field as JSON, or as it is with `Accept` its content type or application/octet-stream'
                    : '',
                content,
            },
        },
    }
}

function schemaReference(schemas: Record<string, SchemaObject | ReferenceObject>, object: Type<unknown>, model: Type<unknown>): ReferenceObject {
    const name = schemaName(object)
    if (!schemas[name])
        throw new Error(`lazy: ${model.name}: no schema ${name} for its object fields, add @ApiExtraModels(${object.name}) to the controller`)
    return {$ref: `#/components/schemas/${name}`}
}

/**
 * Name of the item's `{id}` in its field operations, after the item like the parent ids of nested paths
 * (`/customers/{customerId}/phonebook`): `/subscribers/{subscriberId}/@alias_numbers`. Keeps it apart from the
 * `id` filter of the field's collection. Undefined for a collection not named `<item>s` (`/preferences-meta/{id}`),
 * which keeps `{id}`.
 */
function itemParamName(path: string): string | undefined {
    const item = ITEM_FIELD_PATH.exec(path)?.[1]
    return item ? `${item}Id` : undefined
}

/**
 * Replaces the `<item>/@:field` GET routes by one operation per lazy field (`.../{subscriberId}/@alias_numbers`),
 * with the paginated items and the filters of the field's source. Runtime lazy fields keep one operation,
 * `.../@{<key>}`. The item path of a singleton resource already names its parent
 * (`/domains/{domainId}/preferences`) and is kept. Runs before the expand documentation, which adds `expand` to them
 * where the item schema has expandable fields.
 */
export function addLazyFieldOperations(document: OpenAPIObject, routes: LazyFieldRoute[]): void {
    const schemas = document.components?.schemas ?? {}
    for (const path of Object.keys(document.paths).filter(path => path.endsWith(FIELD_PATH_SUFFIX))) {
        const route = document.paths[path].get
        const fieldRoute = routes.find(fieldRoute => fieldRoute.operationId == route?.operationId)
        if (!fieldRoute)
            throw new Error(`lazy: no lazy field route for ${path}`)
        delete document.paths[path]
        const options = runtimeLazyFieldsOptions(fieldRoute.model)
        if (options) {
            const object = options.object ? schemaReference(schemas, options.object, fieldRoute.model) : undefined
            document.paths[path.replace(FIELD_PATH_SUFFIX, `/@{${options.key}}`)] = {get: runtimeFieldOperation(route, options, object)}
            continue
        }
        const properties = (schemas[schemaName(fieldRoute.model)] as SchemaObject).properties
        const itemParam = singletonParentField(fieldRoute.model) ? undefined : itemParamName(path)
        const itemPath = itemParam
            ? path.replace(`/{id}${FIELD_PATH_SUFFIX}`, `/{${itemParam}}`)
            : path.slice(0, -FIELD_PATH_SUFFIX.length)
        for (const lazy of lazyFields(fieldRoute.model)) {
            const operation = fieldOperation(route, itemParam, lazy.field, properties[lazy.field] as SchemaObject,
                fieldRoute.sources[lazy.field].search)
            document.paths[`${itemPath}/@${lazy.field}`] = {get: operation}
        }
    }
}

/**
 * @param list the lazy fields of the response as code (a, b), or for runtime lazy fields where the client finds them
 */
function inlineParameter(list: string): ParameterObject {
    return {
        name: 'inline',
        in: 'query',
        required: false,
        description: `Lazy fields to return as data instead of a link, comma separated: ${list}. \`all\` inlines `
            + `every lazy field, \`auto\` each one with at most ${inlineMaxItems()} items, in page order while the `
            + `response holds at most ${inlineMaxHardLimit()} inlined items, and returns the others as links. Named `
            + 'fields and `all` above either limit are rejected. See "Lazy fields" in Concepts.',
        schema: {type: 'string'},
    }
}

/**
 * Documents lazy fields: the properties of the response schemas become `oneOf` the link and the data, schemas of
 * runtime lazy fields get `additionalProperties`, and the GET operations returning them take `inline`. Runs after
 * the expand documentation, which reads the data schemas.
 * @param models response DTO classes of all routes
 */
export function addLazyFieldDocumentation(document: OpenAPIObject, models: Iterable<Type<unknown>>): void {
    const schemas = document.components?.schemas ?? {}
    schemas[LINK_SCHEMA] = LINK_SCHEMA_OBJECT
    const link = LINK_REF
    // the lazy fields for the `inline` description by schema name
    const inlineFields = new Map<string, string>()
    for (const model of models) {
        const name = schemaName(model)
        const schema = schemas[name] as SchemaObject | undefined
        const options = runtimeLazyFieldsOptions(model)
        if (schema && options) {
            // single values, inlined lists, links and the references of the object fields
            schema.additionalProperties = {
                description: `Values by ${options.key}, lazy fields as links unless inlined`,
                oneOf: [
                    {type: 'string'},
                    {type: 'number'},
                    {type: 'boolean'},
                    {type: 'array', items: {oneOf: [{type: 'string'}, {type: 'number'}]}},
                    link,
                    ...options.reference ? [schemaReference(schemas, options.reference, model)] : [],
                ],
            }
            schema[RUNTIME_KEY_EXTENSION] = options.key
            if (options.example)
                schema.example = options.example
            inlineFields.set(name, options.fields)
            continue
        }
        const fields = lazyFields(model)
        if (!schema?.properties || !fields.length)
            continue
        for (const lazy of fields) {
            const {description, ...data} = schema.properties[lazy.field] as SchemaObject
            schema.properties[lazy.field] = {description, oneOf: [link, data]}
        }
        inlineFields.set(name, fields.map(lazy => lazy.field).sort().map(field => `\`${field}\``).join(', '))
    }
    for (const [path, pathItem] of Object.entries(document.paths)) {
        const name = pathItem.get ? responseSchemaName(pathItem.get) : undefined
        const fields = inlineFields.get(name)
        if (!fields)
            continue
        pathItem.get.parameters = [...pathItem.get.parameters ?? [], inlineParameter(fields)]
        if (ITEM_PATH.test(path))
            addLinkExamples(schemas[name] as SchemaObject, path)
    }
}

/**
 * The link of each lazy field as example, with the url of an item of the item GET route (`/api/v2/ncos/sets/1/@levels`,
 * the item's id example if it has one; the paths have the prefix of the server)
 */
function addLinkExamples(schema: SchemaObject, itemPath: string): void {
    const id = (schema.properties?.id as SchemaObject | undefined)?.example ?? 1
    const url = itemPath.replace(/\{[^}]+\}$/, String(id)).replace(/\{[^}]+\}/g, '1')
    for (const [field, property] of Object.entries(schema.properties ?? {})) {
        if ('oneOf' in property && property.oneOf?.[0] == LINK_REF)
            property.example = {type: 'link', url: `${url}/@${field}`, total_count: 2}
    }
}

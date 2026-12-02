import {ApiProperty, ApiPropertyOptional, OpenAPIObject, ParameterObject, ResponseObject, ResponsesObject, SchemaObject} from '@nestjs/swagger'

import {RUNTIME_KEY_EXTENSION, addLazyFieldDocumentation, addLazyFieldOperations} from './swagger-lazy-field.helper'

import {RuntimeLazyFields} from '~/decorators/lazy.decorator'
import {SingletonResource} from '~/decorators/singleton-resource.decorator'
import {memoryFieldSource} from '~/helpers/lazy-field.helper'
import {LazyFieldRoute} from '~/interceptors/lazy-field.interceptor'

class ValueSearchDto {
    @ApiPropertyOptional({description: 'Value of the entry'})
        value: string
}

class ThingDto {
    @ApiProperty()
        id: number
    @ApiProperty({type: [String]})
        tags: string[]
}

@RuntimeLazyFields({key: 'attribute', search: ValueSearchDto, fields: 'the list attributes of the level'})
@SingletonResource('domain_id')
class PreferencesDto {
    @ApiProperty()
        domain_id: number
}

class BlobReferenceDto {
    @ApiProperty({enum: ['blob']})
        type: 'blob'
}

@RuntimeLazyFields({key: 'attribute', fields: 'the attributes', reference: BlobReferenceDto, example: {server_id: 1, sst_enable: 'yes'}})
class ServerPreferencesDto {
    @ApiProperty()
        server_id: number
}

const THING_FIELD_PATH = '/api/things/{id}/@{field}'
const PREFERENCES_PATH = '/api/domains/{domainId}/preferences'

const pathParam = (name: string): ParameterObject => ({name, in: 'path', required: true, schema: {type: 'string'}})
const ok = (name: string): ResponsesObject =>
    ({200: {description: '', content: {'application/json': {schema: {$ref: `#/components/schemas/${name}`}}}}})

function openApiDocument(): OpenAPIObject {
    return {
        openapi: '3.0.0',
        info: {title: 'test', version: '1'},
        paths: {
            '/api/things/{id}': {get: {operationId: 'ThingController_read', parameters: [pathParam('id')], responses: ok('ThingDto')}},
            [THING_FIELD_PATH]: {get: {operationId: 'ThingController_readField', parameters: [pathParam('id'), pathParam('field')], responses: {}}},
            [PREFERENCES_PATH]: {get: {operationId: 'PreferencesController_read', parameters: [pathParam('domainId')], responses: ok('PreferencesDto')}},
            [`${PREFERENCES_PATH}/@{field}`]: {
                get: {operationId: 'PreferencesController_readField', parameters: [pathParam('domainId'), pathParam('field')], responses: {}},
            },
        },
        components: {
            schemas: {
                ThingDto: {
                    type: 'object',
                    properties: {
                        id: {type: 'number'},
                        tags: {type: 'array', items: {type: 'string'}, description: 'Tags of the thing'},
                    },
                },
                PreferencesDto: {type: 'object', properties: {domain_id: {type: 'number'}}},
                ServerPreferencesDto: {type: 'object', properties: {server_id: {type: 'number'}}},
                BlobReferenceDto: {type: 'object', properties: {type: {type: 'string', enum: ['blob']}}},
            },
        },
    }
}

const routes: LazyFieldRoute[] = [
    {operationId: 'ThingController_readField', model: ThingDto, sources: {tags: memoryFieldSource('tags', () => undefined)}},
    {operationId: 'PreferencesController_readField', model: PreferencesDto, sources: {}},
]

const parameterNames = (parameters: unknown[]): string[] => (parameters as ParameterObject[]).map(param => param.name)

describe('swagger lazy fields', () => {
    describe('addLazyFieldOperations', () => {
        let document: OpenAPIObject

        beforeEach(() => {
            document = openApiDocument()
            addLazyFieldOperations(document, routes)
        })

        it('documents runtime lazy fields as one @{<key>} operation with the search of the fields', () => {
            expect(document.paths).not.toHaveProperty([`${PREFERENCES_PATH}/@{field}`])
            const operation = document.paths[`${PREFERENCES_PATH}/@{attribute}`].get
            const names = parameterNames(operation.parameters)
            expect(names.slice(0, 2)).toEqual(['domainId', 'attribute'])
            expect(names).toEqual(expect.arrayContaining(['value', 'order_by', 'page', 'rows']))
            expect(operation.parameters[1]).toMatchObject({
                in: 'path',
                required: true,
                description: 'Name of the field, one of the list attributes of the level',
            })
            const schema = (operation.responses[200] as ResponseObject).content['application/json'].schema as SchemaObject
            expect((schema.properties.data as SchemaObject).items).toEqual(
                {type: 'object', required: ['value'], properties: {value: {oneOf: [{type: 'string'}, {type: 'number'}]}}},
            )
        })

        it('still splits static lazy fields into one operation per field', () => {
            expect(document.paths).not.toHaveProperty([THING_FIELD_PATH])
            const operation = document.paths['/api/things/{thingId}/@tags'].get
            expect(parameterNames(operation.parameters)).toEqual(['thingId', 'page', 'rows'])
            expect(operation.operationId).toEqual('ThingController_readField_tags')
        })
    })

    describe('addLazyFieldDocumentation', () => {
        let document: OpenAPIObject

        beforeEach(() => {
            document = openApiDocument()
            addLazyFieldDocumentation(document, [ThingDto, PreferencesDto, ServerPreferencesDto])
        })

        it('documents the values of runtime lazy fields as additionalProperties named by the key', () => {
            const schema = document.components.schemas.PreferencesDto as SchemaObject
            expect(schema[RUNTIME_KEY_EXTENSION]).toEqual('attribute')
            expect(schema.additionalProperties).toEqual({
                description: 'Values by attribute, lazy fields as links unless inlined',
                oneOf: [
                    {type: 'string'},
                    {type: 'number'},
                    {type: 'boolean'},
                    {type: 'array', items: {oneOf: [{type: 'string'}, {type: 'number'}]}},
                    {$ref: '#/components/schemas/LazyFieldLink'},
                ],
            })
            expect(schema.properties).toEqual({domain_id: {type: 'number'}})
        })

        it('gives each lazy field its link on an item of the item route as example', () => {
            const tags = (document.components.schemas.ThingDto as SchemaObject).properties.tags as SchemaObject
            expect(tags.example).toEqual({type: 'link', url: '/api/things/1/@tags', total_count: 2})
        })

        it('adds the reference of the object fields to the values and the example to the schema', () => {
            const schema = document.components.schemas.ServerPreferencesDto as SchemaObject
            expect((schema.additionalProperties as SchemaObject).oneOf.at(-1)).toEqual({$ref: '#/components/schemas/BlobReferenceDto'})
            expect(schema.example).toEqual({server_id: 1, sst_enable: 'yes'})
            expect((document.components.schemas.PreferencesDto as SchemaObject).example).toBeUndefined()
        })

        it('describes inline with where the client finds the runtime fields', () => {
            const inline = (path: string): ParameterObject =>
                (document.paths[path].get.parameters as ParameterObject[]).find(param => param.name == 'inline')
            expect(inline(PREFERENCES_PATH).description)
                .toMatch(/^Lazy fields to return as data instead of a link, comma separated: the list attributes of the level\. `all`/)
            expect(inline('/api/things/{id}').description).toMatch(/comma separated: `tags`\. `all`/)
        })
    })
})

import {SetMetadata, Type} from '@nestjs/common'
import {DECORATORS} from '@nestjs/swagger'

import {modelFields} from '~/decorators/expand.decorator'
import {modelClass} from '~/decorators/response-model.decorator'

const LAZY_FIELDS_KEY = 'lazy:fields'
const RUNTIME_LAZY_KEY = 'lazy:runtime'

enum LazyMode {
    Lazy = 'lazy',
    NotLazy = 'not-lazy',
}

/**
 * Top-level field of a response class rendered as a link to its `@<field>` collection unless inlined
 */
export interface LazyField {
    field: string
    isArray: boolean
    // class of the items (arrays) or of the object; undefined for scalars
    itemClass?: Type<unknown>
    // false for fields that are always links (blobs of runtime lazy fields)
    inlinable: boolean
}

interface SwaggerProperty {
    type?: unknown
    isArray?: boolean
}

function setFieldMode(prototype: object, field: string, mode: LazyMode): void {
    const own: Map<string, LazyMode> | undefined = Reflect.getOwnMetadata(LAZY_FIELDS_KEY, prototype)
    const fields = own ?? new Map(Reflect.getMetadata(LAZY_FIELDS_KEY, prototype) ?? [])
    fields.set(field, mode)
    if (!own)
        Reflect.defineMetadata(LAZY_FIELDS_KEY, fields, prototype)
}

function fieldDecorator(mode: LazyMode): PropertyDecorator {
    return (prototype: object, propertyKey: string | symbol): void =>
        setFieldMode(prototype, String(propertyKey), mode)
}

/**
 * An array field that is always returned inline (e.g. the `links` of a root index)
 */
export const NotLazy = (): PropertyDecorator => fieldDecorator(LazyMode.NotLazy)

/**
 * An object field that is lazy like the array fields: a link unless inlined, `@<field>` returns the object
 */
export const Lazy = (): PropertyDecorator => fieldDecorator(LazyMode.Lazy)

const lazyFieldsByModel = new WeakMap<Type<unknown>, LazyField[]>()

/**
 * Lazy fields of a response class: its documented array fields without @NotLazy(), plus the @Lazy() fields
 */
export function lazyFields(model: Type<unknown> | undefined): LazyField[] {
    if (!model)
        return []
    if (lazyFieldsByModel.has(model))
        return lazyFieldsByModel.get(model)
    const modes: Map<string, LazyMode> = Reflect.getMetadata(LAZY_FIELDS_KEY, model.prototype) ?? new Map()
    const fields: LazyField[] = []
    for (const field of modelFields(model)) {
        const property: SwaggerProperty = Reflect.getMetadata(DECORATORS.API_MODEL_PROPERTIES, model.prototype, field) ?? {}
        // design:type as well: the swagger CLI plugin of the build adds `isArray` to the metadata of array
        // fields documented without a type, tests run without it
        const isArray = property.isArray === true || property.type === 'array'
            || Reflect.getMetadata('design:type', model.prototype, field) === Array
        const mode = modes.get(field) ?? (isArray ? LazyMode.Lazy : undefined)
        if (mode == LazyMode.Lazy)
            fields.push({field, isArray, itemClass: modelClass(property.type), inlinable: true})
    }
    lazyFieldsByModel.set(model, fields)
    return fields
}

/**
 * Lazy field of a response class by name; undefined if the field is not lazy
 */
export function lazyField(model: Type<unknown> | undefined, field: string): LazyField | undefined {
    return lazyFields(model).find(lazy => lazy.field == field)
}

export interface RuntimeLazyFieldsOptions {
    // name of the field names in the docs: the `@{<key>}` path parameter, the `<key>` row of the schema table
    key: string
    // search DTO of the `@<field>` collection of every runtime field
    search?: new () => object
    // where the client finds the field names, completes the descriptions of `inline` and `@{<key>}`
    fields: string
    // response of `@<field>` for the object fields (never inlined), documented next to the collection of the lists
    object?: Type<unknown>
    // what the object fields are in the response, `{type, url, ...}` (lazyObject())
    reference?: Type<unknown>
    // example of a whole response object, for the docs (the fields are not known before runtime)
    example?: Record<string, unknown>
}

/**
 * A response class whose lazy fields are only known per object: each object registers its own
 * (setRuntimeLazyFields) in the constructor of the response DTO
 */
export const RuntimeLazyFields = (options: RuntimeLazyFieldsOptions): ClassDecorator =>
    SetMetadata(RUNTIME_LAZY_KEY, options)

export function runtimeLazyFieldsOptions(model: Type<unknown> | undefined): RuntimeLazyFieldsOptions | undefined {
    if (!model)
        return undefined
    const options: RuntimeLazyFieldsOptions | undefined = Reflect.getMetadata(RUNTIME_LAZY_KEY, model)
    return options
}

const runtimeFieldsByObject = new WeakMap<object, LazyField[]>()

export function setRuntimeLazyFields(object: object, fields: LazyField[]): void {
    runtimeFieldsByObject.set(object, fields)
}

/**
 * Lazy fields of a response object: the registered ones for a @RuntimeLazyFields() class, else the class's
 */
export function objectLazyFields(model: Type<unknown>, object: object): LazyField[] {
    if (runtimeLazyFieldsOptions(model))
        return runtimeFieldsByObject.get(object) ?? []
    return lazyFields(model)
}

/**
 * Items of a `<item>/@<field>` page as response objects: instances of the field's item class, scalars (and every
 * item of a runtime lazy field) as `{value: x}`
 */
export function lazyFieldItems(model: Type<unknown>, field: string, items: unknown[]): object[] {
    if (runtimeLazyFieldsOptions(model))
        return items.map(item => ({value: item}))
    const itemClass = lazyField(model, field).itemClass as (new (item: unknown) => object) | undefined
    return items.map(item => itemClass ? new itemClass(item) : {value: item})
}

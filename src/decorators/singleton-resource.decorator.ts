import {SetMetadata, Type} from '@nestjs/common'

const SINGLETON_RESOURCE_KEY = 'singleton-resource:parent-field'

/**
 * A resource that exists once per parent (/<parent>/:<parent>Id/<child>), without an id of its own: its urls are
 * built from the parent id in parentField, the full collection /<parent>/<child> lists it for every parent
 */
export const SingletonResource = (parentField: string): ClassDecorator =>
    SetMetadata(SINGLETON_RESOURCE_KEY, parentField)

export function singletonParentField(model: Type<unknown> | undefined): string | undefined {
    if (!model)
        return undefined
    const parentField: string | undefined = Reflect.getMetadata(SINGLETON_RESOURCE_KEY, model)
    return parentField
}

/**
 * Url of a row of a singleton resource collection: `/api/v2/domains/preferences` and 5 give
 * `/api/v2/domains/5/preferences`
 */
export function singletonUrl(collectionPath: string, parentId: number | string): string {
    const path = collectionPath.replace(/\/+$/, '')
    const child = path.lastIndexOf('/')
    return `${path.slice(0, child)}/${parentId}${path.slice(child)}`
}

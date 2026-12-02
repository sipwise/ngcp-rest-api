import {internal} from '~/entities'
import {memoryFieldSource} from '~/helpers/lazy-field.helper'
import {PreferenceReference} from '~/helpers/preference.helper'
import {LazyFieldSources} from '~/interfaces/lazy-field-source.interface'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {
    PreferenceCondition,
    PreferenceOwner,
    PreferenceReferenceRow,
    PreferenceRepository,
    PreferenceScope,
    PreferenceWrite,
} from '~/preferences/interfaces/preference.repository'

export interface PreferenceMockRow {
    ownerId: number
    attribute: string
    value: string
}

export interface PreferenceMockBlob {
    ownerId: number
    attribute: string
    contentType: string
    data: Buffer
}

export class PreferenceMockRepository implements PreferenceRepository {
    readonly valueMaxLength = 128

    constructor(
        private readonly owners: PreferenceOwner[],
        private rows: PreferenceMockRow[],
        private blobs: PreferenceMockBlob[] = [],
        private readonly references: Partial<Record<PreferenceReference['target'], PreferenceReferenceRow[]>> = {},
    ) {
    }

    async readOwners(scope: PreferenceScope, _sr: ServiceRequest, _condition?: PreferenceCondition): Promise<[PreferenceOwner[], number]> {
        const owners = this.inScope(scope)
        return Promise.resolve([owners, owners.length])
    }

    async readOwnersByIds(ids: number[], scope: PreferenceScope): Promise<PreferenceOwner[]> {
        return Promise.resolve(this.inScope(scope).filter(owner => ids.includes(owner.id)))
    }

    async readSingleValues(owners: PreferenceOwner[], definitions: internal.PreferenceDefinition[]): Promise<Map<number, Map<string, string>>> {
        const values = new Map<number, Map<string, string>>()
        for (const owner of owners) {
            const ownerValues = new Map<string, string>()
            for (const definition of definitions) {
                const row = this.rows.find(row => row.ownerId == owner.id && row.attribute == definition.attribute)
                if (row)
                    ownerValues.set(definition.attribute, row.value)
            }
            values.set(owner.id, ownerValues)
        }
        return Promise.resolve(values)
    }

    listSources(_owners: PreferenceOwner[], definitions: internal.PreferenceDefinition[]): LazyFieldSources {
        const sources: LazyFieldSources = {}
        for (const definition of definitions) {
            const attribute = definition.attribute
            sources[attribute] = memoryFieldSource(attribute, id => ({
                [attribute]: this.rows.filter(row => row.ownerId == id && row.attribute == attribute).map(row => row.value),
            }))
        }
        return sources
    }

    async readBlobs(owners: PreferenceOwner[], definitions: internal.PreferenceDefinition[]): Promise<Map<number, Map<string, internal.PreferenceBlob>>> {
        const blobs = new Map<number, Map<string, internal.PreferenceBlob>>()
        for (const owner of owners) {
            const ownerBlobs = new Map<string, internal.PreferenceBlob>()
            for (const definition of definitions) {
                const blob = this.blobs.find(blob => blob.ownerId == owner.id && blob.attribute == definition.attribute)
                if (blob)
                    ownerBlobs.set(definition.attribute, Object.assign(new internal.PreferenceBlob(), {contentType: blob.contentType, size: blob.data.length}))
            }
            blobs.set(owner.id, ownerBlobs)
        }
        return Promise.resolve(blobs)
    }

    async readBlob(owner: PreferenceOwner, definition: internal.PreferenceDefinition): Promise<internal.PreferenceBlob | undefined> {
        const blob = this.blobs.find(blob => blob.ownerId == owner.id && blob.attribute == definition.attribute)
        if (!blob)
            return Promise.resolve<undefined>(undefined)
        const result = new internal.PreferenceBlob()
        result.contentType = blob.contentType
        result.size = blob.data.length
        result.data = blob.data
        return Promise.resolve(result)
    }

    async readReferences(target: PreferenceReference['target'], ids: number[]): Promise<PreferenceReferenceRow[]> {
        return Promise.resolve((this.references[target] ?? []).filter(row => ids.includes(row.id)))
    }

    async write(writes: PreferenceWrite[]): Promise<void> {
        for (const write of writes) {
            const ownerId = write.owner.id
            const others = (attribute: string) => (row: {ownerId: number, attribute: string}): boolean =>
                row.ownerId != ownerId || row.attribute != attribute
            for (const [attribute, value] of write.singles) {
                this.rows = this.rows.filter(others(attribute))
                if (value !== null)
                    this.rows.push({ownerId, attribute, value})
            }
            for (const [attribute, values] of write.lists) {
                this.rows = this.rows.filter(others(attribute))
                this.rows.push(...values.map(value => ({ownerId, attribute, value})))
            }
            for (const [attribute, blob] of write.blobs) {
                this.blobs = this.blobs.filter(others(attribute))
                if (blob)
                    this.blobs.push({ownerId, attribute, contentType: blob.contentType, data: blob.data})
            }
        }
        return Promise.resolve()
    }

    private inScope(scope: PreferenceScope): PreferenceOwner[] {
        return this.owners.filter(owner => scope.resellerId == undefined || owner.resellerId == scope.resellerId)
    }
}

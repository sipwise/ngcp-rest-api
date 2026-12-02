import {internal} from '~/entities'
import {PreferenceReference} from '~/helpers/preference.helper'
import {LazyFieldSources} from '~/interfaces/lazy-field-source.interface'
import {ServiceRequest} from '~/interfaces/service-request.interface'

export interface PreferenceOwner {
    // id of the owner in the API (billing subscriber, billing domain, contract, reseller, peer host)
    id: number
    // id the preference rows are keyed by (provisioning subscriber or domain, else the same as id)
    storageId: number
    // reseller of the owner for reference lookups, null for owners of no reseller (peering servers)
    resellerId: number | null
    // subscriber profile of subscribers, only their repositories set it
    profileId?: number | null
}

/**
 * The owners the caller may see, set by the service from the role. Empty for all owners.
 */
export interface PreferenceScope {
    resellerId?: number
    customerId?: number
    subscriberId?: number
}

/**
 * Owners with a preference set, optionally to one of the given values (`attribute`, `value`)
 */
export interface PreferenceCondition {
    definition: internal.PreferenceDefinition
    // values in their stored form
    exact: string[]
    // LIKE patterns, `*` replaced by `%`
    like: string[]
}

export interface PreferenceBlobWrite {
    contentType: string
    data: Buffer
}

/**
 * The attributes a write sets on one owner, in stored form. Attributes it doesn't name stay unchanged.
 */
export interface PreferenceWrite {
    owner: PreferenceOwner
    // null removes the value, references hold the id of the referenced resource
    singles: Map<string, string | null>
    // the whole list, an empty list removes all entries
    lists: Map<string, string[]>
    // null removes the blob
    blobs: Map<string, PreferenceBlobWrite | null>
}

/**
 * A resource a preference may refer to, with the fields that limit who may use it
 */
export interface PreferenceReferenceRow {
    id: number
    resellerId: number | null
    // sound sets only
    contractId?: number | null
    exposeToCustomer?: boolean
}

export interface PreferenceRepository {
    // size of the value column, the longest string value
    readonly valueMaxLength: number

    readOwners(scope: PreferenceScope, sr: ServiceRequest, condition?: PreferenceCondition): Promise<[PreferenceOwner[], number]>

    readOwnersByIds(ids: number[], scope: PreferenceScope): Promise<PreferenceOwner[]>

    // stored value by owner id and single-value attribute, references as the id of the referenced resource
    readSingleValues(owners: PreferenceOwner[], definitions: internal.PreferenceDefinition[]): Promise<Map<number, Map<string, string>>>

    // sources of the list attributes for one request, by attribute
    listSources(owners: PreferenceOwner[], definitions: internal.PreferenceDefinition[]): LazyFieldSources

    // blobs by owner id and attribute, without their data
    readBlobs(owners: PreferenceOwner[], definitions: internal.PreferenceDefinition[]): Promise<Map<number, Map<string, internal.PreferenceBlob>>>

    // one blob with its data, undefined if not set
    readBlob(owner: PreferenceOwner, definition: internal.PreferenceDefinition): Promise<internal.PreferenceBlob | undefined>

    readReferences(target: PreferenceReference['target'], ids: number[]): Promise<PreferenceReferenceRow[]>

    // the rows of every attribute the writes name, diffed against the stored ones and written set-based
    write(writes: PreferenceWrite[]): Promise<void>
}

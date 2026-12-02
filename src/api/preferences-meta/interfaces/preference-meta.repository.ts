import {internal} from '~/entities'
import {LazyFieldSource} from '~/interfaces/lazy-field-source.interface'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {PreferenceLevel, PreferenceOwnerLevel} from '~/preferences/preference-level'

/**
 * Preferences the caller may read: those of any of the levels, exposed to the customer or the subscriber for
 * subscriber roles
 */
export interface PreferenceMetaFilter {
    levels: PreferenceLevel[]
    exposedTo?: 'customer' | 'subscriber'
}

export interface PreferenceMetaRepository {
    readAll(filter: PreferenceMetaFilter, sr: ServiceRequest): Promise<[internal.PreferenceDefinition[], number]>

    readById(id: number, filter: PreferenceMetaFilter): Promise<internal.PreferenceDefinition | undefined>

    // every preference of the level that can be stored, with the enum values of the level
    readAllUnpaged(filter: PreferenceMetaFilter, level: PreferenceOwnerLevel): Promise<internal.PreferenceDefinition[]>

    // enum values of the preferences, of the levels or of all
    enumValueSource(levels?: PreferenceLevel[]): LazyFieldSource
}

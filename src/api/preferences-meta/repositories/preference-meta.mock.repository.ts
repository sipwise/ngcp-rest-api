import {PreferenceMetaFilter, PreferenceMetaRepository} from '~/api/preferences-meta/interfaces/preference-meta.repository'
import {internal} from '~/entities'
import {PreferenceDataType, PreferenceLevels} from '~/entities/internal/preference-definition.internal.entity'
import {memoryFieldSource} from '~/helpers/lazy-field.helper'
import {preferenceDefaultValue} from '~/helpers/preference.helper'
import {LazyFieldSource} from '~/interfaces/lazy-field-source.interface'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {PreferenceLevel, PreferenceOwnerLevel} from '~/preferences/preference-level'

const levelKeys: Record<PreferenceLevel, keyof PreferenceLevels> = {
    subscriber: 'subscriber',
    subscriber_profile: 'subscriberProfile',
    customer: 'customer',
    customer_location: 'customerLocation',
    domain: 'domain',
    reseller: 'reseller',
    peering_server: 'peeringServer',
    pbx_device_model: 'pbxDeviceModel',
    pbx_device_profile: 'pbxDeviceProfile',
    pbx_field_device: 'pbxFieldDevice',
}

function levels(...names: (keyof PreferenceLevels)[]): PreferenceLevels {
    return {
        subscriber: names.includes('subscriber'),
        subscriberProfile: names.includes('subscriberProfile'),
        customer: names.includes('customer'),
        customerLocation: names.includes('customerLocation'),
        domain: names.includes('domain'),
        reseller: names.includes('reseller'),
        peeringServer: names.includes('peeringServer'),
        pbxDeviceModel: names.includes('pbxDeviceModel'),
        pbxDeviceProfile: names.includes('pbxDeviceProfile'),
        pbxFieldDevice: names.includes('pbxFieldDevice'),
    }
}

function enumValue(
    id: number,
    preferenceId: number,
    value: string | null,
    valueLevels: PreferenceLevels,
): internal.PreferenceEnumValue {
    return Object.assign(new internal.PreferenceEnumValue(), {
        id,
        preferenceId,
        label: `${value}`,
        value,
        levels: valueLevels,
        isDefault: false,
    })
}

function definition(
    id: number,
    attribute: string,
    dataType: PreferenceDataType,
    fields: Partial<internal.PreferenceDefinition>,
): internal.PreferenceDefinition {
    const definition = Object.assign(new internal.PreferenceDefinition(), {
        id,
        attribute,
        dataType,
        multiValue: false,
        readOnly: false,
        label: attribute,
        description: null,
        group: 'Test',
        reference: false,
        exposeToCustomer: false,
        exposeToSubscriber: false,
        ...fields,
    })
    definition.defaultValue = preferenceDefaultValue(definition)
    return definition
}

export class PreferenceMetaMockRepository implements PreferenceMetaRepository {
    private readonly definitions: internal.PreferenceDefinition[] = [
        definition(1, 'display_name', PreferenceDataType.String, {
            levels: levels('subscriber', 'domain'),
            exposeToCustomer: true,
            exposeToSubscriber: true,
        }),
        definition(2, 'concurrent_max', PreferenceDataType.Int, {
            levels: levels('subscriber', 'customer', 'domain'),
            exposeToCustomer: true,
        }),
        definition(3, 'nat_sipping', PreferenceDataType.Enum, {levels: levels('subscriber', 'domain'), enumValues: [
            enumValue(1, 3, null, levels('subscriber')),
            enumValue(2, 3, 'yes', levels('domain')),
            enumValue(3, 3, 'no', levels('subscriber', 'domain')),
        ]}),
        definition(4, 'rerouting_codes', PreferenceDataType.Int, {levels: levels('domain'), multiValue: true}),
        definition(5, 'allowed_ips', PreferenceDataType.String, {levels: levels('subscriber', 'domain'), multiValue: true}),
        definition(6, 'ignore_allowed_ips', PreferenceDataType.Boolean, {levels: levels('subscriber', 'domain')}),
        definition(7, 'peer_only', PreferenceDataType.String, {levels: levels('peeringServer')}),
        definition(8, 'emergency_provider_info', PreferenceDataType.Blob, {levels: levels('domain')}),
        definition(9, 'ncos', PreferenceDataType.Int, {levels: levels('domain'), reference: true}),
        definition(10, 'fixed_value', PreferenceDataType.String, {levels: levels('domain'), readOnly: true}),
        definition(11, 'cli', PreferenceDataType.String, {levels: levels('subscriber'), exposeToCustomer: true}),
        definition(12, 'voicemail_echo_number', PreferenceDataType.String, {levels: levels('subscriber'), exposeToCustomer: true}),
        definition(13, 'sound_set', PreferenceDataType.Int, {
            levels: levels('subscriber'),
            reference: true,
            exposeToCustomer: true,
            exposeToSubscriber: true,
        }),
    ]

    async readAll(filter: PreferenceMetaFilter, sr: ServiceRequest): Promise<[internal.PreferenceDefinition[], number]> {
        const levels = sr.query.level?.toString().split(',') as PreferenceLevel[]
        const definitions = this.filtered(filter)
            .filter(definition => !levels || levels.some(level => definition.levels[levelKeys[level]]))
        return Promise.resolve([definitions, definitions.length])
    }

    async readById(id: number, filter: PreferenceMetaFilter): Promise<internal.PreferenceDefinition | undefined> {
        return Promise.resolve(this.filtered(filter).find(definition => definition.id == id))
    }

    async readAllUnpaged(filter: PreferenceMetaFilter, level: PreferenceOwnerLevel): Promise<internal.PreferenceDefinition[]> {
        return Promise.resolve(this.filtered(filter).map(definition => Object.assign(new internal.PreferenceDefinition(), definition, {
            enumValues: definition.enumValues?.filter(value => value.levels[levelKeys[level]]),
        })))
    }

    enumValueSource(levels?: PreferenceLevel[]): LazyFieldSource {
        return memoryFieldSource('enumValues', id => {
            const found = this.definitions.find(definition => definition.id == id)
            const values = found?.enumValues?.filter(value => !levels || levels.some(level => value.levels[levelKeys[level]]))
            return {enumValues: values}
        })
    }

    private filtered(filter: PreferenceMetaFilter): internal.PreferenceDefinition[] {
        return this.definitions.filter(definition =>
            filter.levels.some(level => definition.levels[levelKeys[level]])
            && (filter.exposedTo != 'customer' || definition.exposeToCustomer)
            && (filter.exposedTo != 'subscriber' || definition.exposeToSubscriber))
    }
}

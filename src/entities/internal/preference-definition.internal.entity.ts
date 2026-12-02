import {LazyCounts} from '~/interfaces/lazy-field-source.interface'

export enum PreferenceDataType {
    Boolean = 'boolean',
    Int = 'int',
    String = 'string',
    Enum = 'enum',
    Blob = 'blob',
}

export interface PreferenceLevels {
    subscriber: boolean
    subscriberProfile: boolean
    customer: boolean
    customerLocation: boolean
    domain: boolean
    reseller: boolean
    peeringServer: boolean
    pbxDeviceModel: boolean
    pbxDeviceProfile: boolean
    pbxFieldDevice: boolean
}

export class PreferenceEnumValue {
    id: number
    preferenceId: number
    label: string
    value: string | null
    levels: PreferenceLevels
    isDefault: boolean
}

export class PreferenceDefinition {
    id: number
    attribute: string
    levels: PreferenceLevels
    multiValue: boolean
    dataType: PreferenceDataType
    readOnly: boolean
    label: string
    description: string | null
    group: string
    reference: boolean
    exposeToCustomer: boolean
    exposeToSubscriber: boolean
    defaultValue: boolean | number | string | null
    // the catalogue's lazy field, the level reads fill it with the level's values
    enumValues?: PreferenceEnumValue[]
    lazyCounts?: LazyCounts
}

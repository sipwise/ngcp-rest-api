export enum PreferenceLevel {
    Subscriber = 'subscriber',
    SubscriberProfile = 'subscriber_profile',
    Customer = 'customer',
    CustomerLocation = 'customer_location',
    Domain = 'domain',
    Reseller = 'reseller',
    PeeringServer = 'peering_server',
    PbxDeviceModel = 'pbx_device_model',
    PbxDeviceProfile = 'pbx_device_profile',
    PbxFieldDevice = 'pbx_field_device',
}

// the levels with preferences routes
export type PreferenceOwnerLevel =
    | PreferenceLevel.Subscriber
    | PreferenceLevel.Customer
    | PreferenceLevel.Domain
    | PreferenceLevel.Reseller
    | PreferenceLevel.PeeringServer

// voip_preferences / voip_preferences_enum column of each level
export const PREFERENCE_LEVEL_FLAGS: Record<PreferenceLevel, string> = {
    subscriber: 'usr_pref',
    subscriber_profile: 'prof_pref',
    customer: 'contract_pref',
    customer_location: 'contract_location_pref',
    domain: 'dom_pref',
    reseller: 'reseller_pref',
    peering_server: 'peer_pref',
    pbx_device_model: 'dev_pref',
    pbx_device_profile: 'devprof_pref',
    pbx_field_device: 'fielddev_pref',
}

// owner key of the preferences of each level, reserved: no attribute of the level may have this name
export const PREFERENCE_LEVEL_OWNER_KEYS: Record<PreferenceOwnerLevel, string> = {
    subscriber: 'subscriber_id',
    customer: 'customer_id',
    domain: 'domain_id',
    reseller: 'reseller_id',
    peering_server: 'server_id',
}

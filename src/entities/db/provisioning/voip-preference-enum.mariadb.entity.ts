import {BaseEntity, Column, Entity, PrimaryGeneratedColumn} from 'typeorm'

import {internal} from '~/entities'

@Entity({
    name: 'voip_preferences_enum',
    database: 'provisioning',
})
export class VoipPreferenceEnum extends BaseEntity {

    @PrimaryGeneratedColumn()
        id!: number

    @Column({
        type: 'int',
        unsigned: true,
        nullable: true,
    })
        preference_id?: number

    @Column({
        type: 'varchar',
        length: 128,
        nullable: true,
    })
        label?: string

    @Column({
        type: 'varchar',
        length: 128,
        nullable: true,
    })
        value?: string

    @Column({
        type: 'boolean',
        nullable: true,
    })
        usr_pref?: boolean

    @Column({
        type: 'boolean',
        nullable: true,
    })
        prof_pref?: boolean

    @Column({
        type: 'boolean',
        nullable: true,
    })
        dom_pref?: boolean

    @Column({
        type: 'boolean',
        nullable: true,
    })
        peer_pref?: boolean

    @Column({
        type: 'boolean',
        nullable: true,
    })
        contract_pref?: boolean

    @Column({
        type: 'boolean',
        nullable: false,
        default: false,
    })
        contract_location_pref!: boolean

    @Column({
        type: 'boolean',
        nullable: false,
        default: false,
    })
        dev_pref!: boolean

    @Column({
        type: 'boolean',
        nullable: false,
        default: false,
    })
        devprof_pref!: boolean

    @Column({
        type: 'boolean',
        nullable: false,
        default: false,
    })
        fielddev_pref!: boolean

    @Column({
        type: 'boolean',
        nullable: true,
    })
        default_val?: boolean

    @Column({
        type: 'boolean',
        nullable: true,
    })
        reseller_pref?: boolean

    toInternal(): internal.PreferenceEnumValue {
        const entity = new internal.PreferenceEnumValue()
        entity.id = this.id
        entity.preferenceId = this.preference_id
        entity.label = this.label
        entity.value = this.value ?? null
        entity.levels = {
            subscriber: this.usr_pref ?? false,
            subscriberProfile: this.prof_pref ?? false,
            customer: this.contract_pref ?? false,
            customerLocation: this.contract_location_pref,
            domain: this.dom_pref ?? false,
            reseller: this.reseller_pref ?? false,
            peeringServer: this.peer_pref ?? false,
            pbxDeviceModel: this.dev_pref,
            pbxDeviceProfile: this.devprof_pref,
            pbxFieldDevice: this.fielddev_pref,
        }
        entity.isDefault = this.default_val ?? false
        return entity
    }
}

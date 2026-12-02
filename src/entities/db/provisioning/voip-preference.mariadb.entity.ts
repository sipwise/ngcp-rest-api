import {BaseEntity, Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn} from 'typeorm'

import {VoipContractPreference} from './voip-contract-preference.mariadb.entity'
import {VoipDomPreference} from './voip-dom-preference.mariadb.entity'
import {VoipPreferenceGroup} from './voip-preference-group.mariadb.entity'
import {VoipProfPreference} from './voip-prof-preference.mariadb.entity'
import {VoipUsrPreference} from './voip-usr-preference.mariadb.entity'

import {internal} from '~/entities'
import {PreferenceDataType} from '~/entities/internal/preference-definition.internal.entity'

@Entity({
    name: 'voip_preferences',
    database: 'provisioning',
})
export class VoipPreference extends BaseEntity {

    @PrimaryGeneratedColumn()
        id!: number

    @Column({
        type: 'int',
        unsigned: true,
        nullable: false,
    })
        voip_preference_groups_id!: number

    @Column({
        type: 'varchar',
        nullable: false,
    })
        attribute!: string

    @Column({
        type: 'varchar',
        length: 255,
        nullable: false,
    })
        label!: string

    @Column({
        type: 'int',
        nullable: false,
        default: 0,
    })
        type!: number

    @Column({
        type: 'int',
        unsigned: true,
        nullable: false,
    })
        max_occur!: number

    @Column({
        type: 'boolean',
        nullable: false,
        default: false,
    })
        usr_pref!: boolean

    @Column({
        type: 'boolean',
        nullable: false,
        default: false,
    })
        prof_pref!: boolean

    @Column({
        type: 'boolean',
        nullable: false,
        default: false,
    })
        dom_pref!: boolean

    @Column({
        type: 'boolean',
        nullable: false,
        default: false,
    })
        peer_pref!: boolean

    @Column({
        type: 'boolean',
        nullable: false,
        default: false,
    })
        contract_pref!: boolean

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
        type: 'timestamp',
        nullable: false,
        default: () => 'CURRENT_TIMESTAMP',
        onUpdate: 'CURRENT_TIMESTAMP',
    })
        modify_timestamp!: Date

    @Column({
        type: 'int',
        nullable: false,
        default: 0,
    })
        internal!: number

    @Column({
        type: 'boolean',
        nullable: false,
        default: false,
    })
        expose_to_customer!: boolean

    @Column({
        type: 'enum',
        enum: PreferenceDataType,
        nullable: true,
    })
        data_type?: PreferenceDataType

    @Column({
        type: 'boolean',
        nullable: false,
        default: false,
    })
        read_only!: boolean

    @Column({
        type: 'text',
        nullable: true,
    })
        description?: string

    @Column({
        type: 'boolean',
        nullable: false,
        default: false,
    })
        dynamic!: boolean

    @Column({
        type: 'boolean',
        nullable: false,
        default: false,
    })
        reseller_pref!: boolean

    @Column({
        type: 'boolean',
        nullable: false,
        default: false,
    })
        expose_to_subscriber!: boolean

    @OneToMany(() => VoipContractPreference, voipContractPreference => voipContractPreference.attribute_id)
        voipContractPreference!: VoipContractPreference

    @OneToMany(() => VoipDomPreference, voipDomPreference => voipDomPreference.attribute_id)
        voipDomPreference!: VoipDomPreference

    @OneToMany(() => VoipProfPreference, voipProfPreference => voipProfPreference.attribute_id)
        voipProfPreference!: VoipProfPreference

    @OneToMany(() => VoipUsrPreference, voipUsrPreference => voipUsrPreference.attribute_id)
        voipUsrPreference!: VoipUsrPreference

    @ManyToOne(() => VoipPreferenceGroup)
    @JoinColumn({name: 'voip_preference_groups_id'})
        group!: VoipPreferenceGroup

    toInternal(): internal.PreferenceDefinition {
        const entity = new internal.PreferenceDefinition()
        entity.id = this.id
        entity.attribute = this.attribute
        entity.levels = {
            subscriber: this.usr_pref,
            subscriberProfile: this.prof_pref,
            customer: this.contract_pref,
            customerLocation: this.contract_location_pref,
            domain: this.dom_pref,
            reseller: this.reseller_pref,
            peeringServer: this.peer_pref,
            pbxDeviceModel: this.dev_pref,
            pbxDeviceProfile: this.devprof_pref,
            pbxFieldDevice: this.fielddev_pref,
        }
        entity.multiValue = this.max_occur != 1
        // references are stored in rows of their own, the value is the id of the referenced resource
        entity.reference = this.internal == -1
        entity.dataType = entity.reference ? PreferenceDataType.Int : this.data_type
        entity.readOnly = this.read_only
        entity.label = this.label
        entity.description = this.description ?? null
        entity.group = this.group?.name
        entity.exposeToCustomer = this.expose_to_customer
        entity.exposeToSubscriber = this.expose_to_subscriber
        return entity
    }
}

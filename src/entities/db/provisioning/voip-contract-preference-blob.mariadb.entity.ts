import {BaseEntity, Column, Entity, PrimaryGeneratedColumn} from 'typeorm'

@Entity({
    name: 'voip_contract_preferences_blob',
    database: 'provisioning',
})
export class VoipContractPreferenceBlob extends BaseEntity {

    @PrimaryGeneratedColumn()
        id!: number

    @Column({
        type: 'int',
        unsigned: true,
        nullable: false,
    })
        preference_id!: number

    @Column({
        type: 'varchar',
        length: 128,
        nullable: false,
        default: 'application/data',
    })
        content_type!: string

    @Column({
        type: 'mediumblob',
        nullable: true,
    })
        value?: Buffer
}

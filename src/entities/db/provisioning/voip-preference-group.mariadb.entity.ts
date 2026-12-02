import {BaseEntity, Column, Entity, PrimaryGeneratedColumn} from 'typeorm'

@Entity({
    name: 'voip_preference_groups',
    database: 'provisioning',
})
export class VoipPreferenceGroup extends BaseEntity {

    @PrimaryGeneratedColumn()
        id!: number

    @Column({
        type: 'varchar',
        length: 255,
        nullable: false,
    })
        name!: string
}

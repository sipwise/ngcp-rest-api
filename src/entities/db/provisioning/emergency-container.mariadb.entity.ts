import {BaseEntity, Column, Entity, PrimaryGeneratedColumn} from 'typeorm'

@Entity({
    name: 'emergency_containers',
    database: 'provisioning',
})
export class EmergencyContainer extends BaseEntity {

    @PrimaryGeneratedColumn()
        id!: number

    @Column({
        type: 'int',
        unsigned: true,
        nullable: false,
    })
        reseller_id!: number

    @Column({
        type: 'varchar',
        length: 255,
        nullable: false,
        default: '',
    })
        name!: string
}

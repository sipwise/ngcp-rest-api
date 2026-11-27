import {BaseEntity, Column, Entity, PrimaryGeneratedColumn} from 'typeorm'

@Entity({
    name: 'cdr_period_costs',
    database: 'accounting',
})
export class CdrPeriodCost extends BaseEntity {
    @PrimaryGeneratedColumn({
        type: 'bigint',
        unsigned: true,
    })
        id!: string

    @Column({
        type: 'int',
        unsigned: true,
        nullable: false,
    })
        contract_id!: number

    @Column({
        type: 'enum',
        enum: [
            'month',
            'day',
        ],
        nullable: false,
    })
        period!: string

    @Column({
        type: 'date',
        nullable: false,
    })
        period_date!: string

    @Column({
        type: 'enum',
        enum: [
            'out',
            'in',
        ],
        nullable: false,
        default: 'out',
    })
        direction!: string

    @Column({
        type: 'decimal',
        precision: 18,
        scale: 6,
        nullable: false,
        default: 0,
    })
        customer_cost!: number

    @Column({
        type: 'decimal',
        precision: 18,
        scale: 6,
        nullable: false,
        default: 0,
    })
        reseller_cost!: number

    @Column({
        type: 'int',
        unsigned: true,
        nullable: false,
        default: 0,
    })
        cdr_count!: number

    @Column({
        type: 'tinyint',
        unsigned: true,
        nullable: true,
    })
        fraud_limit_exceeded?: number

    @Column({
        type: 'enum',
        enum: [
            'contract',
            'billing_profile',
        ],
        nullable: true,
    })
        fraud_limit_type?: string

    @Column({
        type: 'enum',
        enum: [
            'new',
            'notified',
        ],
        nullable: false,
        default: 'new',
    })
        notify_status!: string

    @Column({
        type: 'datetime',
        nullable: true,
    })
        notified_at?: Date

    @Column({
        type: 'decimal',
        precision: 13,
        scale: 3,
        nullable: false,
    })
        first_cdr_start_time!: number

    @Column({
        type: 'bigint',
        unsigned: true,
        nullable: true,
    })
        first_cdr_id?: string

    @Column({
        type: 'decimal',
        precision: 13,
        scale: 3,
        nullable: false,
    })
        last_cdr_start_time!: number

    @Column({
        type: 'bigint',
        unsigned: true,
        nullable: true,
    })
        last_cdr_id?: string
}

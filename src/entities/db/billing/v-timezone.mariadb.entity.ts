import {BaseEntity, ViewColumn, ViewEntity} from 'typeorm'

@ViewEntity({
    database: 'billing',
    name: 'v_timezones',
})
export class VTimezone extends BaseEntity {
    @ViewColumn({
        name: 'name',
    })
        name!: string
}

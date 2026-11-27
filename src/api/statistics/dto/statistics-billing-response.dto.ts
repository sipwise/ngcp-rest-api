import {ApiProperty, ApiPropertyOptional} from '@nestjs/swagger'
import {IsDate, IsInt, IsNumber, IsOptional} from 'class-validator'

import {LocalDateTimeField} from '~/decorators/date-time-field.decorator'
import {internal} from '~/entities'

export class StatisticsBillingResponseDto {
    @LocalDateTimeField()
    @IsDate()
    @ApiProperty({description: 'Start of the current calendar month in platform time', type: Date})
        period_start: Date

    @LocalDateTimeField()
    @IsDate()
    @ApiProperty({description: 'End of the current calendar month in platform time', type: Date})
        period_end: Date

    @IsInt()
    @ApiProperty({description: 'Number of non-terminated billing profiles'})
        billing_profile_count: number

    @IsNumber()
    @ApiProperty({description: 'Call charges of the customers in the current month, in currency units. Amounts of different currencies are added up as they are'})
        customer_charges: number

    @IsNumber()
    @ApiProperty({description: 'Charges of the reseller contracts in balance intervals that start in the current month, in currency units. For a reseller, the charges of its own contract'})
        reseller_charges: number

    @IsOptional()
    @IsNumber()
    @ApiPropertyOptional({description: 'Costs of the peering contracts in balance intervals that start in the current month, in currency units. Not shown to resellers'})
        peering_costs?: number

    constructor(entity: internal.StatisticsBilling) {
        this.period_start = entity.periodStart
        this.period_end = entity.periodEnd
        this.billing_profile_count = entity.billingProfileCount
        this.customer_charges = entity.customerCharges
        this.reseller_charges = entity.resellerCharges
        if (entity.peeringCosts != undefined)
            this.peering_costs = entity.peeringCosts
    }
}

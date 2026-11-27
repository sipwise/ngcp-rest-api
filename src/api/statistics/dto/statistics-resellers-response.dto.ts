import {ApiProperty} from '@nestjs/swagger'
import {IsInt} from 'class-validator'

import {internal} from '~/entities'

export class StatisticsResellersResponseDto {
    @IsInt()
    @ApiProperty({description: 'Number of non-terminated resellers'})
        reseller_count: number

    @IsInt()
    @ApiProperty({description: 'Number of domains'})
        domain_count: number

    @IsInt()
    @ApiProperty({description: 'Number of non-terminated customers'})
        customer_count: number

    @IsInt()
    @ApiProperty({description: 'Number of non-terminated subscribers'})
        subscriber_count: number

    constructor(entity: internal.StatisticsResellers) {
        this.reseller_count = entity.resellerCount
        this.domain_count = entity.domainCount
        this.customer_count = entity.customerCount
        this.subscriber_count = entity.subscriberCount
    }
}

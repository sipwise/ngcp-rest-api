import {ApiProperty} from '@nestjs/swagger'
import {IsInt} from 'class-validator'

import {internal} from '~/entities'

export class StatisticsCustomersResponseDto {
    @IsInt()
    @ApiProperty({description: 'Number of non-terminated customers'})
        customer_count: number

    @IsInt()
    @ApiProperty({description: 'Number of non-terminated subscribers'})
        subscriber_count: number

    @IsInt()
    @ApiProperty({description: 'Number of non-terminated customer contacts'})
        contact_count: number

    constructor(entity: internal.StatisticsCustomers) {
        this.customer_count = entity.customerCount
        this.subscriber_count = entity.subscriberCount
        this.contact_count = entity.contactCount
    }
}

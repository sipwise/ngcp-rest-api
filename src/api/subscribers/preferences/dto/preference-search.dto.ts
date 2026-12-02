import {ApiHideProperty, ApiPropertyOptional} from '@nestjs/swagger'

export class SubscriberPreferenceSearchDto {
    @ApiPropertyOptional({description: 'Id of the subscriber'})
        subscriber_id: number
    @ApiPropertyOptional({description: 'Customer of the subscriber'})
        customer_id: number
    @ApiPropertyOptional({description: 'Reseller of the customer'})
        reseller_id: number
    @ApiPropertyOptional({description: 'Subscribers that have this preference set themselves, by its attribute name'})
        attribute: string
    @ApiPropertyOptional({description: 'Subscribers with one of these values of the preference given by attribute'})
        value: string
    @ApiHideProperty()
        _alias = {
            subscriber_id: 'subscriber.id',
            customer_id: 'subscriber.contract_id',
            reseller_id: 'contact.reseller_id',
        }
}

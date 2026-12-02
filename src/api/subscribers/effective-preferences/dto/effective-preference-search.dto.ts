import {ApiHideProperty, ApiPropertyOptional} from '@nestjs/swagger'

export class SubscriberEffectivePreferenceSearchDto {
    @ApiPropertyOptional({description: 'Id of the subscriber'})
        subscriber_id: number
    @ApiPropertyOptional({description: 'Customer of the subscriber'})
        customer_id: number
    @ApiPropertyOptional({description: 'Reseller of the customer'})
        reseller_id: number
    @ApiHideProperty()
        _alias = {
            subscriber_id: 'subscriber.id',
            customer_id: 'subscriber.contract_id',
            reseller_id: 'contact.reseller_id',
        }
}

import {ApiHideProperty, ApiPropertyOptional} from '@nestjs/swagger'

export class CustomerPreferenceSearchDto {
    @ApiPropertyOptional({description: 'Id of the customer'})
        customer_id: number
    @ApiPropertyOptional({description: 'Reseller of the customer'})
        reseller_id: number
    @ApiPropertyOptional({description: 'Customers that have this preference set themselves, by its attribute name'})
        attribute: string
    @ApiPropertyOptional({description: 'Customers with one of these values of the preference given by attribute'})
        value: string
    @ApiHideProperty()
        _alias = {
            customer_id: 'contract.id',
            reseller_id: 'contact.reseller_id',
        }
}

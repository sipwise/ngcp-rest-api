import {ApiHideProperty, ApiPropertyOptional} from '@nestjs/swagger'

export class ResellerPreferenceSearchDto {
    @ApiPropertyOptional({description: 'Id of the reseller'})
        reseller_id: number
    @ApiPropertyOptional({description: 'Resellers that have this preference set themselves, by its attribute name'})
        attribute: string
    @ApiPropertyOptional({description: 'Resellers with one of these values of the preference given by attribute'})
        value: string
    @ApiHideProperty()
        _alias = {
            reseller_id: 'reseller.id',
        }
}

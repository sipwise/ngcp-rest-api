import {ApiHideProperty, ApiPropertyOptional} from '@nestjs/swagger'

export class DomainPreferenceSearchDto {
    @ApiPropertyOptional({description: 'Id of the domain'})
        domain_id: number
    @ApiPropertyOptional({description: 'Reseller of the domain'})
        reseller_id: number
    @ApiPropertyOptional({description: 'Domains that have this preference set themselves, by its attribute name'})
        attribute: string
    @ApiPropertyOptional({description: 'Domains with one of these values of the preference given by attribute'})
        value: string
    @ApiHideProperty()
        _alias = {
            domain_id: 'domain.id',
            reseller_id: 'domain.reseller_id',
        }
}

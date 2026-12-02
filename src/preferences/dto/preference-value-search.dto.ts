import {ApiHideProperty, ApiPropertyOptional} from '@nestjs/swagger'

export class PreferenceValueSearchDto {
    @ApiPropertyOptional({description: 'Value of the entry'})
        value: string
    @ApiHideProperty()
        _alias: Record<string, string> = {
            value: 'entry.value',
        }
}

// the entries of the IP lists are voip_allowed_ip_groups rows
export class PreferenceIpNetSearchDto extends PreferenceValueSearchDto {
    @ApiHideProperty()
        _alias = {
            value: 'entry.ipnet',
        }
}

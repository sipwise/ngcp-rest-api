import {ApiHideProperty, ApiPropertyOptional} from '@nestjs/swagger'

import {levelFilter} from './preference-meta-search.dto'

import {PreferenceLevel} from '~/preferences/preference-level'

export class PreferenceMetaEnumValueSearchDto {
    @ApiPropertyOptional({description: 'Value as it appears in the preferences of an owner'})
        value: string
    @ApiPropertyOptional({description: 'Short name of the value'})
        label: string
    @ApiPropertyOptional({enum: PreferenceLevel, description: 'Level the value can be set on'})
        level: PreferenceLevel
    @ApiHideProperty()
        _alias = {
            value: 'enum.value',
            label: 'enum.label',
            level: levelFilter('enum'),
        }
}

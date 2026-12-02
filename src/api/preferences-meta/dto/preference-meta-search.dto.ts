import {ApiHideProperty, ApiPropertyOptional} from '@nestjs/swagger'

import {PreferenceDataType} from '~/entities/internal/preference-definition.internal.entity'
import {errorMessage} from '~/helpers/errors.helper'
import {PREFERENCE_READ_ONLY_PREFIX} from '~/helpers/preference.helper'
import {booleanFilterValue, conditionFilter, filterError} from '~/helpers/query-builder.helper'
import {PREFERENCE_LEVEL_FLAGS, PreferenceLevel} from '~/preferences/preference-level'

const levels: string[] = Object.values(PreferenceLevel)

const booleanFilter = (parameter: string, condition: string): object => ({
    format: (args: string[]): number => booleanFilterValue(parameter, args[0]),
    where: (param: string): string => `${condition} = :${param}`,
})

export const levelFilter = (alias: string): object => ({
    format: (args: string[]): string => {
        if (!levels.includes(args[0]))
            throw filterError('level', errorMessage('INVALID_ENUM_VALUE', {values: levels.join(', ')}))
        return args[0]
    },
    where: (param: string): string => `(CASE :${param}`
        + Object.entries(PREFERENCE_LEVEL_FLAGS).map(([level, flag]) => ` WHEN '${level}' THEN ${alias}.${flag}`).join('')
        + ' END) = 1',
})

export class PreferenceMetaSearchDto {
    @ApiPropertyOptional({description: 'Id of the preference'})
        id: number
    @ApiPropertyOptional({description: 'Name of the preference, its key in the preferences of an owner'})
        attribute: string
    @ApiPropertyOptional({description: 'Group of the preference in the admin panel'})
        group: string
    @ApiPropertyOptional({description: 'Whether the preference holds a list of values'})
        multi_value: boolean
    @ApiPropertyOptional({enum: PreferenceDataType, description: 'Type of the values'})
        data_type: PreferenceDataType
    @ApiPropertyOptional({description: 'Whether the preference can only be read through the API'})
        read_only: boolean
    @ApiPropertyOptional({description: 'Whether customer admins (subscriberadmin) see the preference'})
        expose_to_customer: boolean
    @ApiPropertyOptional({description: 'Whether subscribers see the preference'})
        expose_to_subscriber: boolean
    @ApiPropertyOptional({enum: PreferenceLevel, description: 'Level the preference can be set on'})
        level: PreferenceLevel
    @ApiHideProperty()
        _alias = {
            id: 'preference.id',
            attribute: 'preference.attribute',
            group: 'preferenceGroup.name',
            multi_value: booleanFilter('multi_value', '(preference.max_occur != 1)'),
            data_type: conditionFilter(param =>
                `(CASE WHEN preference.internal = -1 THEN 'int' ELSE preference.data_type END) LIKE :${param}`),
            read_only: booleanFilter('read_only', `(preference.read_only = 1 OR LEFT(preference.attribute, ${PREFERENCE_READ_ONLY_PREFIX.length}) = '${PREFERENCE_READ_ONLY_PREFIX}')`),
            expose_to_customer: 'preference.expose_to_customer',
            expose_to_subscriber: 'preference.expose_to_subscriber',
            level: levelFilter('preference'),
        }
}

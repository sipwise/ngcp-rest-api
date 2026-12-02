import {ApiProperty, ApiPropertyOptional} from '@nestjs/swagger'
import {Type} from 'class-transformer'
import {IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, ValidateNested} from 'class-validator'

import {PreferenceMetaEnumValueResponseDto} from './preference-meta-enum-value-response.dto'
import {PreferenceMetaLevelsDto} from './preference-meta-levels.dto'

import {RbacRole} from '~/config/constants.config'
import {CanBeNull} from '~/decorators/can-be-null.decorator'
import {ResponseDto} from '~/dto/response.dto'
import {internal} from '~/entities'
import {PreferenceDataType} from '~/entities/internal/preference-definition.internal.entity'
import {lazyArray} from '~/helpers/lazy-field.helper'

export class PreferenceMetaResponseDto extends ResponseDto {
    @IsInt()
    @ApiProperty({description: 'Id of the preference', example: 62})
        id: number

    @IsString()
    @ApiProperty({description: 'Name of the preference, its key in the preferences of an owner', example: 'sst_enable'})
        attribute: string

    @ValidateNested()
    @Type(() => PreferenceMetaLevelsDto)
    @ApiProperty({type: PreferenceMetaLevelsDto, description: 'Levels the preference can be set on'})
        levels: PreferenceMetaLevelsDto

    @IsBoolean()
    @ApiProperty({description: 'Whether the preference holds a list of values', example: false})
        multi_value: boolean

    @IsEnum(PreferenceDataType)
    @ApiProperty({enum: PreferenceDataType, enumName: 'PreferenceDataType', description: 'Type of the values', example: PreferenceDataType.Enum})
        data_type: PreferenceDataType

    @IsBoolean()
    @ApiProperty({description: 'Whether the preference can only be read through the API', example: false})
        read_only: boolean

    @IsString()
    @ApiProperty({description: 'Short name of the preference', example: 'Enable Session-Timers'})
        label: string

    @CanBeNull()
    @IsString()
    @ApiProperty({type: String, nullable: true, description: 'What the preference does, null if not described', example: 'Enable SIP Session Timers.'})
        description: string | null

    @IsString()
    @ApiProperty({description: 'Group of the preference in the admin panel', example: 'Session Timers'})
        group: string

    @IsOptional()
    @IsBoolean()
    @ApiPropertyOptional({description: 'Whether customer admins (subscriberadmin) see the preference. Only admin roles get this field'})
        expose_to_customer?: boolean

    @IsOptional()
    @IsBoolean()
    @ApiPropertyOptional({description: 'Whether subscribers see the preference. Only admin roles get this field'})
        expose_to_subscriber?: boolean

    @CanBeNull()
    @ApiProperty({
        oneOf: [
            {type: 'boolean'},
            {type: 'number'},
            {type: 'string'},
        ],
        nullable: true,
        example: 'yes',
        description: 'Value of the preference when it is not set, null if it has none',
    })
        default_value: boolean | number | string | null

    @IsOptional()
    @IsArray()
    @ValidateNested({each: true})
    @Type(() => PreferenceMetaEnumValueResponseDto)
    @ApiPropertyOptional({type: [PreferenceMetaEnumValueResponseDto], description: 'Allowed values, only for `data_type` `enum`'})
        enum_values?: PreferenceMetaEnumValueResponseDto[]

    constructor(definition: internal.PreferenceDefinition, role: RbacRole) {
        super()
        this.id = definition.id
        this.attribute = definition.attribute
        this.levels = new PreferenceMetaLevelsDto(definition.levels)
        this.multi_value = definition.multiValue
        this.data_type = definition.dataType
        this.read_only = definition.readOnly
        this.label = definition.label
        this.description = definition.description
        this.group = definition.group
        this.default_value = definition.defaultValue
        if ([RbacRole.system, RbacRole.admin, RbacRole.reseller, RbacRole.ccareadmin, RbacRole.ccare].includes(role)) {
            this.expose_to_customer = definition.exposeToCustomer
            this.expose_to_subscriber = definition.exposeToSubscriber
        }
        if (definition.dataType == PreferenceDataType.Enum) {
            this.enum_values = lazyArray(
                definition.enumValues?.map(value => new PreferenceMetaEnumValueResponseDto(value)),
                definition.lazyCounts?.enumValues,
            )
        }
    }
}

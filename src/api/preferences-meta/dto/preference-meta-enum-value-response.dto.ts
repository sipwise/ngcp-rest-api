import {ApiProperty} from '@nestjs/swagger'
import {Type} from 'class-transformer'
import {IsBoolean, IsInt, IsString, ValidateNested} from 'class-validator'

import {PreferenceMetaLevelsDto} from './preference-meta-levels.dto'

import {CanBeNull} from '~/decorators/can-be-null.decorator'
import {internal} from '~/entities'

export class PreferenceMetaEnumValueResponseDto {
    @IsInt()
    @ApiProperty({description: 'Id of the enum value'})
        id: number

    @IsString()
    @ApiProperty({description: 'Short name of the value'})
        label: string

    @CanBeNull()
    @IsString()
    @ApiProperty({type: String, nullable: true, description: 'Value as it appears in the preferences of an owner, null for the option that leaves the preference unset'})
        value: string | null

    @ValidateNested()
    @Type(() => PreferenceMetaLevelsDto)
    @ApiProperty({type: PreferenceMetaLevelsDto, description: 'Levels the value is allowed on'})
        levels: PreferenceMetaLevelsDto

    @IsBoolean()
    @ApiProperty({description: 'Default enum value'})
        is_default: boolean

    constructor(value: internal.PreferenceEnumValue) {
        this.id = value.id
        this.label = value.label
        this.value = value.value
        this.levels = new PreferenceMetaLevelsDto(value.levels)
        this.is_default = value.isDefault
    }
}

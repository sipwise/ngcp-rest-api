import {ApiProperty} from '@nestjs/swagger'
import {IsInt} from 'class-validator'

import {RuntimeLazyFields} from '~/decorators/lazy.decorator'
import {SingletonResource} from '~/decorators/singleton-resource.decorator'
import {ResponseDto} from '~/dto/response.dto'
import {internal} from '~/entities'
import {assignPreferences} from '~/helpers/preference.helper'
import {PreferenceBlobReferenceDto} from '~/preferences/dto/preference-blob-reference.dto'
import {PreferenceBlobResponseDto} from '~/preferences/dto/preference-blob-response.dto'
import {PreferenceValueSearchDto} from '~/preferences/dto/preference-value-search.dto'

@RuntimeLazyFields({
    key: 'attribute',
    search: PreferenceValueSearchDto,
    fields: 'the list attributes of the level, listed by `GET /preferences-meta?level=reseller&multi_value=true`',
    object: PreferenceBlobResponseDto,
    reference: PreferenceBlobReferenceDto,
    example: {
        reseller_id: 1,
        concurrent_max: 100,
        concurrent_max_out: 50,
        concurrent_max_total: 200,
        cdr_export_sclidui_rwrs: 3,
    },
})
@SingletonResource('reseller_id')
export class ResellerPreferenceResponseDto extends ResponseDto {
    @IsInt()
    @ApiProperty({description: 'Id of the reseller'})
        reseller_id: number

    constructor(preferences: internal.Preferences) {
        super()
        this.reseller_id = preferences.id
        assignPreferences(this, preferences)
    }
}

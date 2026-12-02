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
    fields: 'the list attributes of the level, listed by `GET /preferences-meta?level=customer&multi_value=true`',
    object: PreferenceBlobResponseDto,
    reference: PreferenceBlobReferenceDto,
    example: {
        customer_id: 3,
        concurrent_max: 10,
        concurrent_max_out: 5,
        max_call_duration: '3600',
        block_out_mode: true,
        ncos: 2,
        allowed_clis: {type: 'link', url: '/api/v2/customers/3/preferences/@allowed_clis', total_count: 3},
        block_out_list: {type: 'link', url: '/api/v2/customers/3/preferences/@block_out_list', total_count: 1},
    },
})
@SingletonResource('customer_id')
export class CustomerPreferenceResponseDto extends ResponseDto {
    @IsInt()
    @ApiProperty({description: 'Id of the customer'})
        customer_id: number

    constructor(preferences: internal.Preferences) {
        super()
        this.customer_id = preferences.id
        assignPreferences(this, preferences)
    }
}

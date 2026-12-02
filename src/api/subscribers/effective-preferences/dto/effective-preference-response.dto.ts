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
    fields: 'the list attributes of the level, listed by `GET /preferences-meta?level=subscriber&multi_value=true`',
    object: PreferenceBlobResponseDto,
    reference: PreferenceBlobReferenceDto,
    example: {
        subscriber_id: 5,
        display_name: 'Alice',
        nat_sipping: 'yes',
        concurrent_max: 3,
        language: 'en',
        rewrite_rule_set: 4,
        sound_set: 2,
        allowed_clis: {type: 'link', url: '/api/v2/subscribers/5/effective-preferences/@allowed_clis', total_count: 2},
        allowed_ips: {type: 'link', url: '/api/v2/subscribers/5/effective-preferences/@allowed_ips', total_count: 1},
    },
})
@SingletonResource('subscriber_id')
export class SubscriberEffectivePreferenceResponseDto extends ResponseDto {
    @IsInt()
    @ApiProperty({description: 'Id of the subscriber'})
        subscriber_id: number

    constructor(preferences: internal.Preferences) {
        super()
        this.subscriber_id = preferences.id
        assignPreferences(this, preferences)
    }
}

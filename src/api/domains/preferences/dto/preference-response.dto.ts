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
    fields: 'the list attributes of the level, listed by `GET /preferences-meta?level=domain&multi_value=true`',
    object: PreferenceBlobResponseDto,
    reference: PreferenceBlobReferenceDto,
    example: {
        domain_id: 2,
        nat_sipping: 'yes',
        language: 'en',
        ignore_allowed_ips: false,
        sst_enable: 'yes',
        rewrite_rule_set: 4,
        allowed_ips: {type: 'link', url: '/api/v2/domains/2/preferences/@allowed_ips', total_count: 2},
        rerouting_codes: {type: 'link', url: '/api/v2/domains/2/preferences/@rerouting_codes', total_count: 0},
        emergency_provider_info: {type: 'blob', url: '/api/v2/domains/2/preferences/@emergency_provider_info', content_type: 'application/xml', size: 1024},
    },
})
@SingletonResource('domain_id')
export class DomainPreferenceResponseDto extends ResponseDto {
    @IsInt()
    @ApiProperty({description: 'Id of the domain'})
        domain_id: number

    constructor(preferences: internal.Preferences) {
        super()
        this.domain_id = preferences.id
        assignPreferences(this, preferences)
    }
}

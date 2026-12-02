import {ApiProperty} from '@nestjs/swagger'
import {IsInt} from 'class-validator'

import {Expand} from '~/decorators/expand.decorator'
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
    fields: 'the list attributes of the level, listed by `GET /preferences-meta?level=peering_server&multi_value=true`',
    object: PreferenceBlobResponseDto,
    reference: PreferenceBlobReferenceDto,
    example: {
        server_id: 4,
        inbound_upn: 'from_user',
        sst_enable: 'yes',
        transport_protocol: 'RTP/AVP',
        codecs_list: 'PCMA,PCMU,telephone-event',
        rewrite_rule_set: 5,
        concurrent_max: 30,
        peer_auth_user: 'trunk1',
    },
})
@SingletonResource('server_id')
export class PeeringServerPreferenceResponseDto extends ResponseDto {
    @IsInt()
    @Expand('peerings/groups/servers')
    @ApiProperty({description: 'Id of the peering server'})
        server_id: number

    constructor(preferences: internal.Preferences) {
        super()
        this.server_id = preferences.id
        assignPreferences(this, preferences)
    }
}

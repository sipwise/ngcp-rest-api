import {ApiProperty} from '@nestjs/swagger'
import {IsBoolean} from 'class-validator'

import {PreferenceLevels} from '~/entities/internal/preference-definition.internal.entity'

export class PreferenceMetaLevelsDto {
    @IsBoolean()
    @ApiProperty({description: 'Can be set on subscribers, `/subscribers/{subscriberId}/preferences`'})
        subscriber: boolean

    @IsBoolean()
    @ApiProperty({description: 'Can be set on subscriber profiles'})
        subscriber_profile: boolean

    @IsBoolean()
    @ApiProperty({description: 'Can be set on customers, `/customers/{customerId}/preferences`'})
        customer: boolean

    @IsBoolean()
    @ApiProperty({description: 'Can be set on customer locations'})
        customer_location: boolean

    @IsBoolean()
    @ApiProperty({description: 'Can be set on domains, `/domains/{domainId}/preferences`'})
        domain: boolean

    @IsBoolean()
    @ApiProperty({description: 'Can be set on resellers, `/resellers/{resellerId}/preferences`'})
        reseller: boolean

    @IsBoolean()
    @ApiProperty({description: 'Can be set on peering servers, `/peerings/groups/servers/{serverId}/preferences`'})
        peering_server: boolean

    @IsBoolean()
    @ApiProperty({description: 'Can be set on PBX device models'})
        pbx_device_model: boolean

    @IsBoolean()
    @ApiProperty({description: 'Can be set on PBX device profiles'})
        pbx_device_profile: boolean

    @IsBoolean()
    @ApiProperty({description: 'Can be set on PBX field devices'})
        pbx_field_device: boolean

    constructor(levels: PreferenceLevels) {
        this.subscriber = levels.subscriber
        this.subscriber_profile = levels.subscriberProfile
        this.customer = levels.customer
        this.customer_location = levels.customerLocation
        this.domain = levels.domain
        this.reseller = levels.reseller
        this.peering_server = levels.peeringServer
        this.pbx_device_model = levels.pbxDeviceModel
        this.pbx_device_profile = levels.pbxDeviceProfile
        this.pbx_field_device = levels.pbxFieldDevice
    }
}

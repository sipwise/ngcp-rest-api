import {ApiProperty} from '@nestjs/swagger'
import {IsInt} from 'class-validator'

import {internal} from '~/entities'

export class StatisticsPeeringsResponseDto {
    @IsInt()
    @ApiProperty({description: 'Number of peering groups'})
        group_count: number

    @IsInt()
    @ApiProperty({description: 'Number of peering servers'})
        server_count: number

    @IsInt()
    @ApiProperty({description: 'Number of outbound peering rules'})
        rule_count: number

    @IsInt()
    @ApiProperty({description: 'Number of inbound peering rules'})
        inbound_rule_count: number

    constructor(entity: internal.StatisticsPeerings) {
        this.group_count = entity.groupCount
        this.server_count = entity.serverCount
        this.rule_count = entity.ruleCount
        this.inbound_rule_count = entity.inboundRuleCount
    }
}

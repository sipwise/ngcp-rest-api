import {ApiProperty} from '@nestjs/swagger'
import {IsInt} from 'class-validator'

import {internal} from '~/entities'

export class StatisticsDomainsResponseDto {
    @IsInt()
    @ApiProperty({description: 'Number of domains'})
        domain_count: number

    @IsInt()
    @ApiProperty({description: 'Number of rewrite rule sets'})
        rewrite_rule_set_count: number

    @IsInt()
    @ApiProperty({description: 'Number of sound sets'})
        sound_set_count: number

    constructor(entity: internal.StatisticsDomains) {
        this.domain_count = entity.domainCount
        this.rewrite_rule_set_count = entity.rewriteRuleSetCount
        this.sound_set_count = entity.soundSetCount
    }
}

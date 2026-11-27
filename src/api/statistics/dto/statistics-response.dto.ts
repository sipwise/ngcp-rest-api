import {ApiPropertyOptional} from '@nestjs/swagger'
import {Type} from 'class-transformer'
import {IsOptional, ValidateNested} from 'class-validator'

import {StatisticsBillingResponseDto} from './statistics-billing-response.dto'
import {StatisticsCustomersResponseDto} from './statistics-customers-response.dto'
import {StatisticsDomainsResponseDto} from './statistics-domains-response.dto'
import {StatisticsPeeringsResponseDto} from './statistics-peerings-response.dto'
import {StatisticsResellersResponseDto} from './statistics-resellers-response.dto'
import {StatisticsSystemResponseDto} from './statistics-system-response.dto'

import {ResponseDto} from '~/dto/response.dto'
import {internal} from '~/entities'

export class StatisticsResponseDto extends ResponseDto {
    @IsOptional()
    @ValidateNested()
    @Type(() => StatisticsSystemResponseDto)
    @ApiPropertyOptional({
        type: StatisticsSystemResponseDto,
        description: 'Platform status and domains in emergency mode, for system and admin',
    })
        system?: StatisticsSystemResponseDto

    @IsOptional()
    @ValidateNested()
    @Type(() => StatisticsBillingResponseDto)
    @ApiPropertyOptional({
        type: StatisticsBillingResponseDto,
        description: 'Billing totals of the current month, for system and admin, for reseller those of the own reseller',
    })
        billing?: StatisticsBillingResponseDto

    @IsOptional()
    @ValidateNested()
    @Type(() => StatisticsPeeringsResponseDto)
    @ApiPropertyOptional({
        type: StatisticsPeeringsResponseDto,
        description: 'Numbers of peering groups, servers and rules, for system and admin',
    })
        peerings?: StatisticsPeeringsResponseDto

    @IsOptional()
    @ValidateNested()
    @Type(() => StatisticsResellersResponseDto)
    @ApiPropertyOptional({
        type: StatisticsResellersResponseDto,
        description: 'Numbers of resellers, domains, customers and subscribers of the platform, for system and admin',
    })
        resellers?: StatisticsResellersResponseDto

    @IsOptional()
    @ValidateNested()
    @Type(() => StatisticsCustomersResponseDto)
    @ApiPropertyOptional({
        type: StatisticsCustomersResponseDto,
        description: 'Numbers of customers, subscribers and customer contacts, for system, admin and ccareadmin, for reseller and ccare those of the own reseller',
    })
        customers?: StatisticsCustomersResponseDto

    @IsOptional()
    @ValidateNested()
    @Type(() => StatisticsDomainsResponseDto)
    @ApiPropertyOptional({
        type: StatisticsDomainsResponseDto,
        description: 'Numbers of domains, rewrite rule sets and sound sets, for system and admin, for reseller those of the own reseller',
    })
        domains?: StatisticsDomainsResponseDto

    constructor(entity: internal.Statistics) {
        super()
        if (entity.system)
            this.system = new StatisticsSystemResponseDto(entity.system)
        if (entity.billing)
            this.billing = new StatisticsBillingResponseDto(entity.billing)
        if (entity.peerings)
            this.peerings = new StatisticsPeeringsResponseDto(entity.peerings)
        if (entity.resellers)
            this.resellers = new StatisticsResellersResponseDto(entity.resellers)
        if (entity.customers)
            this.customers = new StatisticsCustomersResponseDto(entity.customers)
        if (entity.domains)
            this.domains = new StatisticsDomainsResponseDto(entity.domains)
    }
}

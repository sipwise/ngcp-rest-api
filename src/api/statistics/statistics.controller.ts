import {Controller, Get, Req} from '@nestjs/common'
import {ApiOkResponse, ApiOperation, ApiQuery, ApiTags} from '@nestjs/swagger'
import {Request} from 'express'

import {StatisticsResponseDto} from './dto/statistics-response.dto'
import {StatisticsService} from './statistics.service'

import {RbacRole} from '~/config/constants.config'
import {Auth} from '~/decorators/auth.decorator'
import {NoExpand} from '~/decorators/expand.decorator'
import {StatisticsSection} from '~/entities/internal/statistics.internal.entity'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {LoggerService} from '~/logger/logger.service'

const resourceName = 'statistics'

const sectionsQuery = {
    name: 'sections',
    required: false,
    type: 'string',
    description: `Sections to return, comma separated: ${Object.values(StatisticsSection).map(section => `\`${section}\``).join(', ')}. Default all sections the role may read`,
}

@Auth(
    RbacRole.system,
    RbacRole.admin,
    RbacRole.reseller,
    RbacRole.ccareadmin,
    RbacRole.ccare,
)
@ApiTags('Statistics')
@NoExpand()
@Controller(resourceName)
export class StatisticsController {
    private readonly log = new LoggerService(StatisticsController.name)

    constructor(
        private readonly statisticsService: StatisticsService,
    ) {
    }

    @Get()
    @ApiOperation({
        summary: 'Get the dashboard statistics',
        description: 'Returns the sections the role may read, the others are left out',
    })
    @ApiQuery(sectionsQuery)
    @ApiOkResponse({
        type: StatisticsResponseDto,
    })
    async read(@Req() req: Request): Promise<StatisticsResponseDto> {
        this.log.debug({
            message: 'read statistics',
            func: this.read.name,
            url: req.url,
            method: req.method,
        })
        return new StatisticsResponseDto(await this.statisticsService.read(new ServiceRequest(req)))
    }
}

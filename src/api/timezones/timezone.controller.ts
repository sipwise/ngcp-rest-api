import {Controller, Get, Req} from '@nestjs/common'
import {ApiTags} from '@nestjs/swagger'
import {Request} from 'express'

import {TimezoneResponseDto} from './dto/timezone-response.dto'
import {TimezoneSearchDto} from './dto/timezone-search.dto'
import {TimezoneService} from './timezone.service'

import {RbacRole} from '~/config/constants.config'
import {CrudController} from '~/controllers/crud.controller'
import {ApiPaginatedResponse} from '~/decorators/api-paginated-response.decorator'
import {ApiSearchQuery} from '~/decorators/api-search-query.decorator'
import {Auth} from '~/decorators/auth.decorator'
import {SearchLogic} from '~/helpers/search-logic.helper'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {LoggerService} from '~/logger/logger.service'

const resourceName = 'timezones'

@Auth(
    RbacRole.system,
    RbacRole.admin,
    RbacRole.reseller,
    RbacRole.ccareadmin,
    RbacRole.ccare,
    RbacRole.subscriberadmin,
    RbacRole.subscriber,
    RbacRole.lintercept,
)
@ApiTags('Timezone')
@Controller(resourceName)
export class TimezoneController extends CrudController<never, TimezoneResponseDto> {
    private readonly log = new LoggerService(TimezoneController.name)

    constructor(
        private readonly timezoneService: TimezoneService,
    ) {
        super(resourceName, timezoneService)
    }

    @Get()
    @ApiSearchQuery(SearchLogic, TimezoneSearchDto)
    @ApiPaginatedResponse(TimezoneResponseDto)
    async readAll(@Req() req: Request): Promise<[TimezoneResponseDto[], number]> {
        this.log.debug({message: 'fetch all timezones', func: this.readAll.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        const [names, totalCount] = await this.timezoneService.readAll(sr)
        const responseList = names.map(name => new TimezoneResponseDto(name))
        return [responseList, totalCount]
    }
}

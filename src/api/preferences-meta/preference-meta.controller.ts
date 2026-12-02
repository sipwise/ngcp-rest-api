import {Controller, Get, Param, ParseIntPipe, Req} from '@nestjs/common'
import {ApiOkResponse, ApiTags} from '@nestjs/swagger'
import {Request} from 'express'

import {PreferenceMetaResponseDto} from './dto/preference-meta-response.dto'
import {PreferenceMetaSearchDto} from './dto/preference-meta-search.dto'
import {PreferenceMetaService} from './preference-meta.service'

import {RbacRole} from '~/config/constants.config'
import {CrudController} from '~/controllers/crud.controller'
import {ApiPaginatedResponse} from '~/decorators/api-paginated-response.decorator'
import {ApiSearchQuery} from '~/decorators/api-search-query.decorator'
import {Auth} from '~/decorators/auth.decorator'
import {lazyFieldItems} from '~/decorators/lazy.decorator'
import {SearchLogic} from '~/helpers/search-logic.helper'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {LoggerService} from '~/logger/logger.service'

const resourceName = 'preferences-meta'

@Auth(
    RbacRole.system,
    RbacRole.admin,
    RbacRole.reseller,
    RbacRole.ccareadmin,
    RbacRole.ccare,
    RbacRole.subscriberadmin,
    RbacRole.subscriber,
)
@ApiTags('PreferenceMeta')
@Controller(resourceName)
export class PreferenceMetaController extends CrudController<never, PreferenceMetaResponseDto> {
    private readonly log = new LoggerService(PreferenceMetaController.name)

    constructor(
        private readonly metaService: PreferenceMetaService,
    ) {
        super(resourceName, metaService)
    }

    @Get()
    @ApiSearchQuery(SearchLogic, PreferenceMetaSearchDto)
    @ApiPaginatedResponse(PreferenceMetaResponseDto)
    async readAll(@Req() req: Request): Promise<[PreferenceMetaResponseDto[], number]> {
        this.log.debug({message: 'fetch all preference definitions', func: this.readAll.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        const [definitions, totalCount] = await this.metaService.readAll(sr)
        return [definitions.map(definition => new PreferenceMetaResponseDto(definition, sr.user.role)), totalCount]
    }

    @Get(':id')
    @ApiOkResponse({
        type: PreferenceMetaResponseDto,
    })
    async read(@Param('id', ParseIntPipe) id: number, @Req() req: Request): Promise<PreferenceMetaResponseDto> {
        this.log.debug({message: 'fetch preference definition by id', func: this.read.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        return new PreferenceMetaResponseDto(await this.metaService.read(id, sr), sr.user.role)
    }

    @Get(':id/@:field')
    async readField(
        @Param('id', ParseIntPipe) id: number,
        @Param('field') field: string,
        @Req() req: Request,
    ): Promise<[object[], number]> {
        this.log.debug({message: 'fetch preference definition field by id', func: this.readField.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        const [items, totalCount] = await this.metaService.readField(id, field, sr,
            definition => new PreferenceMetaResponseDto(definition, sr.user.role))
        return [lazyFieldItems(PreferenceMetaResponseDto, field, items), totalCount]
    }
}

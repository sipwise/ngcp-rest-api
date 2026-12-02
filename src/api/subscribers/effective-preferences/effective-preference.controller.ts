import {
    Controller,
    Get,
    Param,
    ParseIntPipe,
    Req,
    Response,
    StreamableFile,
} from '@nestjs/common'
import {
    ApiExtraModels,
    ApiOkResponse,
    ApiOperation,
    ApiTags,
} from '@nestjs/swagger'
import {Request, Response as ExpressResponse} from 'express'

import {SubscriberEffectivePreferenceResponseDto} from './dto/effective-preference-response.dto'
import {SubscriberEffectivePreferenceSearchDto} from './dto/effective-preference-search.dto'
import {SubscriberEffectivePreferenceService} from './effective-preference.service'

import {RbacRole} from '~/config/constants.config'
import {CrudController} from '~/controllers/crud.controller'
import {ApiPaginatedResponse} from '~/decorators/api-paginated-response.decorator'
import {ApiSearchQuery} from '~/decorators/api-search-query.decorator'
import {Auth} from '~/decorators/auth.decorator'
import {lazyFieldItems} from '~/decorators/lazy.decorator'
import {SearchLogic} from '~/helpers/search-logic.helper'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {LoggerService} from '~/logger/logger.service'
import {PreferenceBlobReferenceDto} from '~/preferences/dto/preference-blob-reference.dto'
import {PreferenceBlobResponseDto} from '~/preferences/dto/preference-blob-response.dto'
import {preferenceBlobResponse} from '~/preferences/preference-blob'

const resourceName = 'subscribers'

@Auth(
    RbacRole.system,
    RbacRole.admin,
    RbacRole.reseller,
    RbacRole.ccareadmin,
    RbacRole.ccare,
    RbacRole.subscriberadmin,
    RbacRole.subscriber,
)
@ApiTags('Subscriber')
@ApiExtraModels(PreferenceBlobResponseDto, PreferenceBlobReferenceDto)
@Controller(resourceName)
export class SubscriberEffectivePreferenceController extends CrudController<never, SubscriberEffectivePreferenceResponseDto> {
    private readonly log = new LoggerService(SubscriberEffectivePreferenceController.name)

    constructor(
        private readonly effectiveService: SubscriberEffectivePreferenceService,
    ) {
        super(resourceName, effectiveService)
    }

    @Get('effective-preferences')
    @ApiOperation({summary: 'List the effective preferences of all subscribers'})
    @ApiSearchQuery(SearchLogic, SubscriberEffectivePreferenceSearchDto)
    @ApiPaginatedResponse(SubscriberEffectivePreferenceResponseDto)
    async readAll(@Req() req: Request): Promise<[SubscriberEffectivePreferenceResponseDto[], number]> {
        this.log.debug({message: 'fetch all subscriber effective preferences', func: this.readAll.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        const [result, totalCount] = await this.effectiveService.readAll(sr)
        return [result.map(preferences => new SubscriberEffectivePreferenceResponseDto(preferences)), totalCount]
    }

    @Get(':subscriberId/effective-preferences')
    @ApiOperation({summary: 'Get the effective preferences of a subscriber'})
    @ApiOkResponse({
        type: SubscriberEffectivePreferenceResponseDto,
    })
    async read(@Param('subscriberId', ParseIntPipe) subscriberId: number, @Req() req: Request): Promise<SubscriberEffectivePreferenceResponseDto> {
        this.log.debug({message: 'fetch subscriber effective preferences by id', func: this.read.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        return new SubscriberEffectivePreferenceResponseDto(await this.effectiveService.read(subscriberId, sr))
    }

    @Get(':subscriberId/effective-preferences/@:field')
    async readField(
        @Param('subscriberId', ParseIntPipe) subscriberId: number,
        @Param('field') field: string,
        @Req() req: Request,
        @Response({passthrough: true}) res: ExpressResponse,
    ): Promise<[object[], number] | PreferenceBlobResponseDto | StreamableFile> {
        this.log.debug({message: 'fetch subscriber effective preference field by id', func: this.readField.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        const result = await this.effectiveService.readField(subscriberId, field, sr,
            preferences => new SubscriberEffectivePreferenceResponseDto(preferences))
        if (!Array.isArray(result))
            return preferenceBlobResponse(result, req, res)
        const [items, totalCount] = result
        return [lazyFieldItems(SubscriberEffectivePreferenceResponseDto, field, items), totalCount]
    }
}

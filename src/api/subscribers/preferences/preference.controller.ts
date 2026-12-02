import {
    Body,
    Controller,
    Get,
    Param,
    ParseIntPipe,
    Patch,
    Put,
    Req,
    Response,
    StreamableFile,
} from '@nestjs/common'
import {
    ApiBody,
    ApiConsumes,
    ApiExtraModels,
    ApiOkResponse,
    ApiOperation,
    ApiTags,
} from '@nestjs/swagger'
import {Request, Response as ExpressResponse} from 'express'

import {SubscriberPreferenceResponseDto} from './dto/preference-response.dto'
import {SubscriberPreferenceSearchDto} from './dto/preference-search.dto'
import {SubscriberPreferenceService} from './preference.service'

import {JournalResponseDto} from '~/api/journals/dto/journal-response.dto'
import {JournalService} from '~/api/journals/journal.service'
import {RbacRole} from '~/config/constants.config'
import {CrudController} from '~/controllers/crud.controller'
import {ApiPaginatedResponse} from '~/decorators/api-paginated-response.decorator'
import {ApiPutBody} from '~/decorators/api-put-body.decorator'
import {ApiSearchQuery} from '~/decorators/api-search-query.decorator'
import {Auth} from '~/decorators/auth.decorator'
import {lazyFieldItems} from '~/decorators/lazy.decorator'
import {Transactional} from '~/decorators/transactional.decorator'
import {PatchDto} from '~/dto/patch.dto'
import {Dictionary} from '~/helpers/dictionary.helper'
import {Operation} from '~/helpers/patch.helper'
import {PREFERENCE_PATCH_MEMBERS} from '~/helpers/preference.helper'
import {SearchLogic} from '~/helpers/search-logic.helper'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {LoggerService} from '~/logger/logger.service'
import {ParseIdDictionary} from '~/pipes/parse-id-dictionary.pipe'
import {ParsePatchPipe} from '~/pipes/parse-patch.pipe'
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
export class SubscriberPreferenceController extends CrudController<object, SubscriberPreferenceResponseDto> {
    private readonly log = new LoggerService(SubscriberPreferenceController.name)

    constructor(
        private readonly preferenceService: SubscriberPreferenceService,
        private readonly journalService: JournalService,
    ) {
        super(resourceName, preferenceService, journalService)
    }

    @Get('preferences')
    @ApiOperation({summary: 'List the preferences of all subscribers'})
    @ApiSearchQuery(SearchLogic, SubscriberPreferenceSearchDto)
    @ApiPaginatedResponse(SubscriberPreferenceResponseDto)
    async readAll(@Req() req: Request): Promise<[SubscriberPreferenceResponseDto[], number]> {
        this.log.debug({message: 'fetch all subscriber preferences', func: this.readAll.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        const [result, totalCount] = await this.preferenceService.readAll(sr)
        return [result.map(preferences => new SubscriberPreferenceResponseDto(preferences)), totalCount]
    }

    @Get(':subscriberId/preferences')
    @ApiOperation({summary: 'Get the preferences of a subscriber'})
    @ApiOkResponse({
        type: SubscriberPreferenceResponseDto,
    })
    async read(@Param('subscriberId', ParseIntPipe) subscriberId: number, @Req() req: Request): Promise<SubscriberPreferenceResponseDto> {
        this.log.debug({message: 'fetch subscriber preferences by id', func: this.read.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        return new SubscriberPreferenceResponseDto(await this.preferenceService.read(subscriberId, sr))
    }

    @Get(':subscriberId/preferences/@:field')
    async readField(
        @Param('subscriberId', ParseIntPipe) subscriberId: number,
        @Param('field') field: string,
        @Req() req: Request,
        @Response({passthrough: true}) res: ExpressResponse,
    ): Promise<[object[], number] | PreferenceBlobResponseDto | StreamableFile> {
        this.log.debug({message: 'fetch subscriber preference field by id', func: this.readField.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        const result = await this.preferenceService.readField(subscriberId, field, sr,
            preferences => new SubscriberPreferenceResponseDto(preferences))
        if (!Array.isArray(result))
            return preferenceBlobResponse(result, req, res)
        const [items, totalCount] = result
        return [lazyFieldItems(SubscriberPreferenceResponseDto, field, items), totalCount]
    }

    @Put(':subscriberId/preferences')
    @ApiOperation({summary: 'Replace the preferences of a subscriber'})
    @ApiBody({type: SubscriberPreferenceResponseDto})
    @ApiOkResponse({
        type: SubscriberPreferenceResponseDto,
    })
    @Transactional()
    async update(
        @Param('subscriberId', ParseIntPipe) subscriberId: number,
        @Body() body: Record<string, unknown>,
        @Req() req: Request,
    ): Promise<SubscriberPreferenceResponseDto> {
        this.log.debug({message: 'update subscriber preferences by id', func: this.update.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        await this.preferenceService.update(new Dictionary<unknown>(`${subscriberId}`, body), sr)
        return await this.readAndJournal(subscriberId, sr)
    }

    @Put('preferences')
    @ApiOperation({summary: 'Replace the preferences of several subscribers'})
    @ApiPutBody(SubscriberPreferenceResponseDto)
    @Transactional()
    async updateMany(
        @Body(new ParseIdDictionary({items: Object})) bodies: Dictionary<unknown>,
        @Req() req: Request,
    ): Promise<number[]> {
        this.log.debug({message: 'update subscriber preferences bulk', func: this.updateMany.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        return await this.preferenceService.update(bodies, sr)
    }

    @Patch(':subscriberId/preferences')
    @ApiOperation({summary: 'Change the preferences of a subscriber'})
    @ApiConsumes('application/json-patch+json')
    @ApiBody({
        type: [PatchDto],
    })
    @ApiOkResponse({
        type: SubscriberPreferenceResponseDto,
    })
    @Transactional()
    async adjust(
        @Param('subscriberId', ParseIntPipe) subscriberId: number,
        @Body(new ParsePatchPipe(PREFERENCE_PATCH_MEMBERS)) patch: Operation[],
        @Req() req: Request,
    ): Promise<SubscriberPreferenceResponseDto> {
        this.log.debug({message: 'patch subscriber preferences by id', func: this.adjust.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        await this.preferenceService.adjust(new Dictionary<Operation[]>(`${subscriberId}`, patch), sr)
        return await this.readAndJournal(subscriberId, sr)
    }

    @Patch('preferences')
    @ApiOperation({summary: 'Change the preferences of several subscribers'})
    @ApiConsumes('application/json-patch+json')
    @ApiPutBody(PatchDto)
    @Transactional()
    async adjustMany(
        @Body(new ParseIdDictionary({items: PatchDto, valueIsArray: true, patchMembers: PREFERENCE_PATCH_MEMBERS})) patches: Dictionary<Operation[]>,
        @Req() req: Request,
    ): Promise<number[]> {
        this.log.debug({message: 'patch subscriber preferences bulk', func: this.adjustMany.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        return await this.preferenceService.adjust(patches, sr)
    }

    @Get(':subscriberId/preferences/journal')
    @ApiOperation({summary: 'Journal of the preferences of a subscriber'})
    @ApiOkResponse({
        type: [JournalResponseDto],
    })
    async journal(@Param('subscriberId', ParseIntPipe) subscriberId: number, @Req() req: Request): Promise<[JournalResponseDto[], number]> {
        this.log.debug({message: 'read subscriber preferences journal by id', func: this.journal.name, url: req.url, method: req.method})
        return super.journal(subscriberId, req)
    }

    private async readAndJournal(subscriberId: number, sr: ServiceRequest): Promise<SubscriberPreferenceResponseDto> {
        const response = new SubscriberPreferenceResponseDto(await this.preferenceService.read(subscriberId, sr))
        await this.journalService.writeJournal(sr, subscriberId, response)
        return response
    }
}

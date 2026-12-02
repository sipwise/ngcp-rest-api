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

import {ResellerPreferenceResponseDto} from './dto/preference-response.dto'
import {ResellerPreferenceSearchDto} from './dto/preference-search.dto'
import {ResellerPreferenceService} from './preference.service'

import {JournalResponseDto} from '~/api/journals/dto/journal-response.dto'
import {JournalService} from '~/api/journals/journal.service'
import {License as LicenseType, RbacRole} from '~/config/constants.config'
import {CrudController} from '~/controllers/crud.controller'
import {ApiPaginatedResponse} from '~/decorators/api-paginated-response.decorator'
import {ApiPutBody} from '~/decorators/api-put-body.decorator'
import {ApiSearchQuery} from '~/decorators/api-search-query.decorator'
import {Auth} from '~/decorators/auth.decorator'
import {lazyFieldItems} from '~/decorators/lazy.decorator'
import {License} from '~/decorators/license.decorator'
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

const resourceName = 'resellers'

@Auth(
    RbacRole.system,
    RbacRole.admin,
    RbacRole.reseller,
)
@ApiTags('Reseller')
@ApiExtraModels(PreferenceBlobResponseDto, PreferenceBlobReferenceDto)
@Controller(resourceName)
@License(LicenseType.reseller)
export class ResellerPreferenceController extends CrudController<object, ResellerPreferenceResponseDto> {
    private readonly log = new LoggerService(ResellerPreferenceController.name)

    constructor(
        private readonly preferenceService: ResellerPreferenceService,
        private readonly journalService: JournalService,
    ) {
        super(resourceName, preferenceService, journalService)
    }

    @Get('preferences')
    @ApiOperation({summary: 'List the preferences of all resellers'})
    @ApiSearchQuery(SearchLogic, ResellerPreferenceSearchDto)
    @ApiPaginatedResponse(ResellerPreferenceResponseDto)
    async readAll(@Req() req: Request): Promise<[ResellerPreferenceResponseDto[], number]> {
        this.log.debug({message: 'fetch all reseller preferences', func: this.readAll.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        const [result, totalCount] = await this.preferenceService.readAll(sr)
        return [result.map(preferences => new ResellerPreferenceResponseDto(preferences)), totalCount]
    }

    @Get(':resellerId/preferences')
    @ApiOperation({summary: 'Get the preferences of a reseller'})
    @ApiOkResponse({
        type: ResellerPreferenceResponseDto,
    })
    async read(@Param('resellerId', ParseIntPipe) resellerId: number, @Req() req: Request): Promise<ResellerPreferenceResponseDto> {
        this.log.debug({message: 'fetch reseller preferences by id', func: this.read.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        return new ResellerPreferenceResponseDto(await this.preferenceService.read(resellerId, sr))
    }

    @Get(':resellerId/preferences/@:field')
    async readField(
        @Param('resellerId', ParseIntPipe) resellerId: number,
        @Param('field') field: string,
        @Req() req: Request,
        @Response({passthrough: true}) res: ExpressResponse,
    ): Promise<[object[], number] | PreferenceBlobResponseDto | StreamableFile> {
        this.log.debug({message: 'fetch reseller preference field by id', func: this.readField.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        const result = await this.preferenceService.readField(resellerId, field, sr,
            preferences => new ResellerPreferenceResponseDto(preferences))
        if (!Array.isArray(result))
            return preferenceBlobResponse(result, req, res)
        const [items, totalCount] = result
        return [lazyFieldItems(ResellerPreferenceResponseDto, field, items), totalCount]
    }

    @Put(':resellerId/preferences')
    @ApiOperation({summary: 'Replace the preferences of a reseller'})
    @ApiBody({type: ResellerPreferenceResponseDto})
    @ApiOkResponse({
        type: ResellerPreferenceResponseDto,
    })
    @Transactional()
    async update(
        @Param('resellerId', ParseIntPipe) resellerId: number,
        @Body() body: Record<string, unknown>,
        @Req() req: Request,
    ): Promise<ResellerPreferenceResponseDto> {
        this.log.debug({message: 'update reseller preferences by id', func: this.update.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        await this.preferenceService.update(new Dictionary<unknown>(`${resellerId}`, body), sr)
        return await this.readAndJournal(resellerId, sr)
    }

    @Put('preferences')
    @ApiOperation({summary: 'Replace the preferences of several resellers'})
    @ApiPutBody(ResellerPreferenceResponseDto)
    @Transactional()
    async updateMany(
        @Body(new ParseIdDictionary({items: Object})) bodies: Dictionary<unknown>,
        @Req() req: Request,
    ): Promise<number[]> {
        this.log.debug({message: 'update reseller preferences bulk', func: this.updateMany.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        return await this.preferenceService.update(bodies, sr)
    }

    @Patch(':resellerId/preferences')
    @ApiOperation({summary: 'Change the preferences of a reseller'})
    @ApiConsumes('application/json-patch+json')
    @ApiBody({
        type: [PatchDto],
    })
    @ApiOkResponse({
        type: ResellerPreferenceResponseDto,
    })
    @Transactional()
    async adjust(
        @Param('resellerId', ParseIntPipe) resellerId: number,
        @Body(new ParsePatchPipe(PREFERENCE_PATCH_MEMBERS)) patch: Operation[],
        @Req() req: Request,
    ): Promise<ResellerPreferenceResponseDto> {
        this.log.debug({message: 'patch reseller preferences by id', func: this.adjust.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        await this.preferenceService.adjust(new Dictionary<Operation[]>(`${resellerId}`, patch), sr)
        return await this.readAndJournal(resellerId, sr)
    }

    @Patch('preferences')
    @ApiOperation({summary: 'Change the preferences of several resellers'})
    @ApiConsumes('application/json-patch+json')
    @ApiPutBody(PatchDto)
    @Transactional()
    async adjustMany(
        @Body(new ParseIdDictionary({items: PatchDto, valueIsArray: true, patchMembers: PREFERENCE_PATCH_MEMBERS})) patches: Dictionary<Operation[]>,
        @Req() req: Request,
    ): Promise<number[]> {
        this.log.debug({message: 'patch reseller preferences bulk', func: this.adjustMany.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        return await this.preferenceService.adjust(patches, sr)
    }

    @Get(':resellerId/preferences/journal')
    @ApiOperation({summary: 'Journal of the preferences of a reseller'})
    @ApiOkResponse({
        type: [JournalResponseDto],
    })
    async journal(@Param('resellerId', ParseIntPipe) resellerId: number, @Req() req: Request): Promise<[JournalResponseDto[], number]> {
        this.log.debug({message: 'read reseller preferences journal by id', func: this.journal.name, url: req.url, method: req.method})
        return super.journal(resellerId, req)
    }

    private async readAndJournal(resellerId: number, sr: ServiceRequest): Promise<ResellerPreferenceResponseDto> {
        const response = new ResellerPreferenceResponseDto(await this.preferenceService.read(resellerId, sr))
        await this.journalService.writeJournal(sr, resellerId, response)
        return response
    }
}

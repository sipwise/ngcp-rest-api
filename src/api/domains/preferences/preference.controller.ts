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

import {DomainPreferenceResponseDto} from './dto/preference-response.dto'
import {DomainPreferenceSearchDto} from './dto/preference-search.dto'
import {DomainPreferenceService} from './preference.service'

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

const resourceName = 'domains'

@Auth(
    RbacRole.system,
    RbacRole.admin,
    RbacRole.reseller,
)
@ApiTags('Domain')
@ApiExtraModels(PreferenceBlobResponseDto, PreferenceBlobReferenceDto)
@Controller(resourceName)
export class DomainPreferenceController extends CrudController<object, DomainPreferenceResponseDto> {
    private readonly log = new LoggerService(DomainPreferenceController.name)

    constructor(
        private readonly preferenceService: DomainPreferenceService,
        private readonly journalService: JournalService,
    ) {
        super(resourceName, preferenceService, journalService)
    }

    @Get('preferences')
    @ApiOperation({summary: 'List the preferences of all domains'})
    @ApiSearchQuery(SearchLogic, DomainPreferenceSearchDto)
    @ApiPaginatedResponse(DomainPreferenceResponseDto)
    async readAll(@Req() req: Request): Promise<[DomainPreferenceResponseDto[], number]> {
        this.log.debug({message: 'fetch all domain preferences', func: this.readAll.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        const [result, totalCount] = await this.preferenceService.readAll(sr)
        return [result.map(preferences => new DomainPreferenceResponseDto(preferences)), totalCount]
    }

    @Get(':domainId/preferences')
    @ApiOperation({summary: 'Get the preferences of a domain'})
    @ApiOkResponse({
        type: DomainPreferenceResponseDto,
    })
    async read(@Param('domainId', ParseIntPipe) domainId: number, @Req() req: Request): Promise<DomainPreferenceResponseDto> {
        this.log.debug({message: 'fetch domain preferences by id', func: this.read.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        return new DomainPreferenceResponseDto(await this.preferenceService.read(domainId, sr))
    }

    @Get(':domainId/preferences/@:field')
    async readField(
        @Param('domainId', ParseIntPipe) domainId: number,
        @Param('field') field: string,
        @Req() req: Request,
        @Response({passthrough: true}) res: ExpressResponse,
    ): Promise<[object[], number] | PreferenceBlobResponseDto | StreamableFile> {
        this.log.debug({message: 'fetch domain preference field by id', func: this.readField.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        const result = await this.preferenceService.readField(domainId, field, sr,
            preferences => new DomainPreferenceResponseDto(preferences))
        if (!Array.isArray(result))
            return preferenceBlobResponse(result, req, res)
        const [items, totalCount] = result
        return [lazyFieldItems(DomainPreferenceResponseDto, field, items), totalCount]
    }

    @Put(':domainId/preferences')
    @ApiOperation({summary: 'Replace the preferences of a domain'})
    @ApiBody({type: DomainPreferenceResponseDto})
    @ApiOkResponse({
        type: DomainPreferenceResponseDto,
    })
    @Transactional()
    async update(
        @Param('domainId', ParseIntPipe) domainId: number,
        @Body() body: Record<string, unknown>,
        @Req() req: Request,
    ): Promise<DomainPreferenceResponseDto> {
        this.log.debug({message: 'update domain preferences by id', func: this.update.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        await this.preferenceService.update(new Dictionary<unknown>(`${domainId}`, body), sr)
        return await this.readAndJournal(domainId, sr)
    }

    @Put('preferences')
    @ApiOperation({summary: 'Replace the preferences of several domains'})
    @ApiPutBody(DomainPreferenceResponseDto)
    @Transactional()
    async updateMany(
        @Body(new ParseIdDictionary({items: Object})) bodies: Dictionary<unknown>,
        @Req() req: Request,
    ): Promise<number[]> {
        this.log.debug({message: 'update domain preferences bulk', func: this.updateMany.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        return await this.preferenceService.update(bodies, sr)
    }

    @Patch(':domainId/preferences')
    @ApiOperation({summary: 'Change the preferences of a domain'})
    @ApiConsumes('application/json-patch+json')
    @ApiBody({
        type: [PatchDto],
    })
    @ApiOkResponse({
        type: DomainPreferenceResponseDto,
    })
    @Transactional()
    async adjust(
        @Param('domainId', ParseIntPipe) domainId: number,
        @Body(new ParsePatchPipe(PREFERENCE_PATCH_MEMBERS)) patch: Operation[],
        @Req() req: Request,
    ): Promise<DomainPreferenceResponseDto> {
        this.log.debug({message: 'patch domain preferences by id', func: this.adjust.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        await this.preferenceService.adjust(new Dictionary<Operation[]>(`${domainId}`, patch), sr)
        return await this.readAndJournal(domainId, sr)
    }

    @Patch('preferences')
    @ApiOperation({summary: 'Change the preferences of several domains'})
    @ApiConsumes('application/json-patch+json')
    @ApiPutBody(PatchDto)
    @Transactional()
    async adjustMany(
        @Body(new ParseIdDictionary({items: PatchDto, valueIsArray: true, patchMembers: PREFERENCE_PATCH_MEMBERS})) patches: Dictionary<Operation[]>,
        @Req() req: Request,
    ): Promise<number[]> {
        this.log.debug({message: 'patch domain preferences bulk', func: this.adjustMany.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        return await this.preferenceService.adjust(patches, sr)
    }

    @Get(':domainId/preferences/journal')
    @ApiOperation({summary: 'Journal of the preferences of a domain'})
    @ApiOkResponse({
        type: [JournalResponseDto],
    })
    async journal(@Param('domainId', ParseIntPipe) domainId: number, @Req() req: Request): Promise<[JournalResponseDto[], number]> {
        this.log.debug({message: 'read domain preferences journal by id', func: this.journal.name, url: req.url, method: req.method})
        return super.journal(domainId, req)
    }

    private async readAndJournal(domainId: number, sr: ServiceRequest): Promise<DomainPreferenceResponseDto> {
        const response = new DomainPreferenceResponseDto(await this.preferenceService.read(domainId, sr))
        await this.journalService.writeJournal(sr, domainId, response)
        return response
    }
}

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

import {PeeringServerPreferenceResponseDto} from './dto/preference-response.dto'
import {PeeringServerPreferenceSearchDto} from './dto/preference-search.dto'
import {PeeringServerPreferenceService} from './preference.service'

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

const resourceName = 'peerings/groups/servers'

@Auth(
    RbacRole.system,
    RbacRole.admin,
)
@ApiTags('Peering')
@ApiExtraModels(PreferenceBlobResponseDto, PreferenceBlobReferenceDto)
@Controller(resourceName)
export class PeeringServerPreferenceController extends CrudController<object, PeeringServerPreferenceResponseDto> {
    private readonly log = new LoggerService(PeeringServerPreferenceController.name)

    constructor(
        private readonly preferenceService: PeeringServerPreferenceService,
        private readonly journalService: JournalService,
    ) {
        super(resourceName, preferenceService, journalService)
    }

    @Get('preferences')
    @ApiOperation({summary: 'List the preferences of all peering servers'})
    @ApiSearchQuery(SearchLogic, PeeringServerPreferenceSearchDto)
    @ApiPaginatedResponse(PeeringServerPreferenceResponseDto)
    async readAll(@Req() req: Request): Promise<[PeeringServerPreferenceResponseDto[], number]> {
        this.log.debug({message: 'fetch all peering server preferences', func: this.readAll.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        const [result, totalCount] = await this.preferenceService.readAll(sr)
        return [result.map(preferences => new PeeringServerPreferenceResponseDto(preferences)), totalCount]
    }

    @Get(':serverId/preferences')
    @ApiOperation({summary: 'Get the preferences of a peering server'})
    @ApiOkResponse({
        type: PeeringServerPreferenceResponseDto,
    })
    async read(@Param('serverId', ParseIntPipe) serverId: number, @Req() req: Request): Promise<PeeringServerPreferenceResponseDto> {
        this.log.debug({message: 'fetch peering server preferences by id', func: this.read.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        return new PeeringServerPreferenceResponseDto(await this.preferenceService.read(serverId, sr))
    }

    @Get(':serverId/preferences/@:field')
    async readField(
        @Param('serverId', ParseIntPipe) serverId: number,
        @Param('field') field: string,
        @Req() req: Request,
        @Response({passthrough: true}) res: ExpressResponse,
    ): Promise<[object[], number] | PreferenceBlobResponseDto | StreamableFile> {
        this.log.debug({message: 'fetch peering server preference field by id', func: this.readField.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        const result = await this.preferenceService.readField(serverId, field, sr,
            preferences => new PeeringServerPreferenceResponseDto(preferences))
        if (!Array.isArray(result))
            return preferenceBlobResponse(result, req, res)
        const [items, totalCount] = result
        return [lazyFieldItems(PeeringServerPreferenceResponseDto, field, items), totalCount]
    }

    @Put(':serverId/preferences')
    @ApiOperation({summary: 'Replace the preferences of a peering server'})
    @ApiBody({type: PeeringServerPreferenceResponseDto})
    @ApiOkResponse({
        type: PeeringServerPreferenceResponseDto,
    })
    @Transactional()
    async update(
        @Param('serverId', ParseIntPipe) serverId: number,
        @Body() body: Record<string, unknown>,
        @Req() req: Request,
    ): Promise<PeeringServerPreferenceResponseDto> {
        this.log.debug({message: 'update peering server preferences by id', func: this.update.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        await this.preferenceService.update(new Dictionary<unknown>(`${serverId}`, body), sr)
        return await this.readAndJournal(serverId, sr)
    }

    @Put('preferences')
    @ApiOperation({summary: 'Replace the preferences of several peering servers'})
    @ApiPutBody(PeeringServerPreferenceResponseDto)
    @Transactional()
    async updateMany(
        @Body(new ParseIdDictionary({items: Object})) bodies: Dictionary<unknown>,
        @Req() req: Request,
    ): Promise<number[]> {
        this.log.debug({message: 'update peering server preferences bulk', func: this.updateMany.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        return await this.preferenceService.update(bodies, sr)
    }

    @Patch(':serverId/preferences')
    @ApiOperation({summary: 'Change the preferences of a peering server'})
    @ApiConsumes('application/json-patch+json')
    @ApiBody({
        type: [PatchDto],
    })
    @ApiOkResponse({
        type: PeeringServerPreferenceResponseDto,
    })
    @Transactional()
    async adjust(
        @Param('serverId', ParseIntPipe) serverId: number,
        @Body(new ParsePatchPipe(PREFERENCE_PATCH_MEMBERS)) patch: Operation[],
        @Req() req: Request,
    ): Promise<PeeringServerPreferenceResponseDto> {
        this.log.debug({message: 'patch peering server preferences by id', func: this.adjust.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        await this.preferenceService.adjust(new Dictionary<Operation[]>(`${serverId}`, patch), sr)
        return await this.readAndJournal(serverId, sr)
    }

    @Patch('preferences')
    @ApiOperation({summary: 'Change the preferences of several peering servers'})
    @ApiConsumes('application/json-patch+json')
    @ApiPutBody(PatchDto)
    @Transactional()
    async adjustMany(
        @Body(new ParseIdDictionary({items: PatchDto, valueIsArray: true, patchMembers: PREFERENCE_PATCH_MEMBERS})) patches: Dictionary<Operation[]>,
        @Req() req: Request,
    ): Promise<number[]> {
        this.log.debug({message: 'patch peering server preferences bulk', func: this.adjustMany.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        return await this.preferenceService.adjust(patches, sr)
    }

    @Get(':serverId/preferences/journal')
    @ApiOperation({summary: 'Journal of the preferences of a peering server'})
    @ApiOkResponse({
        type: [JournalResponseDto],
    })
    async journal(@Param('serverId', ParseIntPipe) serverId: number, @Req() req: Request): Promise<[JournalResponseDto[], number]> {
        this.log.debug({message: 'read peering server preferences journal by id', func: this.journal.name, url: req.url, method: req.method})
        return super.journal(serverId, req)
    }

    private async readAndJournal(serverId: number, sr: ServiceRequest): Promise<PeeringServerPreferenceResponseDto> {
        const response = new PeeringServerPreferenceResponseDto(await this.preferenceService.read(serverId, sr))
        await this.journalService.writeJournal(sr, serverId, response)
        return response
    }
}

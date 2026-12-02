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

import {CustomerPreferenceResponseDto} from './dto/preference-response.dto'
import {CustomerPreferenceSearchDto} from './dto/preference-search.dto'
import {CustomerPreferenceService} from './preference.service'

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

const resourceName = 'customers'

@Auth(
    RbacRole.system,
    RbacRole.admin,
    RbacRole.reseller,
    RbacRole.ccareadmin,
    RbacRole.ccare,
    RbacRole.subscriberadmin,
)
@ApiTags('Customer')
@ApiExtraModels(PreferenceBlobResponseDto, PreferenceBlobReferenceDto)
@Controller(resourceName)
export class CustomerPreferenceController extends CrudController<object, CustomerPreferenceResponseDto> {
    private readonly log = new LoggerService(CustomerPreferenceController.name)

    constructor(
        private readonly preferenceService: CustomerPreferenceService,
        private readonly journalService: JournalService,
    ) {
        super(resourceName, preferenceService, journalService)
    }

    @Get('preferences')
    @ApiOperation({summary: 'List the preferences of all customers'})
    @ApiSearchQuery(SearchLogic, CustomerPreferenceSearchDto)
    @ApiPaginatedResponse(CustomerPreferenceResponseDto)
    async readAll(@Req() req: Request): Promise<[CustomerPreferenceResponseDto[], number]> {
        this.log.debug({message: 'fetch all customer preferences', func: this.readAll.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        const [result, totalCount] = await this.preferenceService.readAll(sr)
        return [result.map(preferences => new CustomerPreferenceResponseDto(preferences)), totalCount]
    }

    @Get(':customerId/preferences')
    @ApiOperation({summary: 'Get the preferences of a customer'})
    @ApiOkResponse({
        type: CustomerPreferenceResponseDto,
    })
    async read(@Param('customerId', ParseIntPipe) customerId: number, @Req() req: Request): Promise<CustomerPreferenceResponseDto> {
        this.log.debug({message: 'fetch customer preferences by id', func: this.read.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        return new CustomerPreferenceResponseDto(await this.preferenceService.read(customerId, sr))
    }

    @Get(':customerId/preferences/@:field')
    async readField(
        @Param('customerId', ParseIntPipe) customerId: number,
        @Param('field') field: string,
        @Req() req: Request,
        @Response({passthrough: true}) res: ExpressResponse,
    ): Promise<[object[], number] | PreferenceBlobResponseDto | StreamableFile> {
        this.log.debug({message: 'fetch customer preference field by id', func: this.readField.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        const result = await this.preferenceService.readField(customerId, field, sr,
            preferences => new CustomerPreferenceResponseDto(preferences))
        if (!Array.isArray(result))
            return preferenceBlobResponse(result, req, res)
        const [items, totalCount] = result
        return [lazyFieldItems(CustomerPreferenceResponseDto, field, items), totalCount]
    }

    @Put(':customerId/preferences')
    @ApiOperation({summary: 'Replace the preferences of a customer'})
    @ApiBody({type: CustomerPreferenceResponseDto})
    @ApiOkResponse({
        type: CustomerPreferenceResponseDto,
    })
    @Transactional()
    async update(
        @Param('customerId', ParseIntPipe) customerId: number,
        @Body() body: Record<string, unknown>,
        @Req() req: Request,
    ): Promise<CustomerPreferenceResponseDto> {
        this.log.debug({message: 'update customer preferences by id', func: this.update.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        await this.preferenceService.update(new Dictionary<unknown>(`${customerId}`, body), sr)
        return await this.readAndJournal(customerId, sr)
    }

    @Put('preferences')
    @ApiOperation({summary: 'Replace the preferences of several customers'})
    @ApiPutBody(CustomerPreferenceResponseDto)
    @Transactional()
    async updateMany(
        @Body(new ParseIdDictionary({items: Object})) bodies: Dictionary<unknown>,
        @Req() req: Request,
    ): Promise<number[]> {
        this.log.debug({message: 'update customer preferences bulk', func: this.updateMany.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        return await this.preferenceService.update(bodies, sr)
    }

    @Patch(':customerId/preferences')
    @ApiOperation({summary: 'Change the preferences of a customer'})
    @ApiConsumes('application/json-patch+json')
    @ApiBody({
        type: [PatchDto],
    })
    @ApiOkResponse({
        type: CustomerPreferenceResponseDto,
    })
    @Transactional()
    async adjust(
        @Param('customerId', ParseIntPipe) customerId: number,
        @Body(new ParsePatchPipe(PREFERENCE_PATCH_MEMBERS)) patch: Operation[],
        @Req() req: Request,
    ): Promise<CustomerPreferenceResponseDto> {
        this.log.debug({message: 'patch customer preferences by id', func: this.adjust.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        await this.preferenceService.adjust(new Dictionary<Operation[]>(`${customerId}`, patch), sr)
        return await this.readAndJournal(customerId, sr)
    }

    @Patch('preferences')
    @ApiOperation({summary: 'Change the preferences of several customers'})
    @ApiConsumes('application/json-patch+json')
    @ApiPutBody(PatchDto)
    @Transactional()
    async adjustMany(
        @Body(new ParseIdDictionary({items: PatchDto, valueIsArray: true, patchMembers: PREFERENCE_PATCH_MEMBERS})) patches: Dictionary<Operation[]>,
        @Req() req: Request,
    ): Promise<number[]> {
        this.log.debug({message: 'patch customer preferences bulk', func: this.adjustMany.name, url: req.url, method: req.method})
        const sr = new ServiceRequest(req)
        return await this.preferenceService.adjust(patches, sr)
    }

    @Get(':customerId/preferences/journal')
    @ApiOperation({summary: 'Journal of the preferences of a customer'})
    @ApiOkResponse({
        type: [JournalResponseDto],
    })
    async journal(@Param('customerId', ParseIntPipe) customerId: number, @Req() req: Request): Promise<[JournalResponseDto[], number]> {
        this.log.debug({message: 'read customer preferences journal by id', func: this.journal.name, url: req.url, method: req.method})
        return super.journal(customerId, req)
    }

    private async readAndJournal(customerId: number, sr: ServiceRequest): Promise<CustomerPreferenceResponseDto> {
        const response = new CustomerPreferenceResponseDto(await this.preferenceService.read(customerId, sr))
        await this.journalService.writeJournal(sr, customerId, response)
        return response
    }
}

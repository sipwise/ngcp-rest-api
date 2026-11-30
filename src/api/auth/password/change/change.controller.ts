import {Body, Controller, Post, Req} from '@nestjs/common'
import {ApiBody, ApiOperation, ApiTags} from '@nestjs/swagger'
import {Request} from 'express'

import {AuthPasswordChangeService} from './change.service'
import {PasswordChangeRequestDto} from './dto/change-request.dto'
import {PasswordChangeResponseDto} from './dto/change-response.dto'

import {JournalService} from '~/api/journals/journal.service'
import {CrudController} from '~/controllers/crud.controller'
import {ApiCreatedResponse} from '~/decorators/api-created-response.decorator'
import {AuthOptions} from '~/decorators/auth-options.decorator'
import {Auth} from '~/decorators/auth.decorator'
import {NoExpand} from '~/decorators/expand.decorator'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {LoggerService} from '~/logger/logger.service'

const resourceName = 'auth/password/change'

@ApiTags('Auth')
@NoExpand()
@Controller(resourceName)
@AuthOptions({skipMaxAge: true, skipReadOnly: true})
@Auth()
export class AuthPasswordChangeController extends CrudController<PasswordChangeRequestDto, PasswordChangeResponseDto> {
    private readonly log = new LoggerService(AuthPasswordChangeController.name)

    constructor(
        private readonly authService: AuthPasswordChangeService,
        private readonly journalService: JournalService,
    ) {
        super(resourceName, authService, journalService)
    }

    @Post()
    @ApiOperation({summary: 'Change the password of the authenticated user'})
    @ApiCreatedResponse(PasswordChangeResponseDto)
    @ApiBody({
        type: PasswordChangeRequestDto,
        isArray: false,
    })
    async createPasswordChange(
        @Body() createDto: PasswordChangeRequestDto,
        @Req() req: Request,
    ): Promise<PasswordChangeResponseDto> {
        this.log.debug({
            message: 'change password',
            func: this.create.name,
            url: req.url,
            method: req.method,
        })
        const sr = new ServiceRequest(req)
        await this.authService.changePassword(sr, sr.user.id, createDto.new_password, sr.realm)
        const response = new PasswordChangeResponseDto()
        await this.journalService.writeJournal(sr, sr.user.id, response)
        return response
    }
}

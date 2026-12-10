import {Inject, Injectable} from '@nestjs/common'

import {TimezoneMariadbRepository} from './repositories/timezone.mariadb.repository'

import {ServiceRequest} from '~/interfaces/service-request.interface'
import {LoggerService} from '~/logger/logger.service'

@Injectable()
export class TimezoneService {
    private readonly log = new LoggerService(TimezoneService.name)
    constructor(
        @Inject(TimezoneMariadbRepository) private readonly timezoneRepo: TimezoneMariadbRepository,
    ) {
    }

    async readAll(sr: ServiceRequest): Promise<[string[], number]> {
        this.log.debug({message: 'read all timezones', func: this.readAll.name, user: sr.user.username})
        return await this.timezoneRepo.readAll(sr)
    }
}

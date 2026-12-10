import {Injectable} from '@nestjs/common'

import {TimezoneSearchDto} from '~/api/timezones/dto/timezone-search.dto'
import {db} from '~/entities'
import {addTiebreakerOrder, configureQueryBuilder} from '~/helpers/query-builder.helper'
import {SearchLogic} from '~/helpers/search-logic.helper'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {LoggerService} from '~/logger/logger.service'
import {MariaDbRepository} from '~/repositories/mariadb.repository'

@Injectable()
export class TimezoneMariadbRepository extends MariaDbRepository {

    private readonly log = new LoggerService(TimezoneMariadbRepository.name)

    async readAll(sr: ServiceRequest): Promise<[string[], number]> {
        this.log.debug({message: 'read all timezones', func: this.readAll.name, user: sr.user.username})
        const queryBuilder = db.billing.VTimezone.createQueryBuilder('timezone')
        configureQueryBuilder(
            queryBuilder,
            sr.query,
            new SearchLogic(sr, Object.keys(new TimezoneSearchDto())),
        )
        addTiebreakerOrder(queryBuilder, ['timezone.name'])
        const [result, totalCount] = await queryBuilder.getManyAndCount()
        return [result.map(timezone => timezone.name), totalCount]
    }
}

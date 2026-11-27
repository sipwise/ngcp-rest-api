import {Module} from '@nestjs/common'

import {StatisticsMariadbRepository} from './repositories/statistics.mariadb.repository'
import {StatisticsController} from './statistics.controller'
import {StatisticsService} from './statistics.service'

@Module({
    providers: [StatisticsService, StatisticsMariadbRepository],
    controllers: [StatisticsController],
})
export class StatisticsModule {
}

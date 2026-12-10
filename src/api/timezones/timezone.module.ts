import {Module} from '@nestjs/common'

import {TimezoneMariadbRepository} from './repositories/timezone.mariadb.repository'
import {TimezoneController} from './timezone.controller'
import {TimezoneService} from './timezone.service'

@Module({
    providers: [TimezoneService, TimezoneMariadbRepository],
    controllers: [TimezoneController],
})
export class TimezoneModule {
}

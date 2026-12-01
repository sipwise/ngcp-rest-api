import {Module,forwardRef} from '@nestjs/common'

import {PeeringGroupServerMariadbRepository} from './repositories/server.mariadb.repository'
import {PeeringGroupServerRedisRepository} from './repositories/server.redis.repository'
import {PeeringGroupServerController} from './server.controller'
import {PeeringGroupServerService} from './server.service'

import {JournalModule} from '~/api/journals/journal.module'
import {TaskAgentModule} from '~/helpers/task-agent.module'

@Module({
    imports: [
        JournalModule,
        forwardRef(() => TaskAgentModule),
    ],
    controllers: [PeeringGroupServerController],
    providers: [
        PeeringGroupServerService,
        PeeringGroupServerMariadbRepository,
        PeeringGroupServerRedisRepository,
    ],
})
export class PeeringGroupServerModule {
}

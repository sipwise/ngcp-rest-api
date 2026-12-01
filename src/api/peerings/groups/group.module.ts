import {Module,forwardRef} from '@nestjs/common'

import {PeeringGroupController} from './group.controller'
import {PeeringGroupService} from './group.service'
import {PeeringGroupMariadbRepository} from './repositories/group.mariadb.repository'
import {PeeringGroupRedisRepository} from './repositories/group.redis.repository'

import {JournalModule} from '~/api/journals/journal.module'
import {TaskAgentModule} from '~/helpers/task-agent.module'

@Module({
    imports: [
        forwardRef(() => JournalModule),
        forwardRef(() => TaskAgentModule),
    ],
    controllers: [PeeringGroupController],
    providers: [
        PeeringGroupController,
        PeeringGroupService,
        PeeringGroupMariadbRepository,
        PeeringGroupRedisRepository,
    ],
    exports: [
        PeeringGroupController,
        PeeringGroupService,
    ],
})
export class PeeringGroupModule {
}

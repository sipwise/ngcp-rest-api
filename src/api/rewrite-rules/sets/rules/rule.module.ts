import {Module,forwardRef} from '@nestjs/common'

import {RewriteRuleMariadbRepository} from './repositories/rule.mariadb.repository'
import {RewriteRuleRedisRepository} from './repositories/rule.redis.repository'
import {RewriteRuleController} from './rule.controller'
import {RewriteRuleService} from './rule.service'

import {JournalModule} from '~/api/journals/journal.module'
import {RewriteRuleSetMariadbRepository} from '~/api/rewrite-rules/sets/repositories/set.mariadb.repository'
import {TaskAgentModule} from '~/helpers/task-agent.module'

@Module({
    imports: [
        JournalModule,
        forwardRef(() => TaskAgentModule),
    ],
    controllers: [RewriteRuleController],
    providers: [RewriteRuleService, RewriteRuleMariadbRepository, RewriteRuleSetMariadbRepository, RewriteRuleRedisRepository],
})
export class RewriteRuleModule {
}

import {Module} from '@nestjs/common'

import {ResellerPreferenceController} from './preference.controller'
import {ResellerPreferenceService} from './preference.service'
import {ResellerPreferenceMariadbRepository} from './repositories/preference.mariadb.repository'

import {JournalModule} from '~/api/journals/journal.module'
import {PreferenceMetaModule} from '~/api/preferences-meta/preference-meta.module'

@Module({
    imports: [
        JournalModule,
        PreferenceMetaModule,
    ],
    controllers: [ResellerPreferenceController],
    providers: [ResellerPreferenceService, ResellerPreferenceMariadbRepository],
})
export class ResellerPreferenceModule {
}

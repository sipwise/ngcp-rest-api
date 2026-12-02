import {Module} from '@nestjs/common'

import {SubscriberPreferenceController} from './preference.controller'
import {SubscriberPreferenceService} from './preference.service'
import {SubscriberPreferenceMariadbRepository} from './repositories/preference.mariadb.repository'

import {JournalModule} from '~/api/journals/journal.module'
import {PreferenceMetaModule} from '~/api/preferences-meta/preference-meta.module'

@Module({
    imports: [
        JournalModule,
        PreferenceMetaModule,
    ],
    controllers: [SubscriberPreferenceController],
    providers: [SubscriberPreferenceService, SubscriberPreferenceMariadbRepository],
})
export class SubscriberPreferenceModule {
}

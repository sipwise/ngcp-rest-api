import {Module} from '@nestjs/common'

import {DomainPreferenceController} from './preference.controller'
import {DomainPreferenceService} from './preference.service'
import {DomainPreferenceMariadbRepository} from './repositories/preference.mariadb.repository'

import {JournalModule} from '~/api/journals/journal.module'
import {PreferenceMetaModule} from '~/api/preferences-meta/preference-meta.module'

@Module({
    imports: [
        JournalModule,
        PreferenceMetaModule,
    ],
    controllers: [DomainPreferenceController],
    providers: [DomainPreferenceService, DomainPreferenceMariadbRepository],
})
export class DomainPreferenceModule {
}

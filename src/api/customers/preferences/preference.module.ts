import {Module} from '@nestjs/common'

import {CustomerPreferenceController} from './preference.controller'
import {CustomerPreferenceService} from './preference.service'
import {CustomerPreferenceMariadbRepository} from './repositories/preference.mariadb.repository'

import {JournalModule} from '~/api/journals/journal.module'
import {PreferenceMetaModule} from '~/api/preferences-meta/preference-meta.module'

@Module({
    imports: [
        JournalModule,
        PreferenceMetaModule,
    ],
    controllers: [CustomerPreferenceController],
    providers: [CustomerPreferenceService, CustomerPreferenceMariadbRepository],
})
export class CustomerPreferenceModule {
}

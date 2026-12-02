import {Module} from '@nestjs/common'

import {PeeringServerPreferenceController} from './preference.controller'
import {PeeringServerPreferenceService} from './preference.service'
import {PeeringServerPreferenceMariadbRepository} from './repositories/preference.mariadb.repository'

import {JournalModule} from '~/api/journals/journal.module'
import {PreferenceMetaModule} from '~/api/preferences-meta/preference-meta.module'

@Module({
    imports: [
        JournalModule,
        PreferenceMetaModule,
    ],
    controllers: [PeeringServerPreferenceController],
    providers: [PeeringServerPreferenceService, PeeringServerPreferenceMariadbRepository],
})
export class PeeringServerPreferenceModule {
}

import {Module} from '@nestjs/common'

import {SubscriberEffectivePreferenceController} from './effective-preference.controller'
import {SubscriberEffectivePreferenceService} from './effective-preference.service'
import {SubscriberEffectivePreferenceMariadbRepository} from './repositories/effective-preference.mariadb.repository'

import {PreferenceMetaModule} from '~/api/preferences-meta/preference-meta.module'

@Module({
    imports: [
        PreferenceMetaModule,
    ],
    controllers: [SubscriberEffectivePreferenceController],
    providers: [SubscriberEffectivePreferenceService, SubscriberEffectivePreferenceMariadbRepository],
})
export class SubscriberEffectivePreferenceModule {
}

import {Module} from '@nestjs/common'

import {PreferenceMetaController} from './preference-meta.controller'
import {PreferenceMetaService} from './preference-meta.service'
import {PreferenceMetaMariadbRepository} from './repositories/preference-meta.mariadb.repository'

@Module({
    controllers: [PreferenceMetaController],
    providers: [PreferenceMetaService, PreferenceMetaMariadbRepository],
    exports: [PreferenceMetaService],
})
export class PreferenceMetaModule {
}

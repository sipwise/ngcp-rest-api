import {ForbiddenException, Inject, Injectable} from '@nestjs/common'
import {I18nService} from 'nestjs-i18n'

import {PeeringServerPreferenceMariadbRepository} from './repositories/preference.mariadb.repository'

import {PreferenceMetaService} from '~/api/preferences-meta/preference-meta.service'
import {RbacRole} from '~/config/constants.config'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {PreferenceScope} from '~/preferences/interfaces/preference.repository'
import {PreferenceLevel} from '~/preferences/preference-level'
import {PreferenceService} from '~/preferences/preference.service'

@Injectable()
export class PeeringServerPreferenceService extends PreferenceService {
    protected readonly level = PreferenceLevel.PeeringServer

    constructor(
        @Inject(I18nService) i18n: I18nService,
        @Inject(PreferenceMetaService) metaService: PreferenceMetaService,
        @Inject(PeeringServerPreferenceMariadbRepository) repo: PeeringServerPreferenceMariadbRepository,
    ) {
        super(i18n, metaService, repo)
    }

    protected scope(sr: ServiceRequest): PreferenceScope {
        switch (sr.user.role) {
            case RbacRole.system:
            case RbacRole.admin:
                return {}
        }
        throw new ForbiddenException(this.i18n.t('errors.PERMISSION_DENIED'))
    }
}

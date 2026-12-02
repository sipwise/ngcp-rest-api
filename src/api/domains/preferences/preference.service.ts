import {ForbiddenException, Inject, Injectable} from '@nestjs/common'
import {I18nService} from 'nestjs-i18n'

import {DomainPreferenceMariadbRepository} from './repositories/preference.mariadb.repository'

import {PreferenceMetaService} from '~/api/preferences-meta/preference-meta.service'
import {RbacRole} from '~/config/constants.config'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {PreferenceScope} from '~/preferences/interfaces/preference.repository'
import {PreferenceLevel} from '~/preferences/preference-level'
import {PreferenceService} from '~/preferences/preference.service'

@Injectable()
export class DomainPreferenceService extends PreferenceService {
    protected readonly level = PreferenceLevel.Domain

    constructor(
        @Inject(I18nService) i18n: I18nService,
        @Inject(PreferenceMetaService) metaService: PreferenceMetaService,
        @Inject(DomainPreferenceMariadbRepository) repo: DomainPreferenceMariadbRepository,
    ) {
        super(i18n, metaService, repo)
    }

    protected scope(sr: ServiceRequest): PreferenceScope {
        switch (sr.user.role) {
            case RbacRole.system:
            case RbacRole.admin:
                return {}
            case RbacRole.reseller:
                return {resellerId: sr.user.reseller_id}
        }
        throw new ForbiddenException(this.i18n.t('errors.PERMISSION_DENIED'))
    }
}

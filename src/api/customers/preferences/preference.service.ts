import {ForbiddenException, Inject, Injectable} from '@nestjs/common'
import {I18nService} from 'nestjs-i18n'

import {CustomerPreferenceMariadbRepository} from './repositories/preference.mariadb.repository'

import {PreferenceMetaService} from '~/api/preferences-meta/preference-meta.service'
import {RbacRole} from '~/config/constants.config'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {PreferenceScope} from '~/preferences/interfaces/preference.repository'
import {PreferenceLevel} from '~/preferences/preference-level'
import {PreferenceService} from '~/preferences/preference.service'

@Injectable()
export class CustomerPreferenceService extends PreferenceService {
    protected readonly level = PreferenceLevel.Customer

    constructor(
        @Inject(I18nService) i18n: I18nService,
        @Inject(PreferenceMetaService) metaService: PreferenceMetaService,
        @Inject(CustomerPreferenceMariadbRepository) repo: CustomerPreferenceMariadbRepository,
    ) {
        super(i18n, metaService, repo)
    }

    protected scope(sr: ServiceRequest): PreferenceScope {
        switch (sr.user.role) {
            case RbacRole.system:
            case RbacRole.admin:
            case RbacRole.ccareadmin:
                return {}
            case RbacRole.reseller:
            case RbacRole.ccare:
                return {resellerId: sr.user.reseller_id}
            case RbacRole.subscriberadmin:
                return {customerId: sr.user.customer_id}
        }
        throw new ForbiddenException(this.i18n.t('errors.PERMISSION_DENIED'))
    }
}

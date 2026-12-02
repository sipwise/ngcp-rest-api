import {Inject, Injectable} from '@nestjs/common'
import {I18nService} from 'nestjs-i18n'

import {SubscriberEffectivePreferenceMariadbRepository} from './repositories/effective-preference.mariadb.repository'

import {PreferenceMetaService} from '~/api/preferences-meta/preference-meta.service'
import {SubscriberPreferenceService} from '~/api/subscribers/preferences/preference.service'

@Injectable()
export class SubscriberEffectivePreferenceService extends SubscriberPreferenceService {
    constructor(
        @Inject(I18nService) i18n: I18nService,
        @Inject(PreferenceMetaService) metaService: PreferenceMetaService,
        @Inject(SubscriberEffectivePreferenceMariadbRepository) repo: SubscriberEffectivePreferenceMariadbRepository,
    ) {
        super(i18n, metaService, repo)
    }

    // `attribute` and `value` stay in the query, so they are rejected as unknown parameters
    protected queryCondition(): undefined {
        return undefined
    }
}

import {Injectable} from '@nestjs/common'
import {SelectQueryBuilder} from 'typeorm'

import {DomainPreferenceSearchDto} from '~/api/domains/preferences/dto/preference-search.dto'
import {db} from '~/entities'
import {PreferenceScope} from '~/preferences/interfaces/preference.repository'
import {PreferenceMariadbRepository} from '~/preferences/repositories/preference.mariadb.repository'

@Injectable()
export class DomainPreferenceMariadbRepository extends PreferenceMariadbRepository<db.provisioning.VoipDomPreference> {
    readonly valueMaxLength = 128
    protected readonly values = db.provisioning.VoipDomPreference
    protected readonly blobs = db.provisioning.VoipDomPreferenceBlob
    protected readonly ownerColumn = 'domain_id'
    protected readonly ownerIdColumn = 'domain.id'
    protected readonly storageIdColumn = 'prov.id'
    protected readonly search = DomainPreferenceSearchDto

    protected async ownerQuery(scope: PreferenceScope): Promise<SelectQueryBuilder<db.billing.Domain>> {
        const qb = db.billing.Domain.createQueryBuilder('domain')
            .innerJoin(db.provisioning.VoipDomain, 'prov', 'prov.domain = domain.domain')
            .select([
                'domain.id AS owner_id',
                'prov.id AS storage_id',
                'domain.reseller_id AS reseller_id',
            ])
        if (scope.resellerId != undefined)
            qb.andWhere('domain.reseller_id = :resellerId', {resellerId: scope.resellerId})
        return Promise.resolve(qb)
    }
}

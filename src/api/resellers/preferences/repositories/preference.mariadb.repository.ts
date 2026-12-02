import {Injectable} from '@nestjs/common'
import {SelectQueryBuilder} from 'typeorm'

import {ResellerPreferenceSearchDto} from '~/api/resellers/preferences/dto/preference-search.dto'
import {db} from '~/entities'
import {ResellerStatus} from '~/entities/internal/reseller.internal.entity'
import {PreferenceScope} from '~/preferences/interfaces/preference.repository'
import {PreferenceMariadbRepository} from '~/preferences/repositories/preference.mariadb.repository'

@Injectable()
export class ResellerPreferenceMariadbRepository extends PreferenceMariadbRepository<db.provisioning.VoipResellerPreference> {
    readonly valueMaxLength = 128
    protected readonly values = db.provisioning.VoipResellerPreference
    protected readonly blobs = null
    protected readonly ownerColumn = 'reseller_id'
    protected readonly ownerIdColumn = 'reseller.id'
    protected readonly storageIdColumn = 'reseller.id'
    protected readonly search = ResellerPreferenceSearchDto

    protected async ownerQuery(scope: PreferenceScope): Promise<SelectQueryBuilder<db.billing.Reseller>> {
        const qb = db.billing.Reseller.createQueryBuilder('reseller')
            .select([
                'reseller.id AS owner_id',
                'reseller.id AS storage_id',
                'reseller.id AS reseller_id',
            ])
            .where('reseller.status != :terminated', {terminated: ResellerStatus.Terminated})
        if (scope.resellerId != undefined)
            qb.andWhere('reseller.id = :resellerId', {resellerId: scope.resellerId})
        return Promise.resolve(qb)
    }
}

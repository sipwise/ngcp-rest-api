import {Injectable} from '@nestjs/common'
import {SelectQueryBuilder} from 'typeorm'

import {CustomerPreferenceSearchDto} from '~/api/customers/preferences/dto/preference-search.dto'
import {db} from '~/entities'
import {ContractStatus} from '~/entities/internal/contract.internal.entity'
import {ProductClass} from '~/entities/internal/product.internal.entity'
import {PreferenceScope} from '~/preferences/interfaces/preference.repository'
import {PreferenceMariadbRepository} from '~/preferences/repositories/preference.mariadb.repository'

@Injectable()
export class CustomerPreferenceMariadbRepository extends PreferenceMariadbRepository<db.provisioning.VoipContractPreference> {
    readonly valueMaxLength = 128
    protected readonly values = db.provisioning.VoipContractPreference
    protected readonly blobs = db.provisioning.VoipContractPreferenceBlob
    protected readonly ownerColumn = 'contract_id'
    protected readonly ownerIdColumn = 'contract.id'
    protected readonly storageIdColumn = 'contract.id'
    protected readonly search = CustomerPreferenceSearchDto
    // the preferences of the customer locations are not part of the customer's preferences
    protected readonly rowCondition = 'location_id IS NULL'

    protected async ownerQuery(scope: PreferenceScope): Promise<SelectQueryBuilder<db.billing.Contract>> {
        const qb = db.billing.Contract.createQueryBuilder('contract')
            .innerJoin('contract.contact', 'contact')
            .innerJoin('contract.product', 'product')
            .select([
                'contract.id AS owner_id',
                'contract.id AS storage_id',
                'contact.reseller_id AS reseller_id',
            ])
            .where('contract.status != :terminated', {terminated: ContractStatus.Terminated})
            .andWhere('product.class IN (:...productClasses)', {productClasses: [ProductClass.SipAccount, ProductClass.PbxAccount]})
        if (scope.resellerId != undefined)
            qb.andWhere('contact.reseller_id = :resellerId', {resellerId: scope.resellerId})
        if (scope.customerId != undefined)
            qb.andWhere('contract.id = :customerId', {customerId: scope.customerId})
        return Promise.resolve(qb)
    }
}

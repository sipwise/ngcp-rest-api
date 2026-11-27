import {Injectable} from '@nestjs/common'
import {Not} from 'typeorm'

import {StatisticsPeriod, StatisticsRepository, StatisticsScope} from '~/api/statistics/interfaces/statistics.repository'
import {db} from '~/entities'
import {BillingProfileStatus} from '~/entities/internal/billing-profile.internal.entity'
import {ContactStatus} from '~/entities/internal/contact.internal.entity'
import {ContractStatus} from '~/entities/internal/contract.internal.entity'
import {ProductClass} from '~/entities/internal/product.internal.entity'
import {ResellerStatus} from '~/entities/internal/reseller.internal.entity'
import {VoipSubscriberStatus} from '~/entities/internal/voip-subscriber.internal.entity'
import {MariaDbRepository} from '~/repositories/mariadb.repository'

@Injectable()
export class StatisticsMariadbRepository extends MariaDbRepository implements StatisticsRepository {
    async countPeeringGroups(): Promise<number> {
        return await db.provisioning.VoipPeeringGroup.count()
    }

    async countPeeringServers(): Promise<number> {
        return await db.provisioning.VoipPeeringServer.count()
    }

    async countPeeringRules(): Promise<number> {
        return await db.provisioning.VoipPeeringRule.count()
    }

    async countPeeringInboundRules(): Promise<number> {
        return await db.provisioning.VoipPeeringInboundRule.count()
    }

    async countResellers(): Promise<number> {
        return await db.billing.Reseller.count({where: {status: Not(ResellerStatus.Terminated)}})
    }

    async countDomains(scope: StatisticsScope): Promise<number> {
        return await db.billing.Domain.count({where: scope.resellerId != undefined ? {reseller_id: scope.resellerId} : {}})
    }

    async countCustomers(scope: StatisticsScope): Promise<number> {
        const qb = db.billing.Contract.createQueryBuilder('contract')
            .innerJoin('contract.product', 'product')
            .innerJoin('contract.contact', 'contact')
            .where('product.class IN (:...classes)', {classes: [ProductClass.SipAccount, ProductClass.PbxAccount]})
            .andWhere('contract.status != :terminated', {terminated: ContractStatus.Terminated})
            .andWhere('contact.reseller_id IS NOT NULL')
        if (scope.resellerId != undefined)
            qb.andWhere('contact.reseller_id = :resellerId', {resellerId: scope.resellerId})
        return await qb.getCount()
    }

    async countSubscribers(scope: StatisticsScope): Promise<number> {
        const qb = db.billing.VoipSubscriber.createQueryBuilder('subscriber')
            .where('subscriber.status != :terminated', {terminated: VoipSubscriberStatus.Terminated})
        if (scope.resellerId != undefined) {
            qb.innerJoin('subscriber.contract', 'contract')
                .innerJoin('contract.contact', 'contact')
                .andWhere('contact.reseller_id = :resellerId', {resellerId: scope.resellerId})
        }
        return await qb.getCount()
    }

    async countContacts(scope: StatisticsScope): Promise<number> {
        const qb = db.billing.Contact.createQueryBuilder('contact')
            .where('contact.status != :terminated', {terminated: ContactStatus.Terminated})
            .andWhere('contact.reseller_id IS NOT NULL')
        if (scope.resellerId != undefined)
            qb.andWhere('contact.reseller_id = :resellerId', {resellerId: scope.resellerId})
        return await qb.getCount()
    }

    async countRewriteRuleSets(scope: StatisticsScope): Promise<number> {
        return await db.provisioning.VoipRewriteRuleSet.count({where: scope.resellerId != undefined ? {reseller_id: scope.resellerId} : {}})
    }

    async countSoundSets(scope: StatisticsScope): Promise<number> {
        return await db.provisioning.VoipSoundSet.count({where: scope.resellerId != undefined ? {reseller_id: scope.resellerId} : {}})
    }

    async countEmergencyModeDomains(): Promise<number> {
        const raw = await db.provisioning.VoipDomPreference.createQueryBuilder('pref')
            .innerJoin('pref.voipPreference', 'attribute')
            .select('COUNT(DISTINCT pref.domain_id)', 'count')
            .where('attribute.attribute = :attribute', {attribute: 'emergency_mode_enabled'})
            .andWhere('CAST(pref.value AS SIGNED) > 0')
            .getRawOne<{count: string | number}>()
        return Number(raw?.count ?? 0)
    }

    async countBillingProfiles(scope: StatisticsScope): Promise<number> {
        const qb = db.billing.BillingProfile.createQueryBuilder('profile')
            .where('profile.status != :terminated', {terminated: BillingProfileStatus.Terminated})
        if (scope.resellerId != undefined)
            qb.andWhere('profile.reseller_id = :resellerId', {resellerId: scope.resellerId})
        return await qb.getCount()
    }

    async sumCustomerCharges(scope: StatisticsScope, period: StatisticsPeriod): Promise<number> {
        const qb = db.accounting.CdrPeriodCost.createQueryBuilder('cost')
            .innerJoin(db.billing.Contract, 'contract', 'contract.id = cost.contract_id')
            .innerJoin(db.billing.Product, 'product', 'product.id = contract.product_id')
            .select('SUM(cost.customer_cost)', 'sum')
            .where('cost.period = :period', {period: 'month'})
            .andWhere('cost.period_date >= :start AND cost.period_date < :end', period)
            .andWhere('product.class IN (:...classes)', {classes: [ProductClass.SipAccount, ProductClass.PbxAccount]})
        if (scope.resellerId != undefined) {
            qb.innerJoin(db.billing.Contact, 'contact', 'contact.id = contract.contact_id')
                .andWhere('contact.reseller_id = :resellerId', {resellerId: scope.resellerId})
        }
        const raw = await qb.getRawOne<{sum: string | number | null}>()
        return Number(raw?.sum ?? 0)
    }

    async sumResellerCharges(scope: StatisticsScope, period: StatisticsPeriod): Promise<number> {
        const qb = db.billing.ContractBalance.createQueryBuilder('balance')
            .innerJoin(db.billing.Reseller, 'reseller', 'reseller.contract_id = balance.contract_id')
            .select('SUM(balance.cash_balance_interval)', 'sum')
            .where('balance.start >= :start AND balance.start < :end', period)
        if (scope.resellerId != undefined)
            qb.andWhere('reseller.id = :resellerId', {resellerId: scope.resellerId})
        const raw = await qb.getRawOne<{sum: string | number | null}>()
        return Number(raw?.sum ?? 0)
    }

    async sumPeeringCosts(period: StatisticsPeriod): Promise<number> {
        const raw = await db.billing.ContractBalance.createQueryBuilder('balance')
            .innerJoin(db.billing.Contract, 'contract', 'contract.id = balance.contract_id')
            .innerJoin(db.billing.Product, 'product', 'product.id = contract.product_id')
            .select('SUM(balance.cash_balance_interval)', 'sum')
            .where('product.class IN (:...classes)', {classes: [ProductClass.SipPeering, ProductClass.PstnPeering]})
            .andWhere('balance.start >= :start AND balance.start < :end', period)
            .getRawOne<{sum: string | number | null}>()
        return Number(raw?.sum ?? 0)
    }
}

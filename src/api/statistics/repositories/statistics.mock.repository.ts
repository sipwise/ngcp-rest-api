import {StatisticsPeriod, StatisticsRepository, StatisticsScope} from '~/api/statistics/interfaces/statistics.repository'

export class StatisticsMockRepository implements StatisticsRepository {
    countPeeringGroups(): Promise<number> {
        return Promise.resolve(1)
    }

    countPeeringServers(): Promise<number> {
        return Promise.resolve(2)
    }

    countPeeringRules(): Promise<number> {
        return Promise.resolve(3)
    }

    countPeeringInboundRules(): Promise<number> {
        return Promise.resolve(4)
    }

    countResellers(): Promise<number> {
        return Promise.resolve(5)
    }

    countDomains(_scope: StatisticsScope): Promise<number> {
        return Promise.resolve(6)
    }

    countCustomers(_scope: StatisticsScope): Promise<number> {
        return Promise.resolve(7)
    }

    countSubscribers(_scope: StatisticsScope): Promise<number> {
        return Promise.resolve(8)
    }

    countContacts(_scope: StatisticsScope): Promise<number> {
        return Promise.resolve(9)
    }

    countRewriteRuleSets(_scope: StatisticsScope): Promise<number> {
        return Promise.resolve(10)
    }

    countSoundSets(_scope: StatisticsScope): Promise<number> {
        return Promise.resolve(11)
    }

    countEmergencyModeDomains(): Promise<number> {
        return Promise.resolve(12)
    }

    countBillingProfiles(_scope: StatisticsScope): Promise<number> {
        return Promise.resolve(13)
    }

    sumCustomerCharges(_scope: StatisticsScope, _period: StatisticsPeriod): Promise<number> {
        return Promise.resolve(12345)
    }

    sumResellerCharges(_scope: StatisticsScope, _period: StatisticsPeriod): Promise<number> {
        return Promise.resolve(6789)
    }

    sumPeeringCosts(_period: StatisticsPeriod): Promise<number> {
        return Promise.resolve(1000.5)
    }
}

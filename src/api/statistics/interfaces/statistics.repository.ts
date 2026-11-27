export interface StatisticsScope {
    resellerId?: number
}

export interface StatisticsPeriod {
    start: Date
    end: Date
}

export interface StatisticsRepository {
    countPeeringGroups(): Promise<number>

    countPeeringServers(): Promise<number>

    countPeeringRules(): Promise<number>

    countPeeringInboundRules(): Promise<number>

    countResellers(): Promise<number>

    countDomains(scope: StatisticsScope): Promise<number>

    countCustomers(scope: StatisticsScope): Promise<number>

    countSubscribers(scope: StatisticsScope): Promise<number>

    countContacts(scope: StatisticsScope): Promise<number>

    countRewriteRuleSets(scope: StatisticsScope): Promise<number>

    countSoundSets(scope: StatisticsScope): Promise<number>

    countEmergencyModeDomains(): Promise<number>

    countBillingProfiles(scope: StatisticsScope): Promise<number>

    sumCustomerCharges(scope: StatisticsScope, period: StatisticsPeriod): Promise<number>

    sumResellerCharges(scope: StatisticsScope, period: StatisticsPeriod): Promise<number>

    sumPeeringCosts(period: StatisticsPeriod): Promise<number>
}

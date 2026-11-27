export class StatisticsPeerings {
    groupCount: number
    serverCount: number
    ruleCount: number
    inboundRuleCount: number
}

export class StatisticsResellers {
    resellerCount: number
    domainCount: number
    customerCount: number
    subscriberCount: number
}

export class StatisticsCustomers {
    customerCount: number
    subscriberCount: number
    contactCount: number
}

export class StatisticsDomains {
    domainCount: number
    rewriteRuleSetCount: number
    soundSetCount: number
}

export enum StatisticsSystemStatus {
    Ok = 'ok',
    Warnings = 'warnings',
    Errors = 'errors',
}

export enum StatisticsProblemType {
    Node = 'node',
    Cluster = 'cluster',
}

export class StatisticsSystemProblem {
    type: StatisticsProblemType
    blade: string
    host: string | null
    service: string
    error: string
}

export class StatisticsSystem {
    status: StatisticsSystemStatus | null
    problems: StatisticsSystemProblem[]
    emergencyModeDomains: number
}

export class StatisticsBilling {
    periodStart: Date
    periodEnd: Date
    billingProfileCount: number
    customerCharges: number
    resellerCharges: number
    peeringCosts?: number
}

export enum StatisticsSection {
    System = 'system',
    Billing = 'billing',
    Peerings = 'peerings',
    Resellers = 'resellers',
    Customers = 'customers',
    Domains = 'domains',
}

export class Statistics {
    system?: StatisticsSystem
    billing?: StatisticsBilling
    peerings?: StatisticsPeerings
    resellers?: StatisticsResellers
    customers?: StatisticsCustomers
    domains?: StatisticsDomains
}

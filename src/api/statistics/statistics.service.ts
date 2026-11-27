import {execFile} from 'child_process'
import {access, constants} from 'fs/promises'
import {promisify} from 'util'

import {ForbiddenException, Inject, Injectable} from '@nestjs/common'
import {I18nService} from 'nestjs-i18n'

import {StatisticsPeriod, StatisticsScope} from './interfaces/statistics.repository'
import {StatisticsMariadbRepository} from './repositories/statistics.mariadb.repository'

import {RbacRole} from '~/config/constants.config'
import {internal} from '~/entities'
import {StatisticsProblemType, StatisticsSection, StatisticsSystemStatus} from '~/entities/internal/statistics.internal.entity'
import {InvalidParameterException, errorMessage} from '~/helpers/errors.helper'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {LoggerService} from '~/logger/logger.service'

const execFileAsync = promisify(execFile)

// output of ngcp-collective-check --format=json
interface CollectiveCheckProblem {
    blade: string
    host?: string
    service: string
    error: string
}

interface CollectiveCheckReport {
    system_status: string
    problems?: Partial<Record<StatisticsProblemType, CollectiveCheckProblem[]>>
}

@Injectable()
export class StatisticsService {
    private readonly collectiveCheck = '/usr/sbin/ngcp-collective-check'
    private readonly sectionRoles: Record<StatisticsSection, RbacRole[]> = {
        [StatisticsSection.System]: [RbacRole.system, RbacRole.admin],
        [StatisticsSection.Billing]: [RbacRole.system, RbacRole.admin, RbacRole.reseller],
        [StatisticsSection.Peerings]: [RbacRole.system, RbacRole.admin],
        [StatisticsSection.Resellers]: [RbacRole.system, RbacRole.admin],
        [StatisticsSection.Customers]: [RbacRole.system, RbacRole.admin, RbacRole.reseller, RbacRole.ccareadmin, RbacRole.ccare],
        [StatisticsSection.Domains]: [RbacRole.system, RbacRole.admin, RbacRole.reseller],
    }
    private readonly log = new LoggerService(StatisticsService.name)

    constructor(
        @Inject(StatisticsMariadbRepository) private readonly statisticsRepo: StatisticsMariadbRepository,
        @Inject(I18nService) private readonly i18n: I18nService,
    ) {
    }

    async read(sr: ServiceRequest): Promise<internal.Statistics> {
        const scope = this.roleScope(sr)
        const sections = this.readableSections(sr)
        const statistics: internal.Statistics = {}
        // the platform check is a separate process, it runs while the numbers are counted
        const platformStatus = sections.includes(StatisticsSection.System) ? this.readPlatformStatus() : undefined
        if (sections.includes(StatisticsSection.Billing))
            statistics.billing = await this.readBilling(scope)
        if (sections.includes(StatisticsSection.Peerings))
            statistics.peerings = await this.readPeerings()
        if (sections.includes(StatisticsSection.Resellers))
            statistics.resellers = await this.readResellers()
        if (sections.includes(StatisticsSection.Customers))
            statistics.customers = await this.readCustomers(scope)
        if (sections.includes(StatisticsSection.Domains))
            statistics.domains = await this.readDomains(scope)
        if (platformStatus != undefined) {
            statistics.system = {
                ...await platformStatus,
                emergencyModeDomains: await this.statisticsRepo.countEmergencyModeDomains(),
            }
        }
        return statistics
    }

    private async readBilling(scope: StatisticsScope): Promise<internal.StatisticsBilling> {
        const period = this.currentMonth()
        const billing: internal.StatisticsBilling = {
            periodStart: period.start,
            periodEnd: new Date(period.end.getTime() - 1000),
            billingProfileCount: await this.statisticsRepo.countBillingProfiles(scope),
            customerCharges: await this.statisticsRepo.sumCustomerCharges(scope, period) / 100,
            resellerCharges: await this.statisticsRepo.sumResellerCharges(scope, period) / 100,
        }
        if (scope.resellerId == undefined)
            billing.peeringCosts = await this.statisticsRepo.sumPeeringCosts(period) / 100
        return billing
    }

    private async readPeerings(): Promise<internal.StatisticsPeerings> {
        return {
            groupCount: await this.statisticsRepo.countPeeringGroups(),
            serverCount: await this.statisticsRepo.countPeeringServers(),
            ruleCount: await this.statisticsRepo.countPeeringRules(),
            inboundRuleCount: await this.statisticsRepo.countPeeringInboundRules(),
        }
    }

    private async readResellers(): Promise<internal.StatisticsResellers> {
        return {
            resellerCount: await this.statisticsRepo.countResellers(),
            domainCount: await this.statisticsRepo.countDomains({}),
            customerCount: await this.statisticsRepo.countCustomers({}),
            subscriberCount: await this.statisticsRepo.countSubscribers({}),
        }
    }

    private async readCustomers(scope: StatisticsScope): Promise<internal.StatisticsCustomers> {
        return {
            customerCount: await this.statisticsRepo.countCustomers(scope),
            subscriberCount: await this.statisticsRepo.countSubscribers(scope),
            contactCount: await this.statisticsRepo.countContacts(scope),
        }
    }

    private async readDomains(scope: StatisticsScope): Promise<internal.StatisticsDomains> {
        return {
            domainCount: await this.statisticsRepo.countDomains(scope),
            rewriteRuleSetCount: await this.statisticsRepo.countRewriteRuleSets(scope),
            soundSetCount: await this.statisticsRepo.countSoundSets(scope),
        }
    }

    /**
     * The sections of the `sections` query parameter (default all) that the role may read
     */
    private readableSections(sr: ServiceRequest): StatisticsSection[] {
        const allowed = Object.values(StatisticsSection).filter(section => this.sectionRoles[section].includes(sr.user.role))
        const value = sr.query?.['sections']
        if (value == undefined)
            return allowed
        const values = [value].flat()
        const requested = values.join(',').split(',').map(token => token.trim())
        const known: string[] = Object.values(StatisticsSection)
        if (requested.some(section => !known.includes(section))) {
            const error = errorMessage('STATISTICS_INVALID_SECTIONS', {value: values.join(','), sections: known.join(', ')})
            throw new InvalidParameterException([{parameter: 'sections', code: error.errorCode, message: error.message}])
        }
        return allowed.filter(section => requested.includes(section))
    }

    private currentMonth(): StatisticsPeriod {
        const now = new Date()
        return {
            start: new Date(now.getFullYear(), now.getMonth(), 1),
            end: new Date(now.getFullYear(), now.getMonth() + 1, 1),
        }
    }

    private async readPlatformStatus(): Promise<Pick<internal.StatisticsSystem, 'status' | 'problems'>> {
        try {
            await access(this.collectiveCheck, constants.X_OK)
        } catch {
            return {status: null, problems: []}
        }
        const output = await this.runCollectiveCheck()
        if (output == undefined)
            return {status: null, problems: []}
        return this.parseCollectiveCheck(output)
    }

    private async runCollectiveCheck(): Promise<string | undefined> {
        try {
            const {stdout} = await execFileAsync(this.collectiveCheck, ['--format=json'], {shell: false, timeout: 10 * 1000})
            return stdout
        } catch (err) {
            const error = err as {code?: number | string | null, signal?: string | null, stdout?: string, stderr?: string}
            // exit codes 1 (warnings) and 2 (errors) still print the report
            if (error.code == 1 || error.code == 2)
                return error.stdout
            this.log.error(`${this.collectiveCheck} failed with ${error.code ?? error.signal}: ${error.stderr}`)
            return undefined
        }
    }

    private parseCollectiveCheck(output: string): Pick<internal.StatisticsSystem, 'status' | 'problems'> {
        const statuses: Record<string, StatisticsSystemStatus> = {
            OK: StatisticsSystemStatus.Ok,
            WARNINGS: StatisticsSystemStatus.Warnings,
            ERRORS: StatisticsSystemStatus.Errors,
        }
        // the whole report is read in the try: a report of another shape must not end in a 500
        try {
            const report = JSON.parse(output) as CollectiveCheckReport
            const status = statuses[report.system_status]
            if (status == undefined) {
                this.log.error(`${this.collectiveCheck} reported the unknown status ${report.system_status}`)
                return {status: null, problems: []}
            }
            const problems: internal.StatisticsSystemProblem[] = []
            for (const type of [StatisticsProblemType.Node, StatisticsProblemType.Cluster]) {
                for (const problem of report.problems?.[type] ?? []) {
                    problems.push({type, blade: problem.blade, host: problem.host ?? null, service: problem.service, error: problem.error})
                }
            }
            return {status, problems}
        } catch {
            this.log.error(`${this.collectiveCheck} printed an invalid report`)
            return {status: null, problems: []}
        }
    }

    private roleScope(sr: ServiceRequest): StatisticsScope {
        switch (sr.user.role) {
            case RbacRole.system:
            case RbacRole.admin:
            case RbacRole.ccareadmin:
                return {}
            case RbacRole.reseller:
            case RbacRole.ccare:
                return {resellerId: sr.user.reseller_id}
        }
        throw new ForbiddenException(this.i18n.t('errors.PERMISSION_DENIED'))
    }
}

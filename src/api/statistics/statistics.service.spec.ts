jest.mock('child_process', () => ({
    ...jest.requireActual<typeof import('child_process')>('child_process'),
    execFile: jest.fn(),
}))
jest.mock('fs/promises', () => ({
    ...jest.requireActual<typeof import('fs/promises')>('fs/promises'),
    access: jest.fn(jest.requireActual<typeof import('fs/promises')>('fs/promises').access),
}))

import {execFile} from 'child_process'
import {access} from 'fs/promises'

import {ForbiddenException} from '@nestjs/common'
import {Test, TestingModule} from '@nestjs/testing'

import {StatisticsMariadbRepository} from './repositories/statistics.mariadb.repository'
import {StatisticsMockRepository} from './repositories/statistics.mock.repository'
import {StatisticsModule} from './statistics.module'
import {StatisticsService} from './statistics.service'

import {AppModule} from '~/app.module'
import {AuthResponseDto} from '~/auth/dto/auth-response.dto'
import {RbacRole} from '~/config/constants.config'
import {internal} from '~/entities'
import {InvalidParameterException} from '~/helpers/errors.helper'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {LoggerService} from '~/logger/logger.service'

const srOf = (role: RbacRole, query: Record<string, unknown> = {}, resellerId = 1): ServiceRequest => {
    const user: AuthResponseDto = {
        readOnly: false,
        showPasswords: true,
        active: true,
        id: 1,
        is_master: true,
        reseller_id: resellerId,
        reseller_id_required: false,
        role,
        role_data: internal.AclRole.create({id: 2, has_access_to: [internal.AclRole.create({id: 2})]}),
        username: 'administrator',
    }
    return {returnContent: true, headers: [undefined], params: {}, query, user, req: undefined} as unknown as ServiceRequest
}

type ExecCb = (err: Error | null, res?: unknown) => void

const execMock = execFile as unknown as jest.Mock
const accessMock = access as unknown as jest.Mock
const {access: actualAccess} = jest.requireActual<typeof import('fs/promises')>('fs/promises')

const nodeProblem = {host: 'sp1', blade: 'sp', service: 'mysql_replication', error: 'replication is not running'}
const clusterProblem = {blade: 'sp', service: 'valkey', error: 'no master found'}

describe('StatisticsService', () => {
    let service: StatisticsService
    let repo: StatisticsMockRepository

    beforeEach(async () => {
        repo = new StatisticsMockRepository()
        const module: TestingModule = await Test.createTestingModule({
            imports: [AppModule, StatisticsModule],
        })
            .overrideProvider(StatisticsMariadbRepository).useValue(repo)
            .compile()
        service = module.get<StatisticsService>(StatisticsService)
    })

    afterEach(() => {
        accessMock.mockImplementation(actualAccess)
    })

    describe('read', () => {
        const peerings = {groupCount: 1, serverCount: 2, ruleCount: 3, inboundRuleCount: 4}
        const resellers = {resellerCount: 5, domainCount: 6, customerCount: 7, subscriberCount: 8}
        const customers = {customerCount: 7, subscriberCount: 8, contactCount: 9}
        const domains = {domainCount: 6, rewriteRuleSetCount: 10, soundSetCount: 11}

        beforeEach(() => {
            execMock.mockReset()
            accessMock.mockClear()
            accessMock.mockRejectedValue(new Error('ENOENT'))
        })

        it.each([RbacRole.system, RbacRole.admin])('reads all sections for %s', async role => {
            const statistics = await service.read(srOf(role))
            expect(Object.keys(statistics)).toEqual(['billing', 'peerings', 'resellers', 'customers', 'domains', 'system'])
            expect(statistics).toEqual(expect.objectContaining({
                system: {status: null, problems: [], emergencyModeDomains: 12},
                peerings,
                resellers,
                customers,
                domains,
            }))
            expect(statistics.billing.peeringCosts).toEqual(10.005)
        })

        it('reads billing, customers and domains of the own reseller for reseller', async () => {
            const countBillingProfiles = jest.spyOn(repo, 'countBillingProfiles')
            const countCustomers = jest.spyOn(repo, 'countCustomers')
            const countDomains = jest.spyOn(repo, 'countDomains')
            const statistics = await service.read(srOf(RbacRole.reseller, {}, 5))
            expect(Object.keys(statistics)).toEqual(['billing', 'customers', 'domains'])
            expect(countBillingProfiles).toHaveBeenCalledWith({resellerId: 5})
            expect(countCustomers).toHaveBeenCalledWith({resellerId: 5})
            expect(countDomains).toHaveBeenCalledWith({resellerId: 5})
        })

        it('reads the customers of all resellers for ccareadmin', async () => {
            const countCustomers = jest.spyOn(repo, 'countCustomers')
            expect(await service.read(srOf(RbacRole.ccareadmin, {}, 5))).toEqual({customers})
            expect(countCustomers).toHaveBeenCalledWith({})
        })

        it('reads the customers of the own reseller for ccare', async () => {
            const countCustomers = jest.spyOn(repo, 'countCustomers')
            expect(await service.read(srOf(RbacRole.ccare, {}, 5))).toEqual({customers})
            expect(countCustomers).toHaveBeenCalledWith({resellerId: 5})
        })

        it('reads only the requested sections', async () => {
            const countPeeringGroups = jest.spyOn(repo, 'countPeeringGroups')
            expect(await service.read(srOf(RbacRole.admin, {sections: 'domains, customers'}))).toEqual({customers, domains})
            expect(countPeeringGroups).not.toHaveBeenCalled()
            expect(accessMock).not.toHaveBeenCalled()
        })

        it('reads the sections of a repeated parameter', async () => {
            expect(await service.read(srOf(RbacRole.admin, {sections: ['peerings', 'resellers']}))).toEqual({peerings, resellers})
        })

        it('leaves out the requested sections the role may not read', async () => {
            expect(await service.read(srOf(RbacRole.ccare, {sections: 'billing,customers'}))).toEqual({customers})
        })

        it.each(['peering', '', 'system,'])('rejects the sections %p', async sections => {
            const err = await service.read(srOf(RbacRole.admin, {sections})).catch((e: unknown) => e)
            expect(err).toBeInstanceOf(InvalidParameterException)
            expect((err as InvalidParameterException).errorList).toEqual([expect.objectContaining({
                parameter: 'sections',
                code: 'STATISTICS_INVALID_SECTIONS',
            })])
        })

        it.each([RbacRole.lintercept, RbacRole.subscriber])('is refused for %s', async role => {
            await expect(service.read(srOf(role))).rejects.toThrow(ForbiddenException)
        })

        it('counts while the platform check runs', async () => {
            accessMock.mockResolvedValue(undefined)
            let finishCheck: (() => void) | undefined
            execMock.mockImplementation((_cmd, _args, _opts, cb: ExecCb) => {
                finishCheck = (): void => cb(null, {stdout: '{"system_status":"OK"}', stderr: ''})
            })
            jest.spyOn(repo, 'countSoundSets').mockImplementation(() => {
                finishCheck()
                return Promise.resolve(11)
            })
            expect((await service.read(srOf(RbacRole.admin))).system.status).toEqual('ok')
        })
    })

    describe('system', () => {
        const succeedWith = (stdout: string): void => {
            execMock.mockImplementation((_cmd, _args, _opts, cb: ExecCb) => { cb(null, {stdout, stderr: ''}) })
        }
        const failWith = (error: {code?: number | null, killed?: boolean, stdout?: string, stderr?: string}): void => {
            execMock.mockImplementation((_cmd, _args, _opts, cb: ExecCb) => { cb(Object.assign(new Error('failed'), error)) })
        }
        const report = (status: string, problems: object): string => JSON.stringify({system_status: status, problems})
        const readSystem = async (): Promise<internal.StatisticsSystem> =>
            (await service.read(srOf(RbacRole.admin, {sections: 'system'}))).system

        beforeEach(() => {
            execMock.mockReset()
            accessMock.mockImplementation(() => Promise.resolve())
            jest.spyOn(LoggerService.prototype, 'error').mockImplementation(() => undefined)
        })

        afterEach(() => {
            jest.restoreAllMocks()
        })

        it('has no status if the check is not installed', async () => {
            accessMock.mockRejectedValueOnce(new Error('ENOENT'))
            expect(await readSystem()).toEqual({status: null, problems: [], emergencyModeDomains: 12})
            expect(execMock).not.toHaveBeenCalled()
        })

        it('reads the status ok', async () => {
            succeedWith('{"system_status":"OK"}')
            expect(await readSystem()).toEqual({status: 'ok', problems: [], emergencyModeDomains: 12})
        })

        it('reads the warnings of exit code 1', async () => {
            failWith({code: 1, stdout: report('WARNINGS', {node: [nodeProblem]})})
            expect(await readSystem()).toEqual({
                status: 'warnings',
                problems: [{type: 'node', ...nodeProblem}],
                emergencyModeDomains: 12,
            })
        })

        it('reads the errors of exit code 2, node problems first', async () => {
            failWith({code: 2, stdout: report('ERRORS', {cluster: [clusterProblem], node: [nodeProblem]})})
            expect(await readSystem()).toEqual({
                status: 'errors',
                problems: [
                    {type: 'node', ...nodeProblem},
                    {type: 'cluster', ...clusterProblem, host: null},
                ],
                emergencyModeDomains: 12,
            })
        })

        it.each([
            ['exit code 255', (): void => failWith({code: 255, stdout: '', stderr: 'died'})],
            ['a timeout', (): void => failWith({code: null, killed: true, stdout: '', stderr: ''})],
            ['invalid JSON', (): void => succeedWith('not json')],
            ['an unknown status', (): void => succeedWith('{"system_status":"BROKEN"}')],
            ['a report of another shape', (): void => succeedWith('null')],
            ['problems of another shape', (): void => succeedWith('{"system_status":"ERRORS","problems":{"node":{}}}')],
        ])('has no status after %s', async (_name, setup) => {
            setup()
            expect(await readSystem()).toEqual({status: null, problems: [], emergencyModeDomains: 12})
        })

        it('runs the check without a shell and with a timeout', async () => {
            succeedWith('{"system_status":"OK"}')
            await readSystem()
            expect(execMock).toHaveBeenCalledWith(
                '/usr/sbin/ngcp-collective-check',
                ['--format=json'],
                {shell: false, timeout: 10000},
                expect.any(Function),
            )
        })
    })

    describe('billing', () => {
        beforeEach(() => {
            jest.useFakeTimers({
                now: new Date(2026, 11, 15, 10, 0, 0),
                doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask'],
            })
        })

        afterEach(() => {
            jest.useRealTimers()
        })

        it('reads the totals of the current month in currency units for an admin', async () => {
            const sumCustomerCharges = jest.spyOn(repo, 'sumCustomerCharges')
            expect((await service.read(srOf(RbacRole.admin, {sections: 'billing'}))).billing).toEqual({
                periodStart: new Date(2026, 11, 1),
                periodEnd: new Date(2026, 11, 31, 23, 59, 59),
                billingProfileCount: 13,
                customerCharges: 123.45,
                resellerCharges: 67.89,
                peeringCosts: 10.005,
            })
            expect(sumCustomerCharges).toHaveBeenCalledWith({}, {start: new Date(2026, 11, 1), end: new Date(2027, 0, 1)})
        })

        it('has no peering costs for a reseller', async () => {
            const sumPeeringCosts = jest.spyOn(repo, 'sumPeeringCosts')
            const {billing} = await service.read(srOf(RbacRole.reseller, {sections: 'billing'}, 5))
            expect(sumPeeringCosts).not.toHaveBeenCalled()
            expect(billing).not.toHaveProperty('peeringCosts')
        })
    })
})

import {randomUUID} from 'crypto'

import {INestApplication} from '@nestjs/common'
import {Test} from '@nestjs/testing'
import request from 'supertest'
import {In} from 'typeorm'

import {StatisticsModule} from './statistics.module'

import {AppModule} from '~/app.module'
import {setupApp} from '~/app.setup'
import {AuthService} from '~/auth/auth.service'
import {RbacRole} from '~/config/constants.config'
import {db} from '~/entities'
import {BillingProfileStatus} from '~/entities/internal/billing-profile.internal.entity'
import {ContactStatus} from '~/entities/internal/contact.internal.entity'
import {ContractStatus} from '~/entities/internal/contract.internal.entity'
import {ProductClass} from '~/entities/internal/product.internal.entity'
import {ResellerStatus} from '~/entities/internal/reseller.internal.entity'
import {VoipSubscriberStatus} from '~/entities/internal/voip-subscriber.internal.entity'

describe('Statistics', () => {
    let app: INestApplication
    let authService: AuthService
    const tokens: Record<string, string> = {}
    const suffix = `${process.env.JEST_WORKER_ID}_${Date.now()}`
    const password = 'mockAdminPass'
    const logins = {
        admin: `mockAdminUser${process.env.JEST_WORKER_ID}`,
        [RbacRole.reseller]: `statReseller_${suffix}`,
        [RbacRole.ccare]: `statCcare_${suffix}`,
        [RbacRole.ccareadmin]: `statCcareadmin_${suffix}`,
        [RbacRole.lintercept]: `statLintercept_${suffix}`,
    }
    let resellerContractId: number
    let resellerId: number
    const domainIds: number[] = []
    const contactIds: number[] = []
    const contractIds: number[] = []
    const subscriberIds: number[] = []
    const rewriteSetIds: number[] = []
    const soundSetIds: number[] = []
    const billingProfileIds: number[] = []
    const balanceIds: number[] = []
    const costContractIds: number[] = []
    const provisioningDomainIds: number[] = []
    const now = new Date()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1)
    const previousMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1)
    const pad = (value: number): string => String(value).padStart(2, '0')
    const dateString = (date: Date): string => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    const dateTimeString = (date: Date): string => `${dateString(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`

    const insertAdmin = async (login: string, role: RbacRole, adminResellerId: number): Promise<void> => {
        await db.billing.Admin.delete({login})
        const aclRole = await db.billing.AclRole.findOneByOrFail({role})
        await db.billing.Admin.insert({
            reseller_id: adminResellerId,
            login,
            saltedpass: 'mockAdminSaltedpass',
            saltedpass_modify_timestamp: new Date(),
            role_id: aclRole.id,
            is_master: true,
            is_superuser: role == RbacRole.admin,
            is_system: false,
            is_ccare: role == RbacRole.ccare || role == RbacRole.ccareadmin,
            lawful_intercept: role == RbacRole.lintercept,
            is_active: true,
            read_only: false,
            show_passwords: true,
            call_data: true,
            billing_data: true,
            can_reset_password: true,
            enable_2fa: false,
            show_otp_registration_info: false,
        })
    }

    const login = async (username: string): Promise<string> => {
        const response = await request(app.getHttpServer())
            .post('/api/auth/jwt')
            .set('Accept', 'application/json')
            .set('Content-Type', 'application/json')
            .send({username, password})
        expect(response.status).toEqual(201)
        return response.body['access_token'] as string
    }

    const get = (path: string, token: string): request.Test => request(app.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${token}`)
        .set('Accept', 'application/json')

    const sectionsOf = (body: object): string[] => Object.keys(body).filter(key => key != '_links').sort()

    const insertContact = async (status: ContactStatus): Promise<number> => {
        const contact = await db.billing.Contact.create({
            reseller_id: resellerId,
            email: `stat${suffix}@e2e.example.org`,
            status,
            create_timestamp: new Date(),
        }).save()
        contactIds.push(contact.id)
        return contact.id
    }

    const insertCustomer = async (productClass: ProductClass, contactId: number, status: ContractStatus): Promise<number> => {
        const product = await db.billing.Product.findOneByOrFail({class: productClass})
        const contract = await db.billing.Contract.create({
            contact_id: contactId, product_id: product.id, status, create_timestamp: now, modify_timestamp: now,
        }).save()
        contractIds.push(contract.id)
        return contract.id
    }

    const insertSubscriber = async (name: string, contractId: number, status: VoipSubscriberStatus): Promise<void> => {
        const result = await db.billing.VoipSubscriber.insert({
            contract_id: contractId,
            uuid: randomUUID(),
            username: `${name}${suffix}`,
            domain_id: domainIds[0],
            status,
        })
        subscriberIds.push((result.identifiers[0] as {id: number}).id)
    }

    const insertBalance = async (cashBalanceInterval: number, start: Date, end: Date): Promise<void> => {
        const balance = await db.billing.ContractBalance.create({
            contract_id: resellerContractId,
            cash_balance_interval: cashBalanceInterval,
            start,
            end,
        }).save()
        balanceIds.push(balance.id)
    }

    const insertPeriodCost = async (contractId: number, period: 'month' | 'day', periodDate: Date, customerCost: number): Promise<void> => {
        await db.accounting.CdrPeriodCost.insert({
            contract_id: contractId,
            period,
            period_date: dateString(periodDate),
            customer_cost: customerCost,
            first_cdr_start_time: 0,
            last_cdr_start_time: 0,
        })
        costContractIds.push(contractId)
    }

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [StatisticsModule, AppModule],
        })
            .compile()

        authService = moduleRef.get<AuthService>(AuthService)

        app = moduleRef.createNestApplication()

        app.setGlobalPrefix('api')
        setupApp(app)

        await app.init()
    })

    afterAll(async () => {
        await app.close()
    })

    describe('', () => { // main tests block
        it('mock authService.compareBcryptPassword', async () => {
            jest.spyOn(authService, 'compareBcryptPassword').mockImplementation(() => Promise.resolve(true))
            expect(await authService.compareBcryptPassword('123', '456')).toBe(true)
        })

        it('create a reseller with its admins and customer data', async () => {
            const resellerProduct = await db.billing.Product.findOneByOrFail({class: ProductClass.Reseller})
            resellerContractId = (await db.billing.Contract.create({
                contact_id: 2, product_id: resellerProduct.id, status: ContractStatus.Active, create_timestamp: now, modify_timestamp: now,
            }).save()).id
            resellerId = (await db.billing.Reseller.create({
                contract_id: resellerContractId,
                name: `stat_reseller_${suffix}`,
                status: ResellerStatus.Active,
            }).save()).id

            await insertAdmin(logins.admin, RbacRole.admin, 1)
            for (const role of [RbacRole.reseller, RbacRole.ccare, RbacRole.ccareadmin, RbacRole.lintercept])
                await insertAdmin(logins[role], role, resellerId)

            for (const name of ['one', 'two'])
                domainIds.push((await db.billing.Domain.create({domain: `${name}.${suffix}.e2e.example.org`, reseller_id: resellerId}).save()).id)

            const sipContact = await insertContact(ContactStatus.Active)
            const pbxContact = await insertContact(ContactStatus.Active)
            await insertContact(ContactStatus.Terminated)
            const sipCustomer = await insertCustomer(ProductClass.SipAccount, sipContact, ContractStatus.Active)
            const pbxCustomer = await insertCustomer(ProductClass.PbxAccount, pbxContact, ContractStatus.Active)
            const terminatedCustomer = await insertCustomer(ProductClass.SipAccount, sipContact, ContractStatus.Terminated)
            await insertSubscriber('sub1', sipCustomer, VoipSubscriberStatus.Active)
            await insertSubscriber('sub2', pbxCustomer, VoipSubscriberStatus.Active)
            await insertSubscriber('sub3', pbxCustomer, VoipSubscriberStatus.Locked)
            await insertSubscriber('sub4', terminatedCustomer, VoipSubscriberStatus.Terminated)

            rewriteSetIds.push((await db.provisioning.VoipRewriteRuleSet.insert({reseller_id: resellerId, name: `stat${suffix}`.slice(0, 32)})).identifiers[0].id)
            for (const name of ['one', 'two'])
                soundSetIds.push((await db.provisioning.VoipSoundSet.insert({reseller_id: resellerId, name: `stat_${name}_${suffix}`})).identifiers[0].id)

            for (const [key, username] of Object.entries(logins))
                tokens[key] = await login(username)

            for (const [index, status] of [BillingProfileStatus.Active, BillingProfileStatus.Terminated].entries()) {
                billingProfileIds.push((await db.billing.BillingProfile.create({
                    reseller_id: resellerId,
                    handle: `stat_${index}_${suffix}`,
                    name: `stat_${index}_${suffix}`.slice(0, 31),
                    currency: 'EUR',
                    status,
                }).save()).id)
            }

            // the second interval crosses the month end, the third one lies in the previous month
            await insertBalance(1000, monthStart, new Date(nextMonth.getTime() - 1000))
            await insertBalance(500, new Date(now.getFullYear(), now.getMonth(), 15), new Date(now.getFullYear(), now.getMonth() + 1, 15, 0, 0, -1))
            await insertBalance(700, previousMonth, new Date(monthStart.getTime() - 1000))

            await insertPeriodCost(sipCustomer, 'month', monthStart, 1234.5)
            await insertPeriodCost(pbxCustomer, 'month', monthStart, 765.5)
            await insertPeriodCost(sipCustomer, 'day', now, 999)
            await insertPeriodCost(sipCustomer, 'month', previousMonth, 888)
        })

        describe('GET /statistics', () => {
            it('reads all sections for the admin', async () => {
                const response = await get('/api/statistics', tokens.admin)
                expect(response.status).toEqual(200)
                expect(sectionsOf(response.body)).toEqual(['billing', 'customers', 'domains', 'peerings', 'resellers', 'system'])
            })

            it.each([
                [RbacRole.reseller, ['billing', 'customers', 'domains']],
                [RbacRole.ccareadmin, ['customers']],
                [RbacRole.ccare, ['customers']],
            ])('reads only the allowed sections for %s', async (role, sections) => {
                const response = await get('/api/statistics', tokens[role])
                expect(response.status).toEqual(200)
                expect(sectionsOf(response.body)).toEqual(sections)
            })

            it('reads only the requested sections', async () => {
                const response = await get('/api/statistics?sections=peerings,domains', tokens.admin)
                expect(response.status).toEqual(200)
                expect(sectionsOf(response.body)).toEqual(['domains', 'peerings'])
            })

            it('rejects an unknown section', async () => {
                const response = await get('/api/statistics?sections=system,peering', tokens.admin)
                expect(response.status).toEqual(400)
                expect(response.body.errors).toEqual([expect.objectContaining({parameter: 'sections', code: 'STATISTICS_INVALID_SECTIONS'})])
            })

            it('rejects expand', async () => {
                const response = await get('/api/statistics?expand=x', tokens.admin)
                expect(response.status).toEqual(400)
                expect(response.body.errors.map((e: {code: string}) => e.code)).toEqual(['EXPAND_NOT_SUPPORTED'])
            })

            it('is forbidden for lintercept', async () => {
                const response = await get('/api/statistics', tokens[RbacRole.lintercept])
                expect(response.status).toEqual(403)
            })
        })

        describe('system', () => {
            it('reads the status and the domains in emergency mode for the admin', async () => {
                const before = await get('/api/statistics?sections=system', tokens.admin)
                expect(before.status).toEqual(200)
                expect([null, 'ok', 'warnings', 'errors']).toContain(before.body.system.status)
                expect(Array.isArray(before.body.system.problems)).toBe(true)

                const attribute = await db.provisioning.VoipPreference.findOneByOrFail({attribute: 'emergency_mode_enabled'})
                for (const [index, value] of ['1', '0'].entries()) {
                    const domain = await db.provisioning.VoipDomain.create({domain: `emergency${index}.${suffix}.e2e.example.org`}).save()
                    provisioningDomainIds.push(domain.id)
                    await db.provisioning.VoipDomPreference.insert({domain_id: domain.id, attribute_id: attribute.id, value})
                }

                const after = await get('/api/statistics?sections=system', tokens.admin)
                expect(after.status).toEqual(200)
                expect(after.body.system.emergency_mode_domains).toEqual(before.body.system.emergency_mode_domains + 1)
            })
        })

        describe('billing', () => {
            it('reads the totals of the own reseller without peering costs', async () => {
                const response = await get('/api/statistics?sections=billing', tokens[RbacRole.reseller])
                expect(response.status).toEqual(200)
                expect(response.body.billing).toEqual(expect.objectContaining({
                    period_start: dateTimeString(monthStart),
                    period_end: dateTimeString(new Date(nextMonth.getTime() - 1000)),
                    billing_profile_count: 1,
                    customer_charges: 20,
                    reseller_charges: 15,
                }))
                expect(response.body.billing).not.toHaveProperty('peering_costs')
            })

            it('reads the platform totals with peering costs for the admin', async () => {
                const response = await get('/api/statistics?sections=billing', tokens.admin)
                expect(response.status).toEqual(200)
                expect(typeof response.body.billing.peering_costs).toEqual('number')
                expect(response.body.billing.billing_profile_count).toBeGreaterThanOrEqual(1)
                expect(response.body.billing.customer_charges).toBeGreaterThanOrEqual(20)
                expect(response.body.billing.reseller_charges).toBeGreaterThanOrEqual(15)
            })
        })

        describe('customers', () => {
            it.each([RbacRole.reseller, RbacRole.ccare])('counts the own customers for %s', async role => {
                const response = await get('/api/statistics?sections=customers', tokens[role])
                expect(response.status).toEqual(200)
                expect(response.body.customers).toEqual({customer_count: 2, subscriber_count: 3, contact_count: 2})
            })

            it.each(['admin', RbacRole.ccareadmin])('counts at least the fixture customers for %s', async role => {
                const response = await get('/api/statistics?sections=customers', tokens[role])
                expect(response.status).toEqual(200)
                expect(response.body.customers.customer_count).toBeGreaterThanOrEqual(2)
                expect(response.body.customers.subscriber_count).toBeGreaterThanOrEqual(3)
                expect(response.body.customers.contact_count).toBeGreaterThanOrEqual(2)
            })
        })

        describe('domains', () => {
            it('counts the own domains and sets for the reseller', async () => {
                const response = await get('/api/statistics?sections=domains', tokens[RbacRole.reseller])
                expect(response.status).toEqual(200)
                expect(response.body.domains).toEqual({domain_count: 2, rewrite_rule_set_count: 1, sound_set_count: 2})
            })

            it('counts at least the fixture domains and sets for the admin', async () => {
                const response = await get('/api/statistics?sections=domains', tokens.admin)
                expect(response.status).toEqual(200)
                expect(response.body.domains.domain_count).toBeGreaterThanOrEqual(2)
                expect(response.body.domains.rewrite_rule_set_count).toBeGreaterThanOrEqual(1)
                expect(response.body.domains.sound_set_count).toBeGreaterThanOrEqual(2)
            })
        })

        describe('resellers', () => {
            it('counts the platform for the admin', async () => {
                const response = await get('/api/statistics?sections=resellers', tokens.admin)
                expect(response.status).toEqual(200)
                expect(response.body.resellers.reseller_count).toBeGreaterThanOrEqual(1)
                expect(response.body.resellers.domain_count).toBeGreaterThanOrEqual(2)
                expect(response.body.resellers.customer_count).toBeGreaterThanOrEqual(2)
                expect(response.body.resellers.subscriber_count).toBeGreaterThanOrEqual(3)
            })
        })

        describe('peerings', () => {
            it('counts the peering objects for the admin', async () => {
                const response = await get('/api/statistics?sections=peerings', tokens.admin)
                expect(response.status).toEqual(200)
                for (const field of ['group_count', 'server_count', 'rule_count', 'inbound_rule_count']) {
                    expect(Number.isInteger(response.body.peerings[field])).toBe(true)
                    expect(response.body.peerings[field]).toBeGreaterThanOrEqual(0)
                }
            })
        })
    })

    describe('Statistics DELETE', () => {
        it('delete the fixtures', async () => {
            await db.provisioning.VoipDomPreference.delete({domain_id: In(provisioningDomainIds)})
            await db.provisioning.VoipDomain.delete(provisioningDomainIds)
            await db.accounting.CdrPeriodCost.delete({contract_id: In(costContractIds)})
            await db.billing.ContractBalance.delete(balanceIds)
            await db.billing.BillingProfile.delete(billingProfileIds)
            await db.billing.VoipSubscriber.delete(subscriberIds)
            await db.billing.Contract.delete(contractIds)
            await db.billing.Contact.delete(contactIds)
            await db.provisioning.VoipRewriteRuleSet.delete(rewriteSetIds)
            await db.provisioning.VoipSoundSet.delete(soundSetIds)
            await db.billing.Domain.delete(domainIds)
            await db.billing.Admin.delete({login: In(Object.values(logins))})
            if (resellerId)
                await db.billing.Reseller.delete(resellerId)
            if (resellerContractId)
                await db.billing.Contract.delete(resellerContractId)
        })
    })
})

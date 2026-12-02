import {INestApplication} from '@nestjs/common'
import {Test} from '@nestjs/testing'
import request from 'supertest'
import {In, MoreThanOrEqual} from 'typeorm'
import {v4 as uuidv4} from 'uuid'

import {DomainModule} from './domain.module'
import {DomainResponseDto} from './dto/domain-response.dto'

import {AppModule} from '~/app.module'
import {AppService} from '~/app.service'
import {setupApp} from '~/app.setup'
import {AuthService} from '~/auth/auth.service'
import {RbacRole} from '~/config/constants.config'
import {db} from '~/entities'
import {ContractStatus} from '~/entities/internal/contract.internal.entity'
import {ResellerStatus} from '~/entities/internal/reseller.internal.entity'
import {ErrorEntry} from '~/helpers/errors.helper'

describe('Domain', () => {
    let app: INestApplication
    let appService: AppService
    let authService: AuthService
    let authHeader: [string, string]
    let resellerAdminId: number
    const createdIds: number[] = []
    const creds = {username: `mockAdminUser${process.env.JEST_WORKER_ID}`, password: 'mockAdminPass'}
    const startedAt = Date.now() / 1000
    const resellerCreds = {username: `domain_reseller_${Date.now().toString(36)}`, password: 'FFFooobarbaz123!!!'}
    const domainSuffix = `${Date.now()}.e2e.example.org`
    const scopeLogins = {
        [RbacRole.reseller]: `mockResellerUser${process.env.JEST_WORKER_ID}`,
        [RbacRole.ccare]: `mockCcareUser${process.env.JEST_WORKER_ID}`,
        [RbacRole.ccareadmin]: `mockCcareadminUser${process.env.JEST_WORKER_ID}`,
    }
    let otherResellerContractId: number
    let otherResellerId: number
    let aliasDomainId: number
    let aliasSubscriberId: number
    let ipDomainId: number
    const ipGroupId = Number(`9${process.env.JEST_WORKER_ID}${String(Date.now()).slice(-7)}`)

    const insertAdmin = async (login: string, role: RbacRole, resellerId: number): Promise<void> => {
        await db.billing.Admin.delete({login: login})
        const aclRole = await db.billing.AclRole.findOneByOrFail({role: role})
        await db.billing.Admin.insert({
            reseller_id: resellerId,
            login: login,
            saltedpass: 'mockAdminSaltedpass',
            saltedpass_modify_timestamp: new Date(),
            role_id: aclRole.id,
            is_master: true,
            is_superuser: false,
            is_system: false,
            is_ccare: role == RbacRole.ccare || role == RbacRole.ccareadmin,
            lawful_intercept: false,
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

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [DomainModule, AppModule],
        })
            .compile()

        appService = moduleRef.get<AppService>(AppService)
        authService = moduleRef.get<AuthService>(AuthService)

        app = moduleRef.createNestApplication()

        app.setGlobalPrefix('api')
        setupApp(app)

        await app.init()

        await db.billing.Admin.delete({login: creds.username})
        const adminRole = await db.billing.AclRole.findOneByOrFail({role: RbacRole.admin})
        await db.billing.Admin.insert({
            reseller_id: 1,
            login: creds.username,
            saltedpass: 'mockAdminSaltedpass',
            saltedpass_modify_timestamp: new Date(),
            role_id: adminRole.id,
            is_master: true,
            is_superuser: true,
            is_system: false,
            is_ccare: false,
            lawful_intercept: false,
            is_active: true,
            read_only: false,
            show_passwords: true,
            call_data: true,
            billing_data: true,
            can_reset_password: true,
            enable_2fa: false,
            show_otp_registration_info: false,
        })
    })

    afterAll(async () => {
        await app.close()
    })

    it('should be defined', () => {
        expect(app).toBeDefined()
    })

    it('db connection', () => {
        expect(appService.isDbInitialised).toBe(true)
        expect(appService.isDbAvailable).toBe(true)
    })

    it('mock authService.compareBcryptPassword', async () => {
        jest.spyOn(authService, 'compareBcryptPassword').mockImplementation(() => Promise.resolve(true))
        expect(await authService.compareBcryptPassword('123', '456')).toBe(true)
    })

    it('obtain auth token', async () => {
        const response = await request(app.getHttpServer())
            .post('/api/auth/jwt')
            .set('Accept', 'application/json')
            .set('Content-Type', 'application/json')
            .send(creds)
        expect(response.status).toEqual(201)
        expect(response.body['access_token']).toBeDefined()
        authHeader = ['Authorization', 'Bearer ' + response.body['access_token']]
    })

    describe('', () => { // main tests block
        describe('POST', () => {
            it('create domain', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/domains')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send({domain: `admin.${domainSuffix}`, reseller_id: 1})
                expect(response.status).toEqual(201)
                createdIds.push(+response.body.data[0].id)
            })
            it('fail create domain without reseller_id', async () => {
                const tt = [
                    {domain: `admin-none.${domainSuffix}`},
                    {domain: `admin-none.${domainSuffix}`, reseller_id: null},
                ]
                for (const domain of tt) {
                    const response = await request(app.getHttpServer())
                        .post('/api/domains')
                        .set(...authHeader)
                        .set('Accept', 'application/json')
                        .set('Content-Type', 'application/json')
                        .send(domain)
                    expect(response.status).toEqual(422)
                    expect(JSON.stringify(response.body.errors)).toContain('reseller_id should not be empty')
                }
            })
            it('fail create domain with invalid reseller_id', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/domains')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send({domain: `admin-invalid.${domainSuffix}`, reseller_id: 999911111})
                expect(response.status).toEqual(422)
                expect(response.body.errors.map((e: ErrorEntry) => [e.pointer, e.code])).toEqual([['/reseller_id', 'RESELLER_ID_INVALID']])
            })
            it('point every failing item of a bulk POST', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/domains')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send([
                        {domain: `admin.${domainSuffix}`, reseller_id: 1},
                        {domain: `admin-new.${domainSuffix}`, reseller_id: 1},
                        {domain: `admin-invalid.${domainSuffix}`, reseller_id: 999911111},
                    ])
                expect(response.status).toEqual(422)
                expect(response.body.errorCode).toEqual('DOMAIN_ALREADY_EXISTS')
                expect(response.body.errors.map((e: ErrorEntry) => [e.pointer, e.code])).toEqual([
                    ['/0/domain', 'DOMAIN_ALREADY_EXISTS'],
                    ['/2/reseller_id', 'RESELLER_ID_INVALID'],
                ])
            })
        })

        describe('GET', () => {
            it('read created domain', async () => {
                const response = await request(app.getHttpServer())
                    .get(`/api/domains/${createdIds[0]}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(200)
                const domain: DomainResponseDto = response.body
                expect(domain.domain).toEqual(`admin.${domainSuffix}`)
                expect(domain.reseller_id).toEqual(1)
            })
            it('read domains list filtered by name', async () => {
                const response = await request(app.getHttpServer())
                    .get(`/api/domains?domain=admin.${domainSuffix}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(200)
                expect(response.body.total_count).toEqual(1)
                const domains: DomainResponseDto[] = response.body.data
                expect(domains.map(d => +d.id)).toEqual([createdIds[0]])
                expect(domains[0].domain).toEqual(`admin.${domainSuffix}`)
            })
            it('read non-existing domain', async () => {
                const response = await request(app.getHttpServer())
                    .get('/api/domains/999911111122')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(404)
            })
        })

        describe('as reseller', () => {
            let resellerDomainId: number
            it('create reseller admin', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/admins')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send({
                        billing_data: true,
                        call_data: false,
                        can_reset_password: true,
                        is_active: true,
                        is_master: true,
                        email: `${resellerCreds.username}@example.com`,
                        login: resellerCreds.username,
                        password: resellerCreds.password,
                        read_only: false,
                        reseller_id: 1,
                        role: RbacRole.reseller,
                        show_passwords: true,
                        enable_2fa: false,
                    })
                expect(response.status).toEqual(201)
                resellerAdminId = +response.body.data[0].id
            })
            it('fail create domain with reseller_id', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/domains')
                    .auth(resellerCreds.username, resellerCreds.password)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send({domain: `reseller.${domainSuffix}`, reseller_id: 1})
                expect(response.status).toEqual(422)
                expect(JSON.stringify(response.body.errors)).toContain('property reseller_id should not exist')
            })
            it('create domain without reseller_id', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/domains')
                    .auth(resellerCreds.username, resellerCreds.password)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send({domain: `reseller.${domainSuffix}`})
                expect(response.status).toEqual(201)
                expect(response.body.data[0].reseller_id).toEqual(1)
                resellerDomainId = +response.body.data[0].id
                createdIds.push(resellerDomainId)
            })
            it('read domain created by reseller', async () => {
                const response = await request(app.getHttpServer())
                    .get(`/api/domains/${resellerDomainId}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(200)
                expect(response.body.reseller_id).toEqual(1)
            })
        })

        describe('reseller scope', () => {
            const headers: {[role: string]: [string, string]} = {}
            let otherDomainId: number

            const get = (role: string, url: string): request.Test => request(app.getHttpServer())
                .get(url)
                .set(...headers[role])
                .set('Accept', 'application/json')

            it('create another reseller with a domain and log in as its admins', async () => {
                const now = new Date()
                otherResellerContractId = (await db.billing.Contract.create({
                    contact_id: 2, product_id: 3, status: ContractStatus.Active, create_timestamp: now, modify_timestamp: now,
                }).save()).id
                otherResellerId = (await db.billing.Reseller.create({
                    contract_id: otherResellerContractId,
                    name: `domain_reseller_${process.env.JEST_WORKER_ID}_${Date.now()}`,
                    status: ResellerStatus.Active,
                }).save()).id
                const response = await request(app.getHttpServer())
                    .post('/api/domains')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send({domain: `other.${domainSuffix}`, reseller_id: otherResellerId})
                expect(response.status).toEqual(201)
                otherDomainId = +response.body.data[0].id
                createdIds.push(otherDomainId)
                for (const [role, login] of Object.entries(scopeLogins)) {
                    await insertAdmin(login, role as RbacRole, otherResellerId)
                    const auth = await request(app.getHttpServer())
                        .post('/api/auth/jwt')
                        .set('Accept', 'application/json')
                        .set('Content-Type', 'application/json')
                        .send({username: login, password: 'mockAdminPass'})
                    expect(auth.status).toEqual(201)
                    headers[role] = ['Authorization', 'Bearer ' + auth.body['access_token']]
                }
            })

            it.each([RbacRole.reseller, RbacRole.ccare])('list only own domains as %s', async role => {
                const response = await get(role, `/api/domains?domain=*.${domainSuffix}`)
                expect(response.status).toEqual(200)
                expect(response.body.data.map((d: DomainResponseDto) => +d.id)).toEqual([otherDomainId])
            })

            it.each([RbacRole.reseller, RbacRole.ccare])('read own domain as %s', async role => {
                const response = await get(role, `/api/domains/${otherDomainId}`)
                expect(response.status).toEqual(200)
                expect(response.body.reseller_id).toEqual(otherResellerId)
            })

            it.each([RbacRole.reseller, RbacRole.ccare])('not read a domain of another reseller as %s', async role => {
                const response = await get(role, `/api/domains/${createdIds[0]}`)
                expect(response.status).toEqual(404)
            })

            it('list and read domains of all resellers as ccareadmin', async () => {
                const list = await get(RbacRole.ccareadmin, `/api/domains?domain=*.${domainSuffix}`)
                expect(list.status).toEqual(200)
                expect(list.body.data.map((d: DomainResponseDto) => +d.id)).toEqual(expect.arrayContaining(createdIds))
                const response = await get(RbacRole.ccareadmin, `/api/domains/${createdIds[0]}`)
                expect(response.status).toEqual(200)
                expect(response.body.reseller_id).toEqual(1)
            })

            it('not delete a domain of another reseller', async () => {
                const response = await request(app.getHttpServer())
                    .delete(`/api/domains/${createdIds[0]}`)
                    .set(...headers[RbacRole.reseller])
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                expect(response.status).toEqual(404)
                expect(await db.billing.Domain.findOneBy({id: createdIds[0]})).not.toBeNull()
            })
        })

        describe('DELETE with aliases', () => {
            const aliasDomain = `alias.${domainSuffix}`
            const aliasUsername = `alias${process.env.JEST_WORKER_ID}`
            const readKamailioAliases = async (): Promise<unknown[]> => await appService.db.query(
                'SELECT id FROM kamailio.dbaliases WHERE alias_username = ? AND alias_domain = ?',
                [aliasUsername, aliasDomain],
            )

            it('create a domain with an alias of a subscriber of another domain', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/domains')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send({domain: aliasDomain, reseller_id: 1})
                expect(response.status).toEqual(201)
                aliasDomainId = +response.body.data[0].id
                aliasSubscriberId = (await db.provisioning.VoipSubscriber.insert({
                    username: `alias_target_${domainSuffix}`,
                    domain_id: 2,
                    uuid: uuidv4(),
                    password: uuidv4().slice(0, 16),
                })).identifiers[0].id
                const provisioningDomain = await db.provisioning.VoipDomain.findOneByOrFail({domain: aliasDomain})
                await db.provisioning.VoipDBAlias.insert({
                    username: aliasUsername,
                    domain_id: provisioningDomain.id,
                    subscriber_id: aliasSubscriberId,
                })
                expect(await readKamailioAliases()).toHaveLength(1)
            })

            it('delete the aliases of the domain with their kamailio entries', async () => {
                const response = await request(app.getHttpServer())
                    .delete(`/api/domains/${aliasDomainId}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(204)
                expect(await db.provisioning.VoipDBAlias.findOneBy({subscriber_id: aliasSubscriberId})).toBeNull()
                expect(await readKamailioAliases()).toHaveLength(0)
            })
        })

        describe('DELETE with allowed IPs', () => {
            const ipDomain = `ips.${domainSuffix}`

            it('create a domain with allowed_ips', async () => {
                const response = await request(app.getHttpServer())
                    .post('/api/domains')
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                    .set('Content-Type', 'application/json')
                    .send({domain: ipDomain, reseller_id: 1})
                expect(response.status).toEqual(201)
                ipDomainId = +response.body.data[0].id
                const provisioningDomain = await db.provisioning.VoipDomain.findOneByOrFail({domain: ipDomain})
                const groupAttribute = await db.provisioning.VoipPreference.findOneByOrFail({attribute: 'allowed_ips_grp'})
                await db.provisioning.VoipDomPreference.insert({domain_id: provisioningDomain.id, attribute_id: groupAttribute.id, value: `${ipGroupId}`})
                await db.provisioning.VoipAllowedIpGroup.insert([{group_id: ipGroupId, ipnet: '10.0.0.0/8'}, {group_id: ipGroupId, ipnet: '::1'}])
            })

            it('delete the IP group entries of the domain', async () => {
                const response = await request(app.getHttpServer())
                    .delete(`/api/domains/${ipDomainId}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(204)
                expect(await db.provisioning.VoipAllowedIpGroup.countBy({group_id: ipGroupId})).toEqual(0)
            })
        })
    })

    describe('Domain DELETE', () => {
        it('delete created domains', async () => {
            for (const id of createdIds) {
                const response = await request(app.getHttpServer())
                    .delete(`/api/domains/${id}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(204)
            }
        })
        it('delete reseller admin', async () => {
            if (!resellerAdminId)
                return
            const response = await request(app.getHttpServer())
                .delete(`/api/admins/${resellerAdminId}`)
                .set(...authHeader)
                .set('Accept', 'application/json')
            expect(response.status).toEqual(204)
        })
        it('delete alias fixtures', async () => {
            if (aliasDomainId && await db.billing.Domain.findOneBy({id: aliasDomainId})) {
                const response = await request(app.getHttpServer())
                    .delete(`/api/domains/${aliasDomainId}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(204)
            }
            if (aliasSubscriberId)
                await db.provisioning.VoipSubscriber.delete(aliasSubscriberId)
        })
        it('delete allowed IPs fixtures', async () => {
            if (ipDomainId && await db.billing.Domain.findOneBy({id: ipDomainId})) {
                const response = await request(app.getHttpServer())
                    .delete(`/api/domains/${ipDomainId}`)
                    .set(...authHeader)
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(204)
            }
            await db.provisioning.VoipAllowedIpGroup.delete({group_id: ipGroupId})
        })
        it('delete created journals', async () => {
            const domainIds = [...createdIds, aliasDomainId, ipDomainId].filter(id => id)
            if (domainIds.length)
                await db.billing.Journal.delete({
                    resource_name: 'domains',
                    resource_id: In(domainIds),
                    timestamp: MoreThanOrEqual(startedAt),
                })
            if (resellerAdminId)
                await db.billing.Journal.delete({resource_name: 'admins', resource_id: resellerAdminId})
        })

        it('delete created fixtures', async () => {
            if (otherResellerId)
                await db.billing.Reseller.delete(otherResellerId)
            if (otherResellerContractId)
                await db.billing.Contract.delete(otherResellerContractId)
        })

        it('delete mock admin', async () => {
            await db.billing.Admin.delete({login: creds.username})
            await db.billing.Admin.delete({login: In(Object.values(scopeLogins))})
        })
    })
})

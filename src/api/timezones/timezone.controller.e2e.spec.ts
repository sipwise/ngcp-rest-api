import {randomUUID} from 'crypto'

import {INestApplication} from '@nestjs/common'
import {Test} from '@nestjs/testing'
import request from 'supertest'

import {TimezoneResponseDto} from './dto/timezone-response.dto'
import {TimezoneModule} from './timezone.module'

import {AppModule} from '~/app.module'
import {setupApp} from '~/app.setup'
import {AuthService} from '~/auth/auth.service'
import {RbacRole} from '~/config/constants.config'
import {db} from '~/entities'
import {ContractStatus} from '~/entities/internal/contract.internal.entity'
import {VoipSubscriberStatus} from '~/entities/internal/voip-subscriber.internal.entity'
import {validate} from '~/helpers/validate.helper'

const SIPACCOUNT_PRODUCT_ID = 4

describe('', () => {
    let app: INestApplication
    let authService: AuthService
    let authHeader: [string, string]
    const creds = {username: `mockAdminUser${process.env.JEST_WORKER_ID}`, password: 'mockAdminPass'}
    const suffix = `${process.env.JEST_WORKER_ID}${Date.now()}`
    const domain = `e2e-tz-${suffix}.example.org`
    const subscriberLogin = `wsub${suffix}@${domain}`
    let contactId: number
    let contractId: number
    let billingDomainId: number
    let provisioningDomainId: number
    let provisioningSubscriberId: number

    const get = (url: string): request.Test =>
        request(app.getHttpServer()).get(url).set(...authHeader).set('Accept', 'application/json')

    const names = async (url: string): Promise<string[]> => {
        const response = await get(url)
        expect(response.status).toEqual(200)
        return (response.body.data as TimezoneResponseDto[]).map(timezone => timezone.name)
    }

    // the order of the utf8mb3_general_ci collation for ASCII names
    const byName = (a: string, b: string): number => {
        const [upperA, upperB] = [a.toUpperCase(), b.toUpperCase()]
        return upperA < upperB ? -1 : upperA > upperB ? 1 : 0
    }

    const insertSubscriber = async (): Promise<void> => {
        const now = new Date()
        contactId = (await db.billing.Contact.create({reseller_id: 1, email: `e2e-tz-${suffix}@example.org`, create_timestamp: now}).save()).id
        contractId = (await db.billing.Contract.create({
            contact_id: contactId, product_id: SIPACCOUNT_PRODUCT_ID, status: ContractStatus.Active, create_timestamp: now, modify_timestamp: now,
        }).save()).id
        billingDomainId = (await db.billing.Domain.create({domain, reseller_id: 1}).save()).id
        provisioningDomainId = (await db.provisioning.VoipDomain.create({domain}).save()).id
        const uuid = randomUUID()
        const username = `sub${suffix}`
        await db.billing.VoipSubscriber.insert({
            contract_id: contractId, uuid, username, domain_id: billingDomainId, status: VoipSubscriberStatus.Active,
        })
        const provisioning = await db.provisioning.VoipSubscriber.insert({
            username,
            domain_id: provisioningDomainId,
            uuid,
            password: randomUUID().slice(0, 16),
            webusername: `w${username}`,
            webpassword: 'mockSubscriberWebpassword',
            webpassword_modify_timestamp: now,
            account_id: contractId,
            create_timestamp: now.toISOString().slice(0, 19).replace('T', ' '),
            admin: false,
        })
        provisioningSubscriberId = (provisioning.identifiers[0] as {id: number}).id
    }

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [TimezoneModule, AppModule],
        }).compile()
        authService = moduleRef.get<AuthService>(AuthService)
        app = moduleRef.createNestApplication()
        app.setGlobalPrefix('api')
        setupApp(app)
        await app.init()
        jest.spyOn(authService, 'compareBcryptPassword').mockImplementation(() => Promise.resolve(true))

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
        const auth = await request(app.getHttpServer())
            .post('/api/auth/jwt')
            .set('Accept', 'application/json')
            .set('Content-Type', 'application/json')
            .send(creds)
        expect(auth.status).toEqual(201)
        authHeader = ['Authorization', 'Bearer ' + auth.body['access_token']]

        await insertSubscriber()
    })

    afterAll(async () => {
        await app.close()
    })

    describe('', () => { // main tests block
        it('lists the time zones paged, with HAL links', async () => {
            const response = await request(app.getHttpServer())
                .get('/api/timezones?rows=5')
                .set(...authHeader)
                .set('Accept', 'application/hal+json')
            expect(response.status).toEqual(200)
            expect(response.body.total_count).toBeGreaterThan(300)
            expect(response.body._links.next.href).toContain('page=2')
            const timezones = response.body._embedded['ngcp:timezones']
            expect(timezones).toHaveLength(5)
            expect(timezones[0]._links).toBeUndefined()
        })

        it('returns valid items', async () => {
            const response = await get('/api/timezones?name=Europe/Vienna')
            expect(response.status).toEqual(200)
            expect(response.body.total_count).toEqual(1)
            expect(response.body.data).toEqual([{name: 'Europe/Vienna'}])
            expect(await validate(response.body.data as TimezoneResponseDto[])).toEqual([])
        })

        it('orders by name by default', async () => {
            const list = await names('/api/timezones?name=Europe/*&rows=100')
            expect(list.length).toBeGreaterThan(30)
            expect(list).toEqual([...list].sort(byName))
        })

        it('orders by name descending', async () => {
            const ascending = await names('/api/timezones?name=Europe/*&rows=100')
            const descending = await names('/api/timezones?name=Europe/*&rows=100&order_by=name&order_by_direction=desc')
            expect(descending).toEqual([...ascending].reverse())
        })

        it('pages through the list', async () => {
            const first = await names('/api/timezones?rows=3')
            const second = await names('/api/timezones?rows=3&page=2')
            const both = await names('/api/timezones?rows=6')
            expect([...first, ...second]).toEqual(both)
        })

        it('filters by name lists and wildcards, case-insensitively', async () => {
            expect(await names('/api/timezones?name=europe/vie*,UTC')).toEqual(['Europe/Vienna', 'UTC'])
        })

        it('lists links such as Asia/Kuala_Lumpur', async () => {
            expect(await names('/api/timezones?name=Asia/Kuala_Lumpur')).toEqual(['Asia/Kuala_Lumpur'])
        })

        it('does not list the platform aliases', async () => {
            const response = await get('/api/timezones?name=localtime,posixrules')
            expect(response.status).toEqual(200)
            expect(response.body.total_count).toEqual(0)
        })

        it('does not list deprecated names such as Europe/Kiev', async () => {
            expect(await names('/api/timezones?name=Europe/Kiev,Europe/Kyiv')).toEqual(['Europe/Kyiv'])
        })

        it('rejects an order_by other than name with 400', async () => {
            expect((await get('/api/timezones?order_by=id')).status).toEqual(400)
        })

        it('rejects an unknown parameter with 400', async () => {
            expect((await get('/api/timezones?offset=1')).status).toEqual(400)
        })

        it('lists the time zones for a subscriber', async () => {
            const response = await request(app.getHttpServer())
                .get('/api/timezones?name=UTC')
                .auth(subscriberLogin, 'any')
                .set('X-Auth-Realm', 'subscriber')
                .set('Accept', 'application/json')
            expect(response.status).toEqual(200)
            expect(response.body.data).toEqual([{name: 'UTC'}])
        })

        it('rejects requests without authentication with 401', async () => {
            const response = await request(app.getHttpServer())
                .get('/api/timezones')
                .set('Accept', 'application/json')
            expect(response.status).toEqual(401)
        })
    })

    describe('Timezones DELETE', () => {
        it('delete the fixtures', async () => {
            if (provisioningSubscriberId)
                await db.provisioning.VoipSubscriber.delete(provisioningSubscriberId)
            // the billing subscriber is deleted with its contract
            if (contractId)
                await db.billing.Contract.delete(contractId)
            if (contactId)
                await db.billing.Contact.delete(contactId)
            if (billingDomainId)
                await db.billing.Domain.delete(billingDomainId)
            if (provisioningDomainId)
                await db.provisioning.VoipDomain.delete(provisioningDomainId)
        })

        it('delete mock admin', async () => {
            await db.billing.Admin.delete({login: creds.username})
        })
    })
})

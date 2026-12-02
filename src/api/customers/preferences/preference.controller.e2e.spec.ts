import {randomUUID} from 'crypto'

import {INestApplication} from '@nestjs/common'
import {Test} from '@nestjs/testing'
import request from 'supertest'
import {In, MoreThanOrEqual} from 'typeorm'

import {CustomerPreferenceResponseDto} from './dto/preference-response.dto'
import {CustomerPreferenceModule} from './preference.module'

import {AppModule} from '~/app.module'
import {setupApp} from '~/app.setup'
import {AuthService} from '~/auth/auth.service'
import {RbacRole} from '~/config/constants.config'
import {db} from '~/entities'
import {ContractStatus} from '~/entities/internal/contract.internal.entity'
import {ResellerStatus} from '~/entities/internal/reseller.internal.entity'
import {VoipSubscriberStatus} from '~/entities/internal/voip-subscriber.internal.entity'

const RESELLER_ID = 1
const SIPACCOUNT_PRODUCT_ID = 4

interface Login {
    username: string
    password: string
    realm?: string
}

describe('CustomerPreference', () => {
    let app: INestApplication
    let authService: AuthService
    const worker = process.env.JEST_WORKER_ID
    const suffix = `${worker}${Date.now()}`
    const startedAt = Date.now() / 1000
    const prefix = `e2e-custpref-${suffix}`
    const domain = `${prefix}.example.org`
    const logins: Record<string, Login> = {
        admin: {username: `mockAdminUser${worker}`, password: 'mockAdminPass'},
        reseller: {username: `mockResellerUser${worker}`, password: 'mockAdminPass'},
        ccare: {username: `mockCcareUser${worker}`, password: 'mockAdminPass'},
        subscriberadmin: {username: `wadmin${suffix}@${domain}`, password: 'any', realm: 'subscriber'},
    }
    const contractIds: number[] = []
    const contactIds: number[] = []
    let customerId: number
    let secondCustomerId: number
    let otherResellerCustomerId: number
    let terminatedCustomerId: number
    let otherResellerContractId: number
    let otherResellerId: number
    let billingDomainId: number
    let provisioningDomainId: number
    let subscriberProvisioningId: number
    let locationId: number

    const insertAdmin = async (login: string, role: RbacRole, resellerId: number): Promise<void> => {
        await db.billing.Admin.delete({login})
        const aclRole = await db.billing.AclRole.findOneByOrFail({role})
        await db.billing.Admin.insert({
            reseller_id: resellerId,
            login,
            saltedpass: 'mockAdminSaltedpass',
            saltedpass_modify_timestamp: new Date(),
            role_id: aclRole.id,
            is_master: true,
            is_superuser: role == RbacRole.admin,
            is_system: false,
            is_ccare: role == RbacRole.ccare,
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

    const createContract = async (resellerId: number, status = ContractStatus.Active): Promise<number> => {
        const contact = await db.billing.Contact.create({
            reseller_id: resellerId,
            email: `${prefix}-${contactIds.length}@example.org`,
            create_timestamp: new Date(),
        }).save()
        contactIds.push(contact.id)
        const contract = await db.billing.Contract.create({
            contact_id: contact.id,
            product_id: SIPACCOUNT_PRODUCT_ID,
            status,
            create_timestamp: new Date(),
            modify_timestamp: new Date(),
        }).save()
        contractIds.push(contract.id)
        return contract.id
    }

    // the fixture values replace those set on creation (defaults)
    const setPreference = async (contractId: number, attribute: string, value: string, location?: number): Promise<void> => {
        const preference = await db.provisioning.VoipPreference.findOneByOrFail({attribute})
        await db.provisioning.VoipContractPreference.insert({contract_id: contractId, attribute_id: preference.id, value, location_id: location})
    }

    const get = (url: string, user: Login = logins.admin, accept = 'application/json'): request.Test => {
        const req = request(app.getHttpServer())
            .get(url)
            .auth(user.username, user.password)
            .set('Accept', accept)
        return user.realm ? req.set('X-Auth-Realm', user.realm) : req
    }

    const send = (method: 'put' | 'patch', url: string, body: unknown, user: Login = logins.admin): request.Test => {
        const req = request(app.getHttpServer())[method](url)
            .auth(user.username, user.password)
            .set('Accept', 'application/json')
            .set('Content-Type', method == 'patch' ? 'application/json-patch+json' : 'application/json')
            .set('Prefer', 'return=representation')
        return (user.realm ? req.set('X-Auth-Realm', user.realm) : req).send(body as object)
    }

    const url = (id: number = customerId): string => `/api/customers/${id}/preferences`

    // the stored rows of a customer in id order, of the level or the location
    const storedRows = async (id: number, attribute?: string, onLocation = false): Promise<{id: number, attribute: string, value: string}[]> =>
        (await db.provisioning.VoipContractPreference.find({
            where: {contract_id: id, ...attribute && {voipPreference: {attribute}}},
            relations: {voipPreference: true},
            order: {id: 'ASC'},
        }))
            .filter(row => (row.location_id != null) == onLocation)
            .map(row => ({id: row.id, attribute: row.voipPreference.attribute, value: row.value}))

    const ownerIds = (response: request.Response): number[] =>
        (response.body.data as CustomerPreferenceResponseDto[]).map(preferences => preferences.customer_id)

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [CustomerPreferenceModule, AppModule],
        }).compile()
        authService = moduleRef.get<AuthService>(AuthService)
        app = moduleRef.createNestApplication()
        app.setGlobalPrefix('api')
        setupApp(app)
        await app.init()
        jest.spyOn(authService, 'compareBcryptPassword').mockImplementation(() => Promise.resolve(true))
        await insertAdmin(logins.admin.username, RbacRole.admin, RESELLER_ID)
    })

    afterAll(async () => {
        await app.close()
    })

    describe('', () => { // main tests block
        it('create the fixtures', async () => {
            const now = new Date()
            otherResellerContractId = (await db.billing.Contract.create({
                contact_id: 2, product_id: 3, status: ContractStatus.Active, create_timestamp: now, modify_timestamp: now,
            }).save()).id
            otherResellerId = (await db.billing.Reseller.create({
                contract_id: otherResellerContractId, name: `custpref_reseller_${suffix}`, status: ResellerStatus.Active,
            }).save()).id
            await insertAdmin(logins.reseller.username, RbacRole.reseller, otherResellerId)
            await insertAdmin(logins.ccare.username, RbacRole.ccare, otherResellerId)

            billingDomainId = (await db.billing.Domain.create({domain, reseller_id: RESELLER_ID}).save()).id
            provisioningDomainId = (await db.provisioning.VoipDomain.create({domain}).save()).id
            customerId = await createContract(RESELLER_ID)
            secondCustomerId = await createContract(RESELLER_ID)
            otherResellerCustomerId = await createContract(otherResellerId)
            terminatedCustomerId = await createContract(RESELLER_ID, ContractStatus.Terminated)

            const uuid = randomUUID()
            const username = `admin${suffix}`
            await db.billing.VoipSubscriber.insert({
                contract_id: customerId, uuid, username, domain_id: billingDomainId, status: VoipSubscriberStatus.Active,
            })
            const provisioning = await db.provisioning.VoipSubscriber.insert({
                username,
                domain_id: provisioningDomainId,
                uuid,
                password: randomUUID().slice(0, 16),
                webusername: `w${username}`,
                webpassword: 'mockSubscriberWebpassword',
                webpassword_modify_timestamp: now,
                account_id: customerId,
                create_timestamp: now.toISOString().slice(0, 19).replace('T', ' '),
                admin: true,
            })
            subscriberProvisioningId = (provisioning.identifiers[0] as {id: number}).id

            // the location rows of the same attributes are not part of the customer's preferences
            locationId = (await db.provisioning.VoipContractPreference.query(
                'INSERT INTO provisioning.voip_contract_locations (contract_id, name, description) VALUES (?, ?, ?)',
                [customerId, prefix, ''],
            )).insertId
            await setPreference(customerId, 'concurrent_max', '7')
            await setPreference(customerId, 'ignore_cf_when_hunting', '1')
            await setPreference(customerId, 'allowed_clis', '4311*')
            await setPreference(customerId, 'allowed_clis', '4322*')
            await setPreference(customerId, 'concurrent_max', '99', locationId)
            await setPreference(customerId, 'allowed_clis', '4399*', locationId)
            await setPreference(secondCustomerId, 'concurrent_max', '2')
            await setPreference(otherResellerCustomerId, 'concurrent_max', '5')
            await setPreference(terminatedCustomerId, 'concurrent_max', '1')
        })

        describe('GET', () => {
            it('reads the rows of the customer only, not those of its locations', async () => {
                const response = await get(url())
                expect(response.status).toEqual(200)
                expect(response.body).toMatchObject({
                    customer_id: customerId,
                    concurrent_max: 7,
                    ignore_cf_when_hunting: true,
                    allowed_clis: {type: 'link', url: `${url()}/@allowed_clis`, total_count: 2},
                })
                expect(response.body).not.toHaveProperty('id')
                const lists = await get(`${url()}?inline=allowed_clis`)
                expect(lists.body.allowed_clis).toEqual(['4311*', '4322*'])
                const page = await get(`${url()}/@allowed_clis`)
                expect(page.body.total_count).toEqual(2)
            })

            it('filters by preference and value over the rows of the customer only', async () => {
                const ids = `customer_id=${customerId},${secondCustomerId}`
                const set = await get(`/api/customers/preferences?${ids}&attribute=allowed_clis`)
                expect(ownerIds(set)).toEqual([customerId])
                const value = await get(`/api/customers/preferences?${ids}&attribute=concurrent_max&value=7`)
                expect(ownerIds(value)).toEqual([customerId])
                const location = await get(`/api/customers/preferences?${ids}&attribute=concurrent_max&value=99`)
                expect(location.body.total_count).toEqual(0)
                const lists = await get(`/api/customers/preferences?${ids}&attribute=allowed_clis&value=4399*`)
                expect(lists.body.total_count).toEqual(0)
            })

            it('lists the collection with links to the preferences of the owners and filters by reseller', async () => {
                const response = await get(`/api/customers/preferences?reseller_id=${RESELLER_ID}&customer_id=${customerId},${secondCustomerId},${terminatedCustomerId}`)
                expect(response.status).toEqual(200)
                expect(ownerIds(response)).toEqual([customerId, secondCustomerId])
                const hal = await get(`/api/customers/preferences?customer_id=${customerId}`, logins.admin, 'application/hal+json')
                expect(hal.body._embedded['ngcp:customers/preferences'][0]._links.self).toEqual({href: url()})
            })

            it('404s a terminated customer', async () => {
                expect((await get(url(terminatedCustomerId))).status).toEqual(404)
            })

            it('scopes reseller and ccare to the customers of their reseller', async () => {
                for (const user of [logins.reseller, logins.ccare]) {
                    expect((await get(url(), user)).status).toEqual(404)
                    expect((await get(url(otherResellerCustomerId), user)).status).toEqual(200)
                    const response = await get(`/api/customers/preferences?customer_id=${customerId},${otherResellerCustomerId}`, user)
                    expect(ownerIds(response)).toEqual([otherResellerCustomerId])
                }
            })

            it('shows subscriberadmin its own customer with the attributes exposed to customers', async () => {
                const response = await get(url(), logins.subscriberadmin)
                expect(response.status).toEqual(200)
                expect(response.body).toMatchObject({customer_id: customerId, ignore_cf_when_hunting: true})
                expect(response.body).not.toHaveProperty('concurrent_max')
                expect((await get(url(secondCustomerId), logins.subscriberadmin)).status).toEqual(404)
                const list = await get('/api/customers/preferences', logins.subscriberadmin)
                expect(ownerIds(list)).toEqual([customerId])
            })

            it('answers /customers/preferences before /customers/:id', async () => {
                expect((await get('/api/customers/preferences')).status).toEqual(200)
            })
        })

        describe('PUT', () => {
            it('changes the row of the customer and leaves the location row alone', async () => {
                const [locationRow] = await storedRows(customerId, 'concurrent_max', true)
                const [row] = await storedRows(customerId, 'concurrent_max')
                const read = await get(url())
                const response = await send('put', url(), {...read.body, concurrent_max: 8})
                expect(response.status).toEqual(200)
                expect(response.body.concurrent_max).toEqual(8)
                expect(await storedRows(customerId, 'concurrent_max')).toEqual([{...row, value: '8'}])
                expect(await storedRows(customerId, 'concurrent_max', true)).toEqual([locationRow])
            })

            it('removes an absent attribute of the customer and keeps the location rows', async () => {
                const [locationRow] = await storedRows(customerId, 'allowed_clis', true)
                const read = await get(url())
                const response = await send('put', url(), {...read.body, allowed_clis: [], ignore_cf_when_hunting: undefined})
                expect(response.status).toEqual(200)
                expect(await storedRows(customerId, 'allowed_clis')).toEqual([])
                expect(await storedRows(customerId, 'ignore_cf_when_hunting')).toEqual([])
                expect(await storedRows(customerId, 'allowed_clis', true)).toEqual([locationRow])
            })

            it('404s a customer of another reseller', async () => {
                expect((await send('put', url(), {}, logins.reseller)).status).toEqual(404)
            })

            it('replaces the preferences of several owners', async () => {
                const invalid = await send('put', '/api/customers/preferences', {
                    [customerId]: {concurrent_max: 3},
                    [secondCustomerId]: {concurrent_max: 'x'},
                })
                expect(invalid.status).toEqual(422)
                expect(invalid.body.errors).toEqual([expect.objectContaining({pointer: `/${secondCustomerId}/concurrent_max`, code: 'PREFERENCE_VALUE_INVALID'})])
                const response = await send('put', '/api/customers/preferences', {
                    [customerId]: {concurrent_max: 3},
                    [secondCustomerId]: {concurrent_max: 4},
                })
                expect(response.status).toEqual(200)
                expect((await storedRows(customerId, 'concurrent_max')).map(row => row.value)).toEqual(['3'])
                expect((await storedRows(secondCustomerId, 'concurrent_max')).map(row => row.value)).toEqual(['4'])
                expect((await storedRows(customerId, 'concurrent_max', true)).map(row => row.value)).toEqual(['99'])
            })
        })

        describe('PATCH', () => {
            it('appends to a list keeping the location rows', async () => {
                const [locationRow] = await storedRows(customerId, 'allowed_clis', true)
                await send('patch', url(), [{op: 'add', path: '/allowed_clis/-', value: '4301*'}])
                const response = await send('patch', url(), [{op: 'add', path: '/allowed_clis/-', value: '4302*'}])
                expect(response.status).toEqual(200)
                expect((await storedRows(customerId, 'allowed_clis')).map(row => row.value)).toEqual(['4301*', '4302*'])
                expect(await storedRows(customerId, 'allowed_clis', true)).toEqual([locationRow])
            })

            it('patches the preferences of several owners', async () => {
                const response = await send('patch', '/api/customers/preferences', {
                    [customerId]: [{op: 'replace', path: '/concurrent_max', value: 11}],
                    [secondCustomerId]: [{op: 'replace', path: '/concurrent_max', value: 12}],
                })
                expect(response.status).toEqual(200)
                expect((await storedRows(customerId, 'concurrent_max')).map(row => row.value)).toEqual(['11'])
                expect((await storedRows(secondCustomerId, 'concurrent_max')).map(row => row.value)).toEqual(['12'])
            })

            it('lets subscriberadmin write the attributes exposed to customers only', async () => {
                const response = await send('patch', url(), [{op: 'replace', path: '/ignore_cf_when_hunting', value: false}], logins.subscriberadmin)
                expect(response.status).toEqual(200)
                expect(response.body.ignore_cf_when_hunting).toEqual(false)
                const hidden = await send('patch', url(), [{op: 'replace', path: '/concurrent_max', value: 1}], logins.subscriberadmin)
                expect(hidden.status).toEqual(422)
                expect(hidden.body.errors).toEqual([expect.objectContaining({code: 'PREFERENCE_UNKNOWN'})])
            })
        })

        describe('journal', () => {
            it('journals the writes of the preferences', async () => {
                const journals = await db.billing.Journal.findBy({resource_name: 'customers/preferences', resource_id: customerId})
                expect(journals.length).toBeGreaterThan(0)
                const response = await get(`${url()}/journal`)
                expect(response.status).toEqual(200)
                expect(response.body.total_count).toEqual(journals.length)
            })
        })
    })

    describe('CustomerPreference DELETE', () => {
        it('delete the fixtures', async () => {
            if (subscriberProvisioningId)
                await db.provisioning.VoipSubscriber.delete(subscriberProvisioningId)
            if (contractIds.length) {
                await db.provisioning.VoipContractPreference.delete({contract_id: In(contractIds)})
                await db.billing.Journal.delete({resource_name: 'customers/preferences', resource_id: In(contractIds), timestamp: MoreThanOrEqual(startedAt)})
            }
            if (locationId)
                await db.provisioning.VoipContractPreference.query('DELETE FROM provisioning.voip_contract_locations WHERE id = ?', [locationId])
            // the billing subscribers are deleted with their contracts
            if (contractIds.length)
                await db.billing.Contract.delete(contractIds)
            if (contactIds.length)
                await db.billing.Contact.delete(contactIds)
            if (otherResellerId)
                await db.billing.Reseller.delete(otherResellerId)
            if (otherResellerContractId)
                await db.billing.Contract.delete(otherResellerContractId)
            if (billingDomainId)
                await db.billing.Domain.delete(billingDomainId)
            if (provisioningDomainId)
                await db.provisioning.VoipDomain.delete(provisioningDomainId)
        })

        it('delete mock admins', async () => {
            await db.billing.Admin.delete({login: In([logins.admin.username, logins.reseller.username, logins.ccare.username])})
        })
    })
})

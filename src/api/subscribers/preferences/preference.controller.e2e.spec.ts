import {randomUUID} from 'crypto'

import {INestApplication} from '@nestjs/common'
import {Test} from '@nestjs/testing'
import request from 'supertest'
import {In, MoreThanOrEqual} from 'typeorm'

import {SubscriberPreferenceResponseDto} from './dto/preference-response.dto'
import {SubscriberPreferenceModule} from './preference.module'

import {AppModule} from '~/app.module'
import {setupApp} from '~/app.setup'
import {AuthService} from '~/auth/auth.service'
import {RbacRole} from '~/config/constants.config'
import {db} from '~/entities'
import {ContractStatus} from '~/entities/internal/contract.internal.entity'
import {VoipSubscriberStatus} from '~/entities/internal/voip-subscriber.internal.entity'

const RESELLER_ID = 1
const SIPACCOUNT_PRODUCT_ID = 4

interface Login {
    username: string
    password: string
    realm?: string
}

interface Fixture {
    id: number
    provisioningId: number
    uuid: string
    webusername: string
    // the cli of its number
    cli?: string
}

describe('SubscriberPreference', () => {
    let app: INestApplication
    let authService: AuthService
    const worker = process.env.JEST_WORKER_ID
    const suffix = `${worker}${Date.now()}`
    const startedAt = Date.now() / 1000
    const prefix = `e2e-subpref-${suffix}`
    const domain = `${prefix}.example.org`
    // unique number block of the run, 43 97 <sn>
    const snBase = `${worker}${String(Date.now()).slice(-8)}`
    const creds: Login = {username: `mockAdminUser${worker}`, password: 'mockAdminPass'}
    const contractIds: number[] = []
    const contactIds: number[] = []
    const numberIds: number[] = []
    const soundSetIds: number[] = []
    const subscribers: Record<string, Fixture> = {}
    let billingDomainId: number
    let provisioningDomainId: number
    let customerId: number
    let otherCustomerId: number
    let profileSetId: number
    let profileId: number
    let ownSoundSetId: number
    let otherCustomerSoundSetId: number
    let exposedSoundSetId: number
    let hiddenSoundSetId: number

    const insertAdmin = async (login: string): Promise<void> => {
        await db.billing.Admin.delete({login})
        const aclRole = await db.billing.AclRole.findOneByOrFail({role: RbacRole.admin})
        await db.billing.Admin.insert({
            reseller_id: RESELLER_ID,
            login,
            saltedpass: 'mockAdminSaltedpass',
            saltedpass_modify_timestamp: new Date(),
            role_id: aclRole.id,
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
    }

    const createContract = async (): Promise<number> => {
        const contact = await db.billing.Contact.create({
            reseller_id: RESELLER_ID,
            email: `${prefix}-${contactIds.length}@example.org`,
            create_timestamp: new Date(),
        }).save()
        contactIds.push(contact.id)
        const contract = await db.billing.Contract.create({
            contact_id: contact.id,
            product_id: SIPACCOUNT_PRODUCT_ID,
            status: ContractStatus.Active,
            create_timestamp: new Date(),
            modify_timestamp: new Date(),
        }).save()
        contractIds.push(contract.id)
        return contract.id
    }

    const createSubscriber = async (
        name: string,
        contractId: number,
        sn: string,
        billing: Partial<db.billing.VoipSubscriber> = {},
        provisioning: Partial<db.provisioning.VoipSubscriber> = {},
    ): Promise<Fixture> => {
        const uuid = randomUUID()
        const username = `${name}${suffix}`
        const result = await db.billing.VoipSubscriber.insert({
            contract_id: contractId,
            uuid,
            username,
            domain_id: billingDomainId,
            status: VoipSubscriberStatus.Active,
            ...billing,
        })
        const now = new Date()
        const provisioningResult = await db.provisioning.VoipSubscriber.insert({
            username,
            domain_id: provisioningDomainId,
            uuid,
            password: randomUUID().slice(0, 16),
            webusername: `w${username}`,
            webpassword: 'mockSubscriberWebpassword',
            webpassword_modify_timestamp: now,
            account_id: contractId,
            create_timestamp: now.toISOString().slice(0, 19).replace('T', ' '),
            ...provisioning,
        })
        const id = (result.identifiers[0] as {id: number}).id
        const number = await db.billing.VoipNumber.create({cc: 43, ac: '97', sn: `${snBase}${sn}`, reseller_id: RESELLER_ID, subscriber_id: id}).save()
        numberIds.push(number.id)
        await db.kamailio.VoicemailUser.insert({customer_id: uuid, mailbox: 'initial'})
        subscribers[name] = {
            id,
            provisioningId: (provisioningResult.identifiers[0] as {id: number}).id,
            uuid,
            webusername: `w${username}`,
            cli: `4397${snBase}${sn}`,
        }
        return subscribers[name]
    }

    // the fixture values are plain rows, like those a subscriber gets on creation
    const setPreference = async (subscriber: Fixture, attribute: string, value: string): Promise<void> => {
        const preference = await db.provisioning.VoipPreference.findOneByOrFail({attribute})
        await db.provisioning.VoipUsrPreference.insert({subscriber_id: subscriber.provisioningId, attribute_id: preference.id, value})
    }

    const login = (name: string): Login => ({username: `${subscribers[name].webusername}@${domain}`, password: 'any', realm: 'subscriber'})

    const get = (url: string, user: Login = creds, accept = 'application/json'): request.Test => {
        const req = request(app.getHttpServer())
            .get(url)
            .auth(user.username, user.password)
            .set('Accept', accept)
        return user.realm ? req.set('X-Auth-Realm', user.realm) : req
    }

    const send = (method: 'put' | 'patch', url: string, body: unknown, user: Login = creds): request.Test => {
        const req = request(app.getHttpServer())[method](url)
            .auth(user.username, user.password)
            .set('Accept', 'application/json')
            .set('Content-Type', method == 'patch' ? 'application/json-patch+json' : 'application/json')
            .set('Prefer', 'return=representation')
        return (user.realm ? req.set('X-Auth-Realm', user.realm) : req).send(body as object)
    }

    const url = (name: string): string => `/api/subscribers/${subscribers[name].id}/preferences`

    // the stored rows of a subscriber in id order, of one attribute or all
    const storedRows = async (name: string, attribute?: string): Promise<{id: number, attribute: string, value: string}[]> =>
        (await db.provisioning.VoipUsrPreference.find({
            where: {subscriber_id: subscribers[name].provisioningId, ...attribute && {voipPreference: {attribute}}},
            relations: {voipPreference: true},
            order: {id: 'ASC'},
        })).map(row => ({id: row.id, attribute: row.voipPreference.attribute, value: row.value}))

    const mailbox = async (name: string): Promise<string> =>
        (await db.kamailio.VoicemailUser.findOneByOrFail({customer_id: subscribers[name].uuid})).mailbox

    const ownerIds = (response: request.Response): number[] =>
        (response.body.data as SubscriberPreferenceResponseDto[]).map(preferences => preferences.subscriber_id)

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [SubscriberPreferenceModule, AppModule],
        }).compile()
        authService = moduleRef.get<AuthService>(AuthService)
        app = moduleRef.createNestApplication()
        app.setGlobalPrefix('api')
        setupApp(app)
        await app.init()
        jest.spyOn(authService, 'compareBcryptPassword').mockImplementation(() => Promise.resolve(true))
        await insertAdmin(creds.username)
    })

    afterAll(async () => {
        await app.close()
    })

    describe('', () => { // main tests block
        it('create the fixtures', async () => {
            billingDomainId = (await db.billing.Domain.create({domain, reseller_id: RESELLER_ID}).save()).id
            provisioningDomainId = (await db.provisioning.VoipDomain.create({domain}).save()).id
            customerId = await createContract()
            otherCustomerId = await createContract()

            profileSetId = (await db.provisioning.VoipSubscriberProfileSet.insert({reseller_id: RESELLER_ID, name: prefix, description: ''})).identifiers[0].id
            profileId = (await db.provisioning.VoipSubscriberProfile.insert({set_id: profileSetId, name: 'default', description: '', set_default: true})).identifiers[0].id
            for (const attribute of ['language', 'cli']) {
                const preference = await db.provisioning.VoipPreference.findOneByOrFail({attribute})
                await db.provisioning.VoipSubscriberProfileAttribute.insert({profile_id: profileId, attribute_id: preference.id})
            }

            await createSubscriber('admin', customerId, '10', {}, {admin: true})
            await createSubscriber('user', customerId, '20')
            await createSubscriber('profiled', customerId, '30', {}, {profile_id: profileId})
            await createSubscriber('terminated', customerId, '40', {status: VoipSubscriberStatus.Terminated})
            await createSubscriber('other', otherCustomerId, '50')

            ownSoundSetId = (await db.provisioning.VoipSoundSet.insert({reseller_id: RESELLER_ID, contract_id: customerId, name: `own${suffix}`})).identifiers[0].id
            otherCustomerSoundSetId = (await db.provisioning.VoipSoundSet.insert({reseller_id: RESELLER_ID, contract_id: otherCustomerId, name: `other${suffix}`})).identifiers[0].id
            exposedSoundSetId = (await db.provisioning.VoipSoundSet.insert({reseller_id: RESELLER_ID, name: `exposed${suffix}`, expose_to_customer: true})).identifiers[0].id
            hiddenSoundSetId = (await db.provisioning.VoipSoundSet.insert({reseller_id: RESELLER_ID, name: `hidden${suffix}`})).identifiers[0].id
            soundSetIds.push(ownSoundSetId, otherCustomerSoundSetId, exposedSoundSetId, hiddenSoundSetId)

            const admin = subscribers.admin
            await setPreference(admin, 'display_name', 'Alice')
            await setPreference(admin, 'concurrent_max', '3')
            await setPreference(admin, 'nat_sipping', 'yes')
            await setPreference(admin, 'ignore_allowed_ips', '1')
            await setPreference(admin, 'allowed_clis', '4311*')
            await setPreference(admin, 'allowed_clis', '4322*')
            await setPreference(admin, 'language', 'de')
            const user = subscribers.user
            await setPreference(user, 'display_name', 'Bob')
            await setPreference(user, 'language', 'en')
            await setPreference(user, 'block_in_list', '4399')
            await setPreference(user, 'lock', '3')
            const profiled = subscribers.profiled
            await setPreference(profiled, 'language', 'fr')
            await setPreference(profiled, 'display_name', 'Carol')
            await setPreference(profiled, 'contract_sound_set', `${ownSoundSetId}`)
            await setPreference(profiled, 'block_in_list', '4398')
        })

        describe('GET as admin', () => {
            it('reads the preferences with typed values and lists as links', async () => {
                const response = await get(url('admin'))
                expect(response.status).toEqual(200)
                expect(response.body).toMatchObject({
                    subscriber_id: subscribers.admin.id,
                    display_name: 'Alice',
                    concurrent_max: 3,
                    nat_sipping: 'yes',
                    ignore_allowed_ips: true,
                    allowed_clis: {type: 'link', url: `${url('admin')}/@allowed_clis`, total_count: 2},
                    block_in_list: {type: 'link', total_count: 0},
                })
                expect(response.body).not.toHaveProperty('id')
            })

            it('pages and filters a list', async () => {
                const response = await get(`${url('admin')}/@allowed_clis?value=4311*`)
                expect(response.status).toEqual(200)
                expect(response.body.data).toEqual([{value: '4311*'}])
                expect(response.body.total_count).toEqual(1)
            })

            it('lists the preferences of the subscribers of a customer without the terminated ones', async () => {
                const response = await get(`/api/subscribers/preferences?customer_id=${customerId}`)
                expect(ownerIds(response)).toEqual([subscribers.admin.id, subscribers.user.id, subscribers.profiled.id])
                expect((await get(url('terminated'))).status).toEqual(404)
            })

            it('filters by preference and value', async () => {
                const ids = `customer_id=${customerId}`
                const set = await get(`/api/subscribers/preferences?${ids}&attribute=allowed_clis`)
                expect(ownerIds(set)).toEqual([subscribers.admin.id])
                const value = await get(`/api/subscribers/preferences?${ids}&attribute=allowed_clis&value=43*`)
                expect(ownerIds(value)).toEqual([subscribers.admin.id])
                const none = await get(`/api/subscribers/preferences?${ids}&attribute=allowed_clis&value=44*`)
                expect(none.body.total_count).toEqual(0)
                const language = await get(`/api/subscribers/preferences?${ids}&attribute=language&value=en,fr`)
                expect(ownerIds(language)).toEqual([subscribers.user.id, subscribers.profiled.id])
            })

            it('keeps /subscribers/:id for the subscriber', async () => {
                expect((await get(`/api/subscribers/${subscribers.admin.id}`)).status).toEqual(200)
            })
        })

        describe('GET as subscriber roles', () => {
            it('shows subscriberadmin the attributes exposed to customers', async () => {
                const response = await get(url('user'), login('admin'))
                expect(response.status).toEqual(200)
                expect(response.body).toMatchObject({subscriber_id: subscribers.user.id, language: 'en'})
                expect(response.body).not.toHaveProperty('display_name')
                expect(response.body).not.toHaveProperty('lock')
            })

            it('shows subscriber the attributes exposed to subscribers', async () => {
                const response = await get(url('user'), login('user'))
                expect(response.status).toEqual(200)
                expect(response.body).toMatchObject({language: 'en', block_in_list: {type: 'link', total_count: 1}})
                expect(response.body).not.toHaveProperty('display_name')
                expect(response.body).not.toHaveProperty('cli')
            })

            it('scopes subscriberadmin to its customer and subscriber to itself', async () => {
                expect((await get(url('other'), login('admin'))).status).toEqual(404)
                const admin = await get('/api/subscribers/preferences', login('admin'))
                expect(ownerIds(admin)).toEqual([subscribers.admin.id, subscribers.user.id, subscribers.profiled.id])
                expect((await get(url('admin'), login('user'))).status).toEqual(404)
                const user = await get('/api/subscribers/preferences', login('user'))
                expect(ownerIds(user)).toEqual([subscribers.user.id])
            })

            it('shows subscriber roles only the attributes of the subscriber profile', async () => {
                const response = await get(url('profiled'), login('admin'))
                expect(response.body).toMatchObject({language: 'fr'})
                for (const attribute of ['contract_sound_set', 'block_in_list', 'display_name'])
                    expect(response.body).not.toHaveProperty(attribute)
                expect((await get(`${url('profiled')}/@block_in_list`, login('admin'))).status).toEqual(404)
                expect((await get(`${url('user')}/@block_in_list`, login('admin'))).status).toEqual(200)
                const admin = await get(url('profiled'))
                expect(admin.body).toMatchObject({contract_sound_set: ownSoundSetId, block_in_list: {total_count: 1}})
            })

            it('counts the lists of each subscriber by its own attributes', async () => {
                const response = await get(`/api/subscribers/preferences?customer_id=${customerId}&inline=block_in_list`, login('admin'))
                const [, user, profiled] = response.body.data as Record<string, unknown>[]
                expect(user.block_in_list).toEqual(['4399'])
                expect(profiled).not.toHaveProperty('block_in_list')
            })
        })

        describe('PUT and PATCH as admin', () => {
            it('keeps the row ids on a round trip', async () => {
                const before = await storedRows('admin')
                const read = await get(url('admin'))
                const response = await send('put', url('admin'), read.body)
                expect(response.status).toEqual(200)
                expect(await storedRows('admin')).toEqual(before)
            })

            it('appends to a list and removes by value', async () => {
                const before = await storedRows('admin', 'allowed_clis')
                const added = await send('patch', url('admin'), [{op: 'add', path: '/allowed_clis/-', value: '4333*'}])
                expect(added.status).toEqual(200)
                const rows = await storedRows('admin', 'allowed_clis')
                expect(rows.map(row => row.value)).toEqual(['4311*', '4322*', '4333*'])
                expect(rows.slice(0, 2)).toEqual(before)
                const removed = await send('patch', url('admin'), [{op: 'remove', path: '/allowed_clis', value: '4322*'}])
                expect(removed.status).toEqual(200)
                expect((await storedRows('admin', 'allowed_clis')).map(row => row.value)).toEqual(['4311*', '4333*'])
                const missing = await send('patch', url('admin'), [{op: 'remove', path: '/allowed_clis', value: '4399*'}])
                expect(missing.status).toEqual(409)
                expect(missing.body.errors).toEqual([expect.objectContaining({code: 'PREFERENCE_VALUE_NOT_FOUND'})])
            })

            it('keeps lock read-only', async () => {
                const response = await send('put', url('user'), {lock: '2'})
                expect(response.status).toEqual(422)
                expect(response.body.errors).toEqual([expect.objectContaining({pointer: '/lock', code: 'PREFERENCE_READ_ONLY'})])
                expect((await storedRows('user', 'lock')).map(row => row.value)).toEqual(['3'])
            })

            it('lets the voicemail mailbox follow voicemail_echo_number, else the cli', async () => {
                expect(await mailbox('admin')).toEqual('initial')
                expect((await send('patch', url('admin'), [{op: 'add', path: '/cli', value: subscribers.admin.cli}])).status).toEqual(200)
                expect(await mailbox('admin')).toEqual(subscribers.admin.cli)
                expect((await send('patch', url('admin'), [{op: 'add', path: '/voicemail_echo_number', value: '5000'}])).status).toEqual(200)
                expect(await mailbox('admin')).toEqual('5000')
                expect((await send('patch', url('admin'), [{op: 'remove', path: '/voicemail_echo_number'}])).status).toEqual(200)
                expect(await mailbox('admin')).toEqual(subscribers.admin.cli)
                expect((await send('patch', url('admin'), [{op: 'replace', path: '/display_name', value: 'Alice 2'}])).status).toEqual(200)
                expect(await mailbox('admin')).toEqual(subscribers.admin.cli)
            })

            it('moves the mailboxes of several subscribers with a bulk write', async () => {
                const [admin, user] = [await get(url('admin')), await get(url('user'))]
                const bodies = {
                    [subscribers.admin.id]: {...admin.body, cli: subscribers.admin.cli},
                    [subscribers.user.id]: {...user.body, cli: subscribers.user.cli},
                }
                expect((await send('put', '/api/subscribers/preferences', bodies)).status).toEqual(200)
                expect(await mailbox('admin')).toEqual(subscribers.admin.cli)
                expect(await mailbox('user')).toEqual(subscribers.user.cli)
            })

            it('replaces and changes the preferences of several owners', async () => {
                const [admin, user] = [await get(url('admin')), await get(url('user'))]
                const bodies = {
                    [subscribers.admin.id]: {...admin.body, concurrent_max: 5},
                    [subscribers.user.id]: {...user.body, concurrent_max: 6},
                }
                expect((await send('put', '/api/subscribers/preferences', bodies)).status).toEqual(200)
                expect((await storedRows('admin', 'concurrent_max')).map(row => row.value)).toEqual(['5'])
                expect((await storedRows('user', 'concurrent_max')).map(row => row.value)).toEqual(['6'])
                const patch = await send('patch', '/api/subscribers/preferences', {[subscribers.admin.id]: [{op: 'replace', path: '/concurrent_max', value: 7}]})
                expect(patch.status).toEqual(200)
                expect((await storedRows('admin', 'concurrent_max')).map(row => row.value)).toEqual(['7'])
            })

            it('journals the writes of the preferences', async () => {
                const journals = await db.billing.Journal.findBy({resource_name: 'subscribers/preferences', resource_id: subscribers.admin.id})
                expect(journals.length).toBeGreaterThan(0)
                const response = await get(`${url('admin')}/journal`)
                expect(response.status).toEqual(200)
                expect(response.body.total_count).toEqual(journals.length)
            })
        })

        describe('PUT and PATCH as subscriber roles', () => {
            it('rejects attributes hidden from subscriber', async () => {
                const response = await send('put', url('user'), {display_name: 'x', cli: subscribers.user.cli, language: 'en'}, login('user'))
                expect(response.status).toEqual(422)
                expect(response.body.errors.map((error: {pointer: string, code: string}) => [error.pointer, error.code]))
                    .toEqual([['/cli', 'PREFERENCE_UNKNOWN'], ['/display_name', 'PREFERENCE_UNKNOWN']])
            })

            it('writes the exposed attributes of subscriber and keeps the others', async () => {
                const response = await send('put', url('user'), {language: 'de', block_in_list: {type: 'link', url: ''}}, login('user'))
                expect(response.status).toEqual(200)
                expect((await storedRows('user', 'language')).map(row => row.value)).toEqual(['de'])
                expect((await storedRows('user', 'display_name')).map(row => row.value)).toEqual(['Bob'])
                expect((await storedRows('user', 'block_in_list')).map(row => row.value)).toEqual(['4399'])
            })

            it('404s the subscriber of another customer', async () => {
                const response = await send('put', url('other'), {language: 'de'}, login('admin'))
                expect(response.status).toEqual(404)
            })

            it('accepts numbers of the own customer as cli of subscriberadmin and moves the mailbox', async () => {
                const response = await send('put', url('user'), {cli: subscribers.admin.cli, language: 'de'}, login('admin'))
                expect(response.status).toEqual(200)
                expect((await storedRows('user', 'cli')).map(row => row.value)).toEqual([subscribers.admin.cli])
                expect(await mailbox('user')).toEqual(subscribers.admin.cli)
            })

            it('rejects numbers of another customer and unknown ones as cli of subscriberadmin', async () => {
                for (const cli of [subscribers.other.cli, '4300000'])
                    expect((await send('patch', url('user'), [{op: 'replace', path: '/cli', value: cli}], login('admin'))).status).toEqual(422)
                const response = await send('put', url('user'), {cli: subscribers.other.cli}, login('admin'))
                expect(response.body.errors).toEqual([expect.objectContaining({pointer: '/cli', code: 'PREFERENCE_CLI_NOT_OWN_NUMBER'})])
                expect((await storedRows('user', 'cli')).map(row => row.value)).toEqual([subscribers.admin.cli])
            })

            it('rejects an attribute outside the profile and keeps its value on PUT', async () => {
                const response = await send('put', url('profiled'), {cli: subscribers.admin.cli}, login('admin'))
                expect(response.status).toEqual(200)
                expect((await storedRows('profiled', 'cli')).map(row => row.value)).toEqual([subscribers.admin.cli])
                const hidden = await send('put', url('profiled'), {contract_sound_set: exposedSoundSetId}, login('admin'))
                expect(hidden.status).toEqual(422)
                expect(hidden.body.errors).toEqual([expect.objectContaining({pointer: '/contract_sound_set', code: 'PREFERENCE_UNKNOWN'})])
                expect((await storedRows('profiled', 'contract_sound_set')).map(row => row.value)).toEqual([`${ownSoundSetId}`])
                expect((await storedRows('profiled', 'display_name')).map(row => row.value)).toEqual(['Carol'])
            })

            it('accepts sound sets of the own customer and exposed ones of the reseller', async () => {
                for (const id of [ownSoundSetId, exposedSoundSetId]) {
                    const response = await send('put', url('user'), {contract_sound_set: id}, login('admin'))
                    expect(response.status).toEqual(200)
                    expect((await storedRows('user', 'contract_sound_set')).map(row => row.value)).toEqual([`${id}`])
                }
            })

            it('rejects other sound sets like unknown ones', async () => {
                for (const id of [otherCustomerSoundSetId, hiddenSoundSetId, 2147483647]) {
                    const response = await send('put', url('user'), {contract_sound_set: id}, login('user'))
                    expect(response.status).toEqual(422)
                    expect(response.body.errors).toEqual([expect.objectContaining({pointer: '/contract_sound_set', code: 'PREFERENCE_REFERENCE_NOT_FOUND'})])
                }
            })

            it('rejects a bulk write of a subscriber of another customer with 422', async () => {
                const response = await send('put', '/api/subscribers/preferences', {[subscribers.other.id]: {language: 'de'}}, login('admin'))
                expect(response.status).toEqual(422)
                expect(response.body.errors).toEqual([expect.objectContaining({pointer: `/${subscribers.other.id}`})])
            })

            it('lets admin roles use any sound set of the reseller', async () => {
                const response = await send('put', url('user'), {contract_sound_set: otherCustomerSoundSetId})
                expect(response.status).toEqual(200)
            })
        })
    })

    describe('SubscriberPreference DELETE', () => {
        it('delete the fixtures', async () => {
            const provisioningIds = Object.values(subscribers).map(subscriber => subscriber.provisioningId)
            if (provisioningIds.length) {
                await db.provisioning.VoipUsrPreference.delete({subscriber_id: In(provisioningIds)})
                await db.kamailio.VoicemailUser.delete({customer_id: In(Object.values(subscribers).map(subscriber => subscriber.uuid))})
                await db.provisioning.VoipSubscriber.delete(provisioningIds)
                await db.billing.Journal.delete({resource_name: 'subscribers/preferences', resource_id: In(Object.values(subscribers).map(subscriber => subscriber.id)), timestamp: MoreThanOrEqual(startedAt)})
            }
            if (soundSetIds.length)
                await db.provisioning.VoipSoundSet.delete(soundSetIds)
            if (profileSetId) {
                await db.provisioning.VoipSubscriberProfileAttribute.delete({profile_id: profileId})
                await db.provisioning.VoipSubscriberProfileSet.delete(profileSetId)
            }
            if (numberIds.length)
                await db.billing.VoipNumber.delete(numberIds)
            // the billing subscribers are deleted with their contracts
            if (contractIds.length)
                await db.billing.Contract.delete(contractIds)
            if (contactIds.length)
                await db.billing.Contact.delete(contactIds)
            if (billingDomainId)
                await db.billing.Domain.delete(billingDomainId)
            if (provisioningDomainId)
                await db.provisioning.VoipDomain.delete(provisioningDomainId)
        })

        it('delete mock admins', async () => {
            await db.billing.Admin.delete({login: creds.username})
        })
    })
})

import {randomUUID} from 'crypto'

import {INestApplication} from '@nestjs/common'
import {Test} from '@nestjs/testing'
import request from 'supertest'
import {In} from 'typeorm'

import {SubscriberEffectivePreferenceResponseDto} from './dto/effective-preference-response.dto'
import {SubscriberEffectivePreferenceModule} from './effective-preference.module'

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
    webusername: string
}

describe('SubscriberEffectivePreference', () => {
    let app: INestApplication
    let authService: AuthService
    const worker = process.env.JEST_WORKER_ID
    const suffix = `${worker}${Date.now()}`
    const prefix = `e2e-subeff-${suffix}`
    const domain = `${prefix}.example.org`
    const ipGroupId = Number(`7${worker}${String(Date.now()).slice(-7)}`)
    const creds: Login = {username: `mockAdminUser${worker}`, password: 'mockAdminPass'}
    const subscribers: Record<string, Fixture> = {}
    let contractId: number
    let otherContractId: number
    let contactId: number
    let billingDomainId: number
    let provisioningDomainId: number
    let profileSetId: number
    let profileId: number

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
        const contract = await db.billing.Contract.create({
            contact_id: contactId,
            product_id: SIPACCOUNT_PRODUCT_ID,
            status: ContractStatus.Active,
            create_timestamp: new Date(),
            modify_timestamp: new Date(),
        }).save()
        return contract.id
    }

    const createSubscriber = async (
        name: string,
        contract: number,
        provisioning: Partial<db.provisioning.VoipSubscriber> = {},
    ): Promise<void> => {
        const uuid = randomUUID()
        const username = `${name}${suffix}`
        const result = await db.billing.VoipSubscriber.insert({
            contract_id: contract,
            uuid,
            username,
            domain_id: billingDomainId,
            status: VoipSubscriberStatus.Active,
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
            account_id: contract,
            create_timestamp: now.toISOString().slice(0, 19).replace('T', ' '),
            ...provisioning,
        })
        subscribers[name] = {
            id: (result.identifiers[0] as {id: number}).id,
            provisioningId: (provisioningResult.identifiers[0] as {id: number}).id,
            webusername: `w${username}`,
        }
    }

    const attributeId = async (attribute: string): Promise<number> =>
        (await db.provisioning.VoipPreference.findOneByOrFail({attribute})).id

    const setUser = async (name: string, attribute: string, value: string): Promise<void> => {
        await db.provisioning.VoipUsrPreference.insert({subscriber_id: subscribers[name].provisioningId, attribute_id: await attributeId(attribute), value})
    }

    const setProfile = async (attribute: string, value: string): Promise<void> => {
        await db.provisioning.VoipProfPreference.insert({profile_id: profileId, attribute_id: await attributeId(attribute), value})
    }

    // a new domain has default values, the fixture values replace them
    const setDomain = async (attribute: string, value: string, replace = true): Promise<void> => {
        const id = await attributeId(attribute)
        if (replace)
            await db.provisioning.VoipDomPreference.delete({domain_id: provisioningDomainId, attribute_id: id})
        await db.provisioning.VoipDomPreference.insert({domain_id: provisioningDomainId, attribute_id: id, value})
    }

    const login = (name: string): Login => ({username: `${subscribers[name].webusername}@${domain}`, password: 'any', realm: 'subscriber'})

    const get = (url: string, user: Login = creds): request.Test => {
        const req = request(app.getHttpServer())
            .get(url)
            .auth(user.username, user.password)
            .set('Accept', 'application/json')
        return user.realm ? req.set('X-Auth-Realm', user.realm) : req
    }

    const url = (name: string): string => `/api/subscribers/${subscribers[name].id}/effective-preferences`

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [SubscriberEffectivePreferenceModule, AppModule],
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
            contactId = (await db.billing.Contact.create({reseller_id: RESELLER_ID, email: `${prefix}@example.org`, create_timestamp: new Date()}).save()).id
            contractId = await createContract()
            otherContractId = await createContract()
            profileSetId = (await db.provisioning.VoipSubscriberProfileSet.insert({reseller_id: RESELLER_ID, name: prefix, description: ''})).identifiers[0].id
            profileId = (await db.provisioning.VoipSubscriberProfile.insert({set_id: profileSetId, name: 'default', description: '', set_default: true})).identifiers[0].id
            await db.provisioning.VoipSubscriberProfileAttribute.insert({profile_id: profileId, attribute_id: await attributeId('language')})

            await createSubscriber('admin', contractId, {admin: true})
            await createSubscriber('user', contractId)
            await createSubscriber('profiled', contractId, {profile_id: profileId})
            await createSubscriber('other', otherContractId)

            // domain: the base of everything
            await setDomain('concurrent_max', '9')
            await setDomain('nat_sipping', 'no')
            await setDomain('ua_header_replace', 'dom-agent')
            await setDomain('language', 'de')
            await setDomain('rerouting_codes', '603')
            await setDomain('rerouting_codes', '486', false)
            await setDomain('allowed_ips_grp', `${ipGroupId}`)
            await db.provisioning.VoipAllowedIpGroup.insert({group_id: ipGroupId, ipnet: '10.0.0.0/8'})
            await db.provisioning.VoipAllowedIpGroup.insert({group_id: ipGroupId, ipnet: '192.168.1.1'})
            // profile: wins over the domain for the subscribers with it
            await setProfile('concurrent_max', '5')
            await setProfile('nat_sipping', 'yes')
            await setProfile('rerouting_codes', '480')
            // subscribers: win over profile and domain
            await setUser('admin', 'concurrent_max', '2')
            await setUser('admin', 'rerouting_codes', '601')
            await setUser('profiled', 'ua_header_replace', 'own-agent')
        })

        describe('GET', () => {
            it('shows the values set on the domain only', async () => {
                const response = await get(url('user'))
                expect(response.status).toEqual(200)
                expect(response.body).toMatchObject({
                    subscriber_id: subscribers.user.id,
                    concurrent_max: 9,
                    nat_sipping: 'no',
                    ua_header_replace: 'dom-agent',
                    language: 'de',
                })
                expect(response.body).not.toHaveProperty('display_name')
            })

            it('lets the subscriber win over profile and domain', async () => {
                const response = await get(url('admin'))
                expect(response.body).toMatchObject({concurrent_max: 2, nat_sipping: 'no', ua_header_replace: 'dom-agent'})
            })

            it('lets the profile win over the domain', async () => {
                const response = await get(url('profiled'))
                expect(response.body).toMatchObject({concurrent_max: 5, nat_sipping: 'yes', ua_header_replace: 'own-agent', language: 'de'})
            })

            it('links the lists of the level that applies with their counts', async () => {
                const [admin, user, profiled] = (await Promise.all(['admin', 'user', 'profiled'].map(name => get(url(name))))).map(response => response.body as Record<string, unknown>)
                const link = (name: string, total: number): object => ({type: 'link', url: `${url(name)}/@rerouting_codes`, total_count: total})
                expect(admin.rerouting_codes).toEqual(link('admin', 1))
                expect(user.rerouting_codes).toEqual(link('user', 2))
                expect(profiled.rerouting_codes).toEqual(link('profiled', 1))
                expect(user.allowed_ips).toMatchObject({total_count: 2})
                expect(admin.allowed_ips).toMatchObject({total_count: 2})
            })

            it('inlines the lists of the level that applies', async () => {
                const response = await get(`${url('user')}?inline=rerouting_codes,allowed_ips`)
                expect(response.body.rerouting_codes).toEqual(['603', '486'])
                expect(response.body.allowed_ips).toEqual(['10.0.0.0/8', '192.168.1.1'])
                const profiled = await get(`${url('profiled')}?inline=rerouting_codes`)
                expect(profiled.body.rerouting_codes).toEqual(['480'])
            })

            it('pages and filters an inherited list', async () => {
                const response = await get(`${url('user')}/@rerouting_codes?value=48*&order_by=value`)
                expect(response.status).toEqual(200)
                expect(response.body.data).toEqual([{value: '486'}])
                expect(response.body.total_count).toEqual(1)
                const all = await get(`${url('user')}/@rerouting_codes?order_by=value&order_by_direction=desc`)
                expect(all.body.data).toEqual([{value: '603'}, {value: '486'}])
                const rows = await get(`${url('user')}/@rerouting_codes?rows=1&page=2&order_by=value`)
                expect(rows.body.data).toEqual([{value: '603'}])
                expect(rows.body.total_count).toEqual(2)
            })

            it('pages an inherited IP list', async () => {
                const response = await get(`${url('user')}/@allowed_ips?value=10.*`)
                expect(response.body.data).toEqual([{value: '10.0.0.0/8'}])
                expect(response.body.total_count).toEqual(1)
            })

            it('404s single values and unknown attributes as collections', async () => {
                expect((await get(`${url('user')}/@concurrent_max`)).status).toEqual(404)
                expect((await get(`${url('user')}/@zzz`)).status).toEqual(404)
            })

            it('lists the preferences of the subscribers with their own counts', async () => {
                const response = await get(`/api/subscribers/effective-preferences?customer_id=${contractId}`)
                expect(response.status).toEqual(200)
                const rows = response.body.data as (SubscriberEffectivePreferenceResponseDto & {rerouting_codes: {total_count: number}})[]
                expect(rows.map(preferences => preferences.subscriber_id)).toEqual([subscribers.admin.id, subscribers.user.id, subscribers.profiled.id])
                expect(rows.map(preferences => preferences.rerouting_codes.total_count)).toEqual([1, 2, 1])
            })

            it('rejects the preference filters of the subscriber preferences with 400', async () => {
                for (const query of ['attribute=concurrent_max', 'value=9']) {
                    const response = await get(`/api/subscribers/effective-preferences?${query}`)
                    expect(response.status).toEqual(400)
                }
            })

            it('shows subscriber only the attributes exposed to subscribers', async () => {
                const response = await get(url('user'), login('user'))
                expect(response.status).toEqual(200)
                expect(response.body).toMatchObject({language: 'de'})
                expect(response.body).not.toHaveProperty('concurrent_max')
                const list = await get('/api/subscribers/effective-preferences', login('user'))
                expect(list.body.data.map((preferences: SubscriberEffectivePreferenceResponseDto) => preferences.subscriber_id)).toEqual([subscribers.user.id])
            })

            it('scopes subscriberadmin to its customer and narrows it to the profile of a subscriber', async () => {
                expect((await get(url('other'), login('admin'))).status).toEqual(404)
                const response = await get(url('profiled'), login('admin'))
                expect(response.status).toEqual(200)
                expect(response.body).toMatchObject({language: 'de'})
                expect(response.body).not.toHaveProperty('rerouting_codes')
                expect((await get(`${url('profiled')}/@rerouting_codes`, login('admin'))).status).toEqual(404)
            })

            it('has no write routes', async () => {
                // the collection path is taken by the subscriber route `/subscribers/:id`, which rejects the id
                for (const [route, status] of [[url('user'), 404], ['/api/subscribers/effective-preferences', 400]] as const) {
                    for (const method of ['put', 'patch'] as const) {
                        const response = await request(app.getHttpServer())[method](route)
                            .auth(creds.username, creds.password)
                            .set('Accept', 'application/json')
                            .set('Content-Type', method == 'patch' ? 'application/json-patch+json' : 'application/json')
                            .send(method == 'patch' ? [] : {})
                        expect(response.status).toEqual(status)
                    }
                }
            })
        })
    })

    describe('SubscriberEffectivePreference DELETE', () => {
        it('delete the fixtures', async () => {
            const provisioningIds = Object.values(subscribers).map(subscriber => subscriber.provisioningId)
            if (provisioningIds.length) {
                await db.provisioning.VoipUsrPreference.delete({subscriber_id: In(provisioningIds)})
                await db.provisioning.VoipSubscriber.delete(provisioningIds)
            }
            await db.provisioning.VoipAllowedIpGroup.delete({group_id: ipGroupId})
            if (provisioningDomainId)
                await db.provisioning.VoipDomPreference.delete({domain_id: provisioningDomainId})
            if (profileSetId) {
                await db.provisioning.VoipProfPreference.delete({profile_id: profileId})
                await db.provisioning.VoipSubscriberProfileAttribute.delete({profile_id: profileId})
                await db.provisioning.VoipSubscriberProfileSet.delete(profileSetId)
            }
            // the billing subscribers are deleted with their contracts
            const contractIds = [contractId, otherContractId].filter(id => id)
            if (contractIds.length)
                await db.billing.Contract.delete(contractIds)
            if (contactId)
                await db.billing.Contact.delete(contactId)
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

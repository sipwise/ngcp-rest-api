import {randomUUID} from 'crypto'

import {INestApplication} from '@nestjs/common'
import {Test} from '@nestjs/testing'
import request from 'supertest'
import {In} from 'typeorm'

import {PreferenceMetaEnumValueResponseDto} from './dto/preference-meta-enum-value-response.dto'
import {PreferenceMetaResponseDto} from './dto/preference-meta-response.dto'
import {PreferenceMetaModule} from './preference-meta.module'

import {AppModule} from '~/app.module'
import {setupApp} from '~/app.setup'
import {AuthService} from '~/auth/auth.service'
import {RbacRole} from '~/config/constants.config'
import {db} from '~/entities'
import {ContractStatus} from '~/entities/internal/contract.internal.entity'
import {PreferenceDataType} from '~/entities/internal/preference-definition.internal.entity'
import {VoipSubscriberStatus} from '~/entities/internal/voip-subscriber.internal.entity'
import {PreferenceLevel} from '~/preferences/preference-level'

const SIPACCOUNT_PRODUCT_ID = 4

describe('PreferenceMeta', () => {
    let app: INestApplication
    let authService: AuthService
    const suffix = `${process.env.JEST_WORKER_ID}${Date.now()}`
    const domain = `e2e-meta-${suffix}.example.org`
    const subscriberAdminLogin = `wadmin${suffix}@${domain}`
    // the DB requires the __ prefix for dynamic preferences
    const dynamicAttribute = `__e2e_dynamic_${suffix}`
    let contactId: number
    let contractId: number
    let billingDomainId: number
    let provisioningDomainId: number
    let provisioningSubscriberId: number
    const headers: Record<string, [string, string]> = {}
    const logins = {
        [RbacRole.admin]: `mockAdminUser${process.env.JEST_WORKER_ID}`,
        [RbacRole.reseller]: `mockResellerUser${process.env.JEST_WORKER_ID}`,
    }

    const insertAdmin = async (login: string, role: RbacRole): Promise<void> => {
        await db.billing.Admin.delete({login})
        const aclRole = await db.billing.AclRole.findOneByOrFail({role})
        await db.billing.Admin.insert({
            reseller_id: 1,
            login,
            saltedpass: 'mockAdminSaltedpass',
            saltedpass_modify_timestamp: new Date(),
            role_id: aclRole.id,
            is_master: true,
            is_superuser: role == RbacRole.admin,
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

    const get = (role: string, url: string): request.Test => {
        const req = request(app.getHttpServer()).get(url).set('Accept', 'application/json')
        if (role == RbacRole.subscriberadmin)
            return req.auth(subscriberAdminLogin, 'any').set('X-Auth-Realm', 'subscriber')
        return req.set(...headers[role])
    }

    const byAttribute = async (attribute: string, role: string = RbacRole.admin): Promise<PreferenceMetaResponseDto[]> => {
        const response = await get(role, `/api/preferences-meta?attribute=${attribute}`)
        expect(response.status).toEqual(200)
        return response.body.data as PreferenceMetaResponseDto[]
    }

    const insertSubscriberAdmin = async (): Promise<void> => {
        const now = new Date()
        contactId = (await db.billing.Contact.create({reseller_id: 1, email: `e2e-meta-${suffix}@example.org`, create_timestamp: now}).save()).id
        contractId = (await db.billing.Contract.create({
            contact_id: contactId, product_id: SIPACCOUNT_PRODUCT_ID, status: ContractStatus.Active, create_timestamp: now, modify_timestamp: now,
        }).save()).id
        billingDomainId = (await db.billing.Domain.create({domain, reseller_id: 1}).save()).id
        provisioningDomainId = (await db.provisioning.VoipDomain.create({domain}).save()).id
        const uuid = randomUUID()
        const username = `admin${suffix}`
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
            admin: true,
        })
        provisioningSubscriberId = (provisioning.identifiers[0] as {id: number}).id
    }

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [PreferenceMetaModule, AppModule],
        }).compile()
        authService = moduleRef.get<AuthService>(AuthService)
        app = moduleRef.createNestApplication()
        app.setGlobalPrefix('api')
        setupApp(app)
        await app.init()
        jest.spyOn(authService, 'compareBcryptPassword').mockImplementation(() => Promise.resolve(true))
        for (const [role, login] of Object.entries(logins)) {
            await insertAdmin(login, role as RbacRole)
            const auth = await request(app.getHttpServer())
                .post('/api/auth/jwt')
                .set('Accept', 'application/json')
                .set('Content-Type', 'application/json')
                .send({username: login, password: 'mockAdminPass'})
            expect(auth.status).toEqual(201)
            headers[role] = ['Authorization', 'Bearer ' + auth.body['access_token']]
        }
        await insertSubscriberAdmin()
    })

    afterAll(async () => {
        await app.close()
    })

    describe('', () => { // main tests block
        it('lists the preferences paged, with HAL links', async () => {
            const response = await request(app.getHttpServer())
                .get('/api/preferences-meta?rows=5')
                .set(...headers[RbacRole.admin])
                .set('Accept', 'application/hal+json')
            expect(response.status).toEqual(200)
            expect(response.body.total_count).toBeGreaterThan(5)
            expect(response.body._links.next.href).toContain('page=2')
            expect(response.body._embedded['ngcp:preferences-meta']).toHaveLength(5)
        })

        it('describes a list preference', async () => {
            const [definition] = await byAttribute('allowed_clis')
            expect(definition).toMatchObject({multi_value: true, data_type: 'string', levels: {subscriber: true}})
        })

        it('returns enum values only for enum preferences', async () => {
            const [list] = await byAttribute('allowed_clis')
            expect(list).not.toHaveProperty('enum_values')
            expect((await get(RbacRole.admin, `/api/preferences-meta/${list.id}/@enum_values`)).status).toEqual(404)
            const response = await get(RbacRole.admin, '/api/preferences-meta?rows=1000&data_type=enum')
            expect(response.body.data.every((definition: PreferenceMetaResponseDto) => definition.enum_values)).toBe(true)
        })

        it.each([
            ['sst_enable', 'yes'],
            ['sst_expires', 300],
            ['lbrtp_set', '50'],
            ['outbound_from_user', 'npn'],
            ['ignore_allowed_ips', false],
            ['concurrent_max', null],
            ['ncos', null],
            ['allowed_clis', null],
        ])('returns the default value of %s', async (attribute, value) => {
            const [definition] = await byAttribute(attribute)
            expect(definition.default_value).toEqual(value)
        })

        it('reports references as int', async () => {
            const [definition] = await byAttribute('ncos')
            expect(definition.data_type).toEqual('int')
        })

        it('never lists internal preferences', async () => {
            expect(await byAttribute('allowed_ips_grp')).toEqual([])
        })

        it.each(Object.values(PreferenceLevel))('lists only the preferences of the level %s', async level => {
            const response = await get(RbacRole.admin, `/api/preferences-meta?level=${level}&rows=1000`)
            expect(response.status).toEqual(200)
            expect(response.body.data.length).toBeGreaterThan(0)
            expect(response.body.data.every((definition: PreferenceMetaResponseDto) => definition.levels[level])).toBe(true)
        })

        it('filters by several levels', async () => {
            const response = await get(RbacRole.admin, '/api/preferences-meta?level=domain,peering_server&rows=1000')
            expect(response.status).toEqual(200)
            const definitions = response.body.data as PreferenceMetaResponseDto[]
            expect(definitions.every(definition => definition.levels.domain || definition.levels.peering_server)).toBe(true)
            expect(definitions.some(definition => definition.levels.domain && !definition.levels.peering_server)).toBe(true)
            expect(definitions.some(definition => definition.levels.peering_server && !definition.levels.domain)).toBe(true)
        })

        it('lists the preferences of the PBX field devices', async () => {
            const response = await get(RbacRole.admin, '/api/preferences-meta?level=pbx_field_device&attribute=admin_pass')
            expect(response.status).toEqual(200)
            expect(response.body.data.map((definition: PreferenceMetaResponseDto) => definition.attribute)).toEqual(['admin_pass'])
        })

        it('has all levels in the levels of the preferences and of the enum values', async () => {
            const response = await get(RbacRole.admin, '/api/preferences-meta?rows=1000&inline=enum_values')
            expect(response.status).toEqual(200)
            const levels = Object.values(PreferenceLevel).sort()
            const definitions = response.body.data as PreferenceMetaResponseDto[]
            expect(definitions.every(definition => Object.keys(definition.levels).sort().join() == levels.join())).toBe(true)
            const values = definitions.flatMap(definition => definition.enum_values ?? [])
            expect(values.length).toBeGreaterThan(0)
            expect(values.every(value => Object.keys(value.levels).sort().join() == levels.join())).toBe(true)
        })

        it('rejects an unknown level with 400', async () => {
            const response = await get(RbacRole.admin, '/api/preferences-meta?level=xyz')
            expect(response.status).toEqual(400)
            expect(response.body.errors).toEqual([expect.objectContaining({parameter: 'level', code: 'INVALID_ENUM_VALUE'})])
        })

        it('shows the exposure to customers and subscribers to admin roles only', async () => {
            const [definition] = await byAttribute('concurrent_max')
            expect(definition).toEqual(expect.objectContaining({expose_to_customer: expect.any(Boolean), expose_to_subscriber: expect.any(Boolean)}))
            const [reseller] = await byAttribute('concurrent_max', RbacRole.reseller)
            expect(reseller).toHaveProperty('expose_to_customer')
            const response = await get(RbacRole.subscriberadmin, '/api/preferences-meta?rows=1000')
            expect(response.status).toEqual(200)
            expect(response.body.data.length).toBeGreaterThan(0)
            for (const listed of response.body.data) {
                expect(listed).not.toHaveProperty('expose_to_customer')
                expect(listed).not.toHaveProperty('expose_to_subscriber')
            }
        })

        it('filters by the exposure to customers and subscribers', async () => {
            for (const exposure of ['expose_to_customer', 'expose_to_subscriber'] as const) {
                const exposed = await get(RbacRole.admin, `/api/preferences-meta?${exposure}=true&rows=1000`)
                expect(exposed.status).toEqual(200)
                expect(exposed.body.data.length).toBeGreaterThan(0)
                expect(exposed.body.data.every((definition: PreferenceMetaResponseDto) => definition[exposure] === true)).toBe(true)
                const hidden = await get(RbacRole.admin, `/api/preferences-meta?${exposure}=false&rows=1000`)
                expect(hidden.body.data.length).toBeGreaterThan(0)
                expect(hidden.body.data.every((definition: PreferenceMetaResponseDto) => definition[exposure] === false)).toBe(true)
            }
        })

        it('reports peer_auth preferences as read-only', async () => {
            const [definition] = await byAttribute('peer_auth_user')
            expect(definition.read_only).toBe(true)
            const readOnly = await get(RbacRole.admin, '/api/preferences-meta?read_only=true&rows=1000')
            expect(readOnly.body.data.map((listed: PreferenceMetaResponseDto) => listed.attribute)).toContain('peer_auth_user')
            expect(readOnly.body.data.every((listed: PreferenceMetaResponseDto) => listed.read_only)).toBe(true)
            const writable = await get(RbacRole.admin, '/api/preferences-meta?read_only=false&rows=1000')
            expect(writable.body.data.map((listed: PreferenceMetaResponseDto) => listed.attribute)).not.toContain('peer_auth_user')
            expect(writable.body.data.every((listed: PreferenceMetaResponseDto) => !listed.read_only)).toBe(true)
        })

        it('never lists dynamic preferences', async () => {
            const group = await db.provisioning.VoipPreferenceGroup.find({take: 1})
            await db.provisioning.VoipPreference.insert({
                voip_preference_groups_id: group[0].id,
                attribute: dynamicAttribute,
                label: dynamicAttribute,
                max_occur: 1,
                data_type: PreferenceDataType.String,
                dynamic: true,
                fielddev_pref: true,
            })
            expect(await byAttribute(dynamicAttribute)).toEqual([])
        })

        it('lists the enum values of the level only', async () => {
            const [definition] = await byAttribute('nat_sipping')
            const levelValues = async (level: PreferenceLevel): Promise<(string | null)[]> => {
                const response = await get(RbacRole.admin, `/api/preferences-meta?attribute=nat_sipping&level=${level}&inline=enum_values`)
                expect(response.status).toEqual(200)
                const values = (response.body.data as PreferenceMetaResponseDto[])[0].enum_values
                expect(values.every(value => value.levels[level])).toBe(true)
                return values.map(value => value.value)
            }
            const all = await get(RbacRole.admin, `/api/preferences-meta/${definition.id}/@enum_values`)
            expect(all.body.data.map((value: PreferenceMetaEnumValueResponseDto) => value.value)).toContain(null)
            expect(await levelValues(PreferenceLevel.Subscriber)).toContain(null)
            const domainValues = await levelValues(PreferenceLevel.Domain)
            expect(domainValues).toContain('yes')
            expect(domainValues).not.toContain(null)
        })

        it('counts the enum values of the level', async () => {
            const [definition] = await byAttribute('nat_sipping')
            const all = await get(RbacRole.admin, `/api/preferences-meta/${definition.id}/@enum_values`)
            const response = await get(RbacRole.admin, '/api/preferences-meta?attribute=nat_sipping&level=domain')
            const link = response.body.data[0].enum_values
            const domain = await get(RbacRole.admin, `/api/preferences-meta/${definition.id}/@enum_values?level=domain`)
            expect(domain.status).toEqual(200)
            expect(link).toMatchObject({type: 'link', total_count: domain.body.total_count})
            expect(domain.body.total_count).toBeLessThan(all.body.total_count)
        })

        it('narrows the enum values collection by level', async () => {
            const [definition] = await byAttribute('nat_sipping')
            const response = await get(RbacRole.admin, `/api/preferences-meta/${definition.id}/@enum_values?level=domain`)
            expect(response.status).toEqual(200)
            expect(response.body.data.every((value: PreferenceMetaEnumValueResponseDto) => value.levels.domain)).toBe(true)
            expect(response.body.data.map((value: PreferenceMetaEnumValueResponseDto) => value.value)).not.toContain(null)
            const invalid = await get(RbacRole.admin, `/api/preferences-meta/${definition.id}/@enum_values?level=xyz`)
            expect(invalid.status).toEqual(400)
        })

        it('keeps all enum values of a preference read by id', async () => {
            const [definition] = await byAttribute('nat_sipping')
            const response = await get(RbacRole.admin, `/api/preferences-meta/${definition.id}?inline=enum_values`)
            expect(response.body.enum_values.map((value: PreferenceMetaEnumValueResponseDto) => value.value)).toContain(null)
        })

        it('lists no peering server only preferences for reseller', async () => {
            const response = await get(RbacRole.reseller, '/api/preferences-meta?level=peering_server&rows=1000')
            expect(response.status).toEqual(200)
            const definitions = response.body.data as PreferenceMetaResponseDto[]
            expect(definitions.map(definition => definition.attribute)).not.toContain('outbound_socket')
            expect(definitions.every(definition => definition.levels.peering_server
                && Object.entries(definition.levels).some(([level, set]) => set && level != PreferenceLevel.PeeringServer))).toBe(true)
        })

        it('returns the enum values as a collection and inlined', async () => {
            const [definition] = await byAttribute('nat_sipping')
            expect(definition.enum_values).toMatchObject({type: 'link', url: `/api/preferences-meta/${definition.id}/@enum_values`})
            const values = await get(RbacRole.admin, `/api/preferences-meta/${definition.id}/@enum_values`)
            expect(values.status).toEqual(200)
            expect(values.body.data.map((value: PreferenceMetaEnumValueResponseDto) => value.value)).toEqual(expect.arrayContaining([null, 'yes', 'no']))
            expect(values.body.data[0]).toEqual(expect.objectContaining({levels: expect.objectContaining({subscriber: expect.any(Boolean)})}))
            const inlined = await get(RbacRole.admin, '/api/preferences-meta?attribute=nat_sipping&inline=enum_values')
            expect(inlined.body.data[0].enum_values).toHaveLength(values.body.total_count)
        })

        it('lists no peering server preferences for reseller', async () => {
            expect(await byAttribute('outbound_socket')).toHaveLength(1)
            expect(await byAttribute('outbound_socket', RbacRole.reseller)).toEqual([])
            const [definition] = await byAttribute('outbound_socket')
            expect((await get(RbacRole.reseller, `/api/preferences-meta/${definition.id}`)).status).toEqual(404)
        })
    })

    describe('PreferenceMeta DELETE', () => {
        it('delete the fixtures', async () => {
            await db.provisioning.VoipPreference.delete({attribute: dynamicAttribute})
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

        it('delete mock admins', async () => {
            await db.billing.Admin.delete({login: In(Object.values(logins))})
        })
    })
})

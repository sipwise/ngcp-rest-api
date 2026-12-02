import {INestApplication} from '@nestjs/common'
import {Test} from '@nestjs/testing'
import request from 'supertest'
import {In, MoreThanOrEqual} from 'typeorm'

import {PeeringServerPreferenceResponseDto} from './dto/preference-response.dto'
import {PeeringServerPreferenceModule} from './preference.module'

import {AppModule} from '~/app.module'
import {setupApp} from '~/app.setup'
import {AuthService} from '~/auth/auth.service'
import {RbacRole} from '~/config/constants.config'
import {db} from '~/entities'
import {ContractStatus} from '~/entities/internal/contract.internal.entity'
import {ResellerStatus} from '~/entities/internal/reseller.internal.entity'

// seed rows: system contact (no reseller), products of class 'pstnpeering' and 'reseller'
const SYSTEM_CONTACT_ID = 2
const PEERING_PRODUCT_ID = 2
const RESELLER_PRODUCT_ID = 3

describe('PeeringServerPreference', () => {
    let app: INestApplication
    let authService: AuthService
    const worker = process.env.JEST_WORKER_ID
    const suffix = `${worker}${Date.now()}`
    const startedAt = Date.now() / 1000
    const prefix = `e2e_peerpref_${suffix}`
    const ipBase = `10.${100 + +(process.env.JEST_WORKER_ID ?? 0)}.${Date.now() % 250}`
    const logins = {
        [RbacRole.admin]: `mockAdminUser${worker}`,
        [RbacRole.reseller]: `mockResellerUser${worker}`,
    }
    const contractIds: number[] = []
    const groupIds: number[] = []
    const serverIds: number[] = []
    let firstGroupId: number
    let secondGroupId: number
    let serverId: number
    let secondServerId: number
    let otherGroupServerId: number
    let otherResellerId: number
    let ruleSetId: number
    let otherRuleSetId: number

    const createContract = async (productId: number, contactId: number): Promise<number> => {
        const now = new Date()
        const contract = await db.billing.Contract.create({
            contact_id: contactId, product_id: productId, status: ContractStatus.Active, create_timestamp: now, modify_timestamp: now,
        }).save()
        contractIds.push(contract.id)
        return contract.id
    }

    const createGroup = async (name: string): Promise<number> => {
        const group = await db.provisioning.VoipPeeringGroup.insert({
            name,
            priority: 1,
            peering_contract_id: await createContract(PEERING_PRODUCT_ID, SYSTEM_CONTACT_ID),
            has_inbound_rules: false,
        })
        const id: number = group.identifiers[0].id
        groupIds.push(id)
        return id
    }

    const createServer = async (groupId: number, n: number): Promise<number> => {
        const response = await request(app.getHttpServer())
            .post('/api/peerings/groups/servers')
            .auth(logins[RbacRole.admin], 'any')
            .set('Accept', 'application/json')
            .set('Content-Type', 'application/json')
            .set('Prefer', 'return=representation')
            .send({
                group_id: groupId,
                name: `${prefix}_${n}`,
                ip: `${ipBase}.${n}`,
                host: `${prefix}_${n}.example.org`,
                port: 5060 + n,
                transport: 1,
                weight: 10 + n,
                via_lb: false,
                enabled: true,
                probe: false,
            })
        expect(response.status).toEqual(201)
        const id = +response.body.data[0].id
        serverIds.push(id)
        return id
    }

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

    // the fixture values replace those set on creation (defaults)
    const setPreference = async (id: number, attribute: string, value: string): Promise<void> => {
        const preference = await db.provisioning.VoipPreference.findOneByOrFail({attribute})
        await db.provisioning.VoipPeerPreference.delete({peer_host_id: id, attribute_id: preference.id})
        await db.provisioning.VoipPeerPreference.insert({peer_host_id: id, attribute_id: preference.id, value})
    }

    const get = (url: string, role: string = RbacRole.admin): request.Test => request(app.getHttpServer())
        .get(url)
        .auth(logins[role], 'any')
        .set('Accept', 'application/json')

    const send = (method: 'put' | 'patch', url: string, body: unknown, role: string = RbacRole.admin): request.Test => request(app.getHttpServer())[method](url)
        .auth(logins[role], 'any')
        .set('Accept', 'application/json')
        .set('Content-Type', method == 'patch' ? 'application/json-patch+json' : 'application/json')
        .set('Prefer', 'return=representation')
        .send(body as object)

    const url = (id: number = serverId): string => `/api/peerings/groups/servers/${id}/preferences`

    const storedRows = async (id: number, attribute?: string): Promise<{id: number, attribute: string, value: string}[]> =>
        (await db.provisioning.VoipPeerPreference.find({
            where: {peer_host_id: id, ...attribute && {voipPreference: {attribute}}},
            relations: {voipPreference: true},
            order: {id: 'ASC'},
        })).map(row => ({id: row.id, attribute: row.voipPreference.attribute, value: row.value}))

    const ownerIds = (response: request.Response): number[] =>
        (response.body.data as PeeringServerPreferenceResponseDto[]).map(preferences => preferences.server_id)

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [PeeringServerPreferenceModule, AppModule],
        }).compile()
        authService = moduleRef.get<AuthService>(AuthService)
        app = moduleRef.createNestApplication()
        app.setGlobalPrefix('api')
        setupApp(app)
        await app.init()
        jest.spyOn(authService, 'compareBcryptPassword').mockImplementation(() => Promise.resolve(true))
        await insertAdmin(logins[RbacRole.admin], RbacRole.admin, 1)
    })

    afterAll(async () => {
        await app.close()
    })

    describe('', () => { // main tests block
        it('create the fixtures', async () => {
            otherResellerId = (await db.billing.Reseller.create({
                contract_id: await createContract(RESELLER_PRODUCT_ID, SYSTEM_CONTACT_ID),
                name: `peerpref_reseller_${suffix}`,
                status: ResellerStatus.Active,
            }).save()).id
            await insertAdmin(logins[RbacRole.reseller], RbacRole.reseller, otherResellerId)
            firstGroupId = await createGroup(`${prefix}_1`)
            secondGroupId = await createGroup(`${prefix}_2`)
            serverId = await createServer(firstGroupId, 1)
            secondServerId = await createServer(firstGroupId, 2)
            otherGroupServerId = await createServer(secondGroupId, 3)
            ruleSetId = (await db.provisioning.VoipRewriteRuleSet.insert({reseller_id: 1, name: `peerpref${suffix}`.slice(0, 32)})).identifiers[0].id
            otherRuleSetId = (await db.provisioning.VoipRewriteRuleSet.insert({reseller_id: otherResellerId, name: `peerprefo${suffix}`.slice(0, 32)})).identifiers[0].id
            await setPreference(serverId, 'concurrent_max', '7')
            await setPreference(serverId, 'peer_auth_user', 'trunk')
            await setPreference(secondServerId, 'concurrent_max', '2')
            await setPreference(otherGroupServerId, 'concurrent_max', '3')
        })

        describe('GET', () => {
            it('reads the preferences with typed values', async () => {
                const response = await get(url())
                expect(response.status).toEqual(200)
                expect(response.body).toMatchObject({server_id: serverId, concurrent_max: 7, peer_auth_user: 'trunk'})
                expect(response.body).not.toHaveProperty('id')
            })

            it('lists the collection and filters by server, group and preference', async () => {
                const ids = `server_id=${serverId},${secondServerId},${otherGroupServerId}`
                const all = await get(`/api/peerings/groups/servers/preferences?${ids}`)
                expect(ownerIds(all)).toEqual([serverId, secondServerId, otherGroupServerId])
                const group = await get(`/api/peerings/groups/servers/preferences?${ids}&group_id=${secondGroupId}`)
                expect(ownerIds(group)).toEqual([otherGroupServerId])
                const set = await get(`/api/peerings/groups/servers/preferences?${ids}&attribute=peer_auth_user`)
                expect(ownerIds(set)).toEqual([serverId])
                const value = await get(`/api/peerings/groups/servers/preferences?${ids}&attribute=concurrent_max&value=2,3`)
                expect(ownerIds(value)).toEqual([secondServerId, otherGroupServerId])
            })

            it('answers /peerings/groups/servers/preferences before /peerings/groups/servers/:id', async () => {
                expect((await get('/api/peerings/groups/servers/preferences')).status).toEqual(200)
                expect((await get(`/api/peerings/groups/servers/${serverId}`)).status).toEqual(200)
            })

            it('rejects the reseller role', async () => {
                expect((await get(url(), RbacRole.reseller)).status).toEqual(403)
                expect((await get('/api/peerings/groups/servers/preferences', RbacRole.reseller)).status).toEqual(403)
            })

            it('404s an unknown server', async () => {
                expect((await get(url(999999999))).status).toEqual(404)
            })
        })

        describe('PUT and PATCH', () => {
            it('accepts a string of 255 characters and rejects 256', async () => {
                const accepted = await send('patch', url(), [{op: 'replace', path: '/gpp0', value: 'a'.repeat(255)}])
                expect(accepted.status).toEqual(200)
                expect((await storedRows(serverId, 'gpp0')).map(row => row.value)).toEqual(['a'.repeat(255)])
                const rejected = await send('patch', url(), [{op: 'replace', path: '/gpp0', value: 'a'.repeat(256)}])
                expect(rejected.status).toEqual(422)
                expect(rejected.body.errors).toEqual([expect.objectContaining({pointer: '/gpp0', code: 'PREFERENCE_VALUE_INVALID'})])
            })

            it('writes the rule set of any reseller as its dpids', async () => {
                const otherRuleSet = await db.provisioning.VoipRewriteRuleSet.findOneByOrFail({id: otherRuleSetId})
                for (const id of [ruleSetId, otherRuleSetId]) {
                    const response = await send('patch', url(), [{op: 'replace', path: '/rewrite_rule_set', value: id}])
                    expect(response.status).toEqual(200)
                    expect(response.body.rewrite_rule_set).toEqual(id)
                }
                const dpids = (await storedRows(serverId)).filter(row => /^rewrite_.*_dpid$/.test(row.attribute))
                expect(dpids).toHaveLength(6)
                expect(dpids.find(row => row.attribute == 'rewrite_callee_lnp_dpid').value).toEqual(`${otherRuleSet.callee_lnp_dpid}`)
            })

            it('keeps the rows when the preferences are sent back as read', async () => {
                const rows = await storedRows(serverId)
                const read = await get(url())
                const response = await send('put', url(), read.body)
                expect(response.status).toEqual(200)
                expect(await storedRows(serverId)).toEqual(rows)
            })

            it('rejects a change of peer_auth_user', async () => {
                const rows = await storedRows(serverId)
                const patch = await send('patch', url(), [{op: 'replace', path: '/peer_auth_user', value: 'other'}])
                expect(patch.status).toEqual(422)
                expect(patch.body.errors).toEqual([expect.objectContaining({pointer: '/peer_auth_user', code: 'PREFERENCE_READ_ONLY'})])
                const read = await get(url())
                const put = await send('put', url(), {...read.body, peer_auth_user: 'other'})
                expect(put.status).toEqual(422)
                expect(await storedRows(serverId)).toEqual(rows)
            })

            it('patches and replaces the preferences of several owners', async () => {
                const patch = await send('patch', '/api/peerings/groups/servers/preferences', {
                    [serverId]: [{op: 'replace', path: '/concurrent_max', value: 11}],
                    [secondServerId]: [{op: 'replace', path: '/concurrent_max', value: 12}],
                })
                expect(patch.status).toEqual(200)
                expect((await storedRows(secondServerId, 'concurrent_max')).map(row => row.value)).toEqual(['12'])
                const invalid = await send('put', '/api/peerings/groups/servers/preferences', {
                    [secondServerId]: {concurrent_max: 'x'},
                })
                expect(invalid.status).toEqual(422)
                expect(invalid.body.errors).toEqual([expect.objectContaining({pointer: `/${secondServerId}/concurrent_max`})])
                expect((await storedRows(serverId, 'concurrent_max')).map(row => row.value)).toEqual(['11'])
            })
        })

        describe('journal', () => {
            it('journals the writes of the preferences', async () => {
                const journals = await db.billing.Journal.findBy({resource_name: 'peerings/groups/servers/preferences', resource_id: serverId})
                expect(journals.length).toBeGreaterThan(0)
                const response = await get(`${url()}/journal`)
                expect(response.status).toEqual(200)
                expect(response.body.total_count).toEqual(journals.length)
            })
        })
    })

    describe('PeeringServerPreference DELETE', () => {
        it('delete the fixtures', async () => {
            for (const id of serverIds) {
                const response = await request(app.getHttpServer())
                    .delete(`/api/peerings/groups/servers/${id}`)
                    .auth(logins[RbacRole.admin], 'any')
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(204)
            }
            if (serverIds.length) {
                await db.provisioning.VoipPeerPreference.delete({peer_host_id: In(serverIds)})
                await db.billing.Journal.delete({resource_name: In(['peerings/groups/servers', 'peerings/groups/servers/preferences']), resource_id: In(serverIds), timestamp: MoreThanOrEqual(startedAt)})
            }
            if (groupIds.length)
                await db.provisioning.VoipPeeringGroup.delete(groupIds)
            if (ruleSetId)
                await db.provisioning.VoipRewriteRuleSet.delete([ruleSetId, otherRuleSetId])
            if (otherResellerId)
                await db.billing.Reseller.delete(otherResellerId)
            if (contractIds.length)
                await db.billing.Contract.delete(contractIds)
        })

        it('delete mock admins', async () => {
            await db.billing.Admin.delete({login: In(Object.values(logins))})
        })
    })
})

import {INestApplication} from '@nestjs/common'
import {Test} from '@nestjs/testing'
import request from 'supertest'
import {In, MoreThanOrEqual} from 'typeorm'

import {DomainPreferenceResponseDto} from './dto/preference-response.dto'
import {DomainPreferenceModule} from './preference.module'

import {AppModule} from '~/app.module'
import {setupApp} from '~/app.setup'
import {AuthService} from '~/auth/auth.service'
import {RbacRole} from '~/config/constants.config'
import {db} from '~/entities'
import {ContractStatus} from '~/entities/internal/contract.internal.entity'
import {NCOSLevelMode} from '~/entities/internal/ncos-level.internal.entity'
import {PreferenceDataType} from '~/entities/internal/preference-definition.internal.entity'
import {ResellerStatus} from '~/entities/internal/reseller.internal.entity'

describe('DomainPreference', () => {
    let app: INestApplication
    let authService: AuthService
    const headers: Record<string, [string, string]> = {}
    const worker = process.env.JEST_WORKER_ID
    const suffix = `${worker}${Date.now()}`
    const startedAt = Date.now() / 1000
    const logins = {
        [RbacRole.admin]: `mockAdminUser${worker}`,
        [RbacRole.reseller]: `mockResellerUser${worker}`,
    }
    const ipGroupId = Number(`8${worker}${String(Date.now()).slice(-7)}`)
    // a preference named like the owner key, left out of the preferences
    const reservedAttribute = 'domain_id'
    const domainIds: number[] = []
    let domainId: number
    let otherDomainId: number
    let otherResellerContractId: number
    let otherResellerId: number
    let ncosLevelId: number
    let otherNcosLevelId: number
    let ruleSetId: number
    let otherRuleSetId: number
    let reservedAttributeId: number
    let readOnlyAttributeId: number
    let provisioningId: number
    let otherProvisioningId: number
    // a read-only preference of the domain level
    const readOnlyAttribute = `e2e_ro_${suffix}`.slice(0, 31)
    const blobData = Buffer.from('<info>e2e</info>')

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

    const login = async (role: RbacRole): Promise<void> => {
        const auth = await request(app.getHttpServer())
            .post('/api/auth/jwt')
            .set('Accept', 'application/json')
            .set('Content-Type', 'application/json')
            .send({username: logins[role], password: 'mockAdminPass'})
        expect(auth.status).toEqual(201)
        headers[role] = ['Authorization', 'Bearer ' + auth.body['access_token']]
    }

    const get = (url: string, role: string = RbacRole.admin, accept = 'application/json'): request.Test => request(app.getHttpServer())
        .get(url)
        .set(...headers[role])
        .set('Accept', accept)

    const createDomain = async (name: string, resellerId: number): Promise<number> => {
        const response = await request(app.getHttpServer())
            .post('/api/domains')
            .set(...headers[RbacRole.admin])
            .set('Accept', 'application/json')
            .set('Content-Type', 'application/json')
            .send({domain: name, reseller_id: resellerId})
        expect(response.status).toEqual(201)
        const id = +response.body.data[0].id
        domainIds.push(id)
        return id
    }

    const insertValues = async (domain: string, values: [string, string][]): Promise<number> => {
        const id = (await db.provisioning.VoipDomain.findOneByOrFail({domain})).id
        // the fixture values replace those set on creation (defaults)
        const attributes = await db.provisioning.VoipPreference.findBy({attribute: In(values.map(([attribute]) => attribute))})
        await db.provisioning.VoipDomPreference.delete({domain_id: id, attribute_id: In(attributes.map(attribute => attribute.id))})
        for (const [attribute, value] of values) {
            const preference = attributes.find(row => row.attribute == attribute)
            await db.provisioning.VoipDomPreference.insert({domain_id: id, attribute_id: preference.id, value})
        }
        return id
    }

    const send = (method: 'put' | 'patch', url: string, body: unknown, role: string = RbacRole.admin): request.Test => request(app.getHttpServer())[method](url)
        .set(...headers[role])
        .set('Accept', 'application/json')
        .set('Content-Type', method == 'patch' ? 'application/json-patch+json' : 'application/json')
        .set('Prefer', 'return=representation')
        .send(body as object)

    // the stored rows of a domain in id order
    const storedRows = async (domainStorageId: number, attribute?: string): Promise<{id: number, attribute: string, value: string}[]> =>
        (await db.provisioning.VoipDomPreference.find({
            where: {domain_id: domainStorageId, ...attribute && {voipPreference: {attribute}}},
            relations: {voipPreference: true},
            order: {id: 'ASC'},
        })).map(row => ({id: row.id, attribute: row.voipPreference.attribute, value: row.value}))

    const ipEntries = async (groupId: number): Promise<string[]> =>
        (await db.provisioning.VoipAllowedIpGroup.find({where: {group_id: groupId}, order: {id: 'ASC'}})).map(entry => entry.ipnet)

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [DomainPreferenceModule, AppModule],
        }).compile()
        authService = moduleRef.get<AuthService>(AuthService)
        app = moduleRef.createNestApplication()
        app.setGlobalPrefix('api')
        setupApp(app)
        await app.init()
        jest.spyOn(authService, 'compareBcryptPassword').mockImplementation(() => Promise.resolve(true))
        await insertAdmin(logins[RbacRole.admin], RbacRole.admin, 1)
        await login(RbacRole.admin)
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
                contract_id: otherResellerContractId,
                name: `domain_pref_reseller_${suffix}`,
                status: ResellerStatus.Active,
            }).save()).id
            await insertAdmin(logins[RbacRole.reseller], RbacRole.reseller, otherResellerId)
            await login(RbacRole.reseller)

            const domain = `pref.${suffix}.e2e.example.org`
            const otherDomain = `otherpref.${suffix}.e2e.example.org`
            domainId = await createDomain(domain, 1)
            otherDomainId = await createDomain(otherDomain, otherResellerId)

            ncosLevelId = (await db.billing.NCOSLevel.insert({
                reseller_id: 1, level: `pref${suffix}`.slice(0, 31), mode: NCOSLevelMode.Whitelist,
            })).identifiers[0].id
            otherNcosLevelId = (await db.billing.NCOSLevel.insert({
                reseller_id: otherResellerId, level: `prefo${suffix}`.slice(0, 31), mode: NCOSLevelMode.Whitelist,
            })).identifiers[0].id
            ruleSetId = (await db.provisioning.VoipRewriteRuleSet.insert({reseller_id: 1, name: `pref${suffix}`.slice(0, 32)})).identifiers[0].id
            otherRuleSetId = (await db.provisioning.VoipRewriteRuleSet.insert({reseller_id: 1, name: `prefo${suffix}`.slice(0, 32)})).identifiers[0].id
            const ruleSet = await db.provisioning.VoipRewriteRuleSet.findOneByOrFail({id: ruleSetId})
            const group = (await db.provisioning.VoipPreference.findOneByOrFail({attribute: 'nat_sipping'})).voip_preference_groups_id
            reservedAttributeId = (await db.provisioning.VoipPreference.insert({
                voip_preference_groups_id: group,
                attribute: reservedAttribute,
                label: 'e2e reserved name',
                max_occur: 1,
                dom_pref: true,
                data_type: PreferenceDataType.String,
            })).identifiers[0].id
            readOnlyAttributeId = (await db.provisioning.VoipPreference.insert({
                voip_preference_groups_id: group,
                attribute: readOnlyAttribute,
                label: 'e2e read-only',
                max_occur: 1,
                dom_pref: true,
                read_only: true,
                data_type: PreferenceDataType.String,
            })).identifiers[0].id

            provisioningId = await insertValues(domain, [
                ['ignore_allowed_ips', '1'],
                ['concurrent_max', '7'],
                ['ua_header_replace', 'e2e agent'],
                ['nat_sipping', 'yes'],
                ['ncos_id', `${ncosLevelId}`],
                ['rewrite_caller_in_dpid', `${ruleSet.caller_in_dpid}`],
                ['rewrite_callee_in_dpid', `${ruleSet.callee_in_dpid}`],
                ['rewrite_caller_out_dpid', `${ruleSet.caller_out_dpid}`],
                ['rewrite_callee_out_dpid', `${ruleSet.callee_out_dpid}`],
                ['rewrite_caller_lnp_dpid', `${ruleSet.caller_lnp_dpid}`],
                ['rewrite_callee_lnp_dpid', `${ruleSet.callee_lnp_dpid}`],
                ['rerouting_codes', '603'],
                ['rerouting_codes', '486'],
                ['rerouting_codes', '487'],
                ['allowed_ips_grp', `${ipGroupId}`],
                [reservedAttribute, '999'],
                [readOnlyAttribute, 'fixed'],
            ])
            await db.provisioning.VoipAllowedIpGroup.insert({group_id: ipGroupId, ipnet: '10.0.0.0/8'})
            await db.provisioning.VoipAllowedIpGroup.insert({group_id: ipGroupId, ipnet: '192.168.1.1'})
            otherProvisioningId = await insertValues(otherDomain, [['concurrent_max', '2']])
        })

        describe('GET', () => {
            it('reads the preferences with typed values and lists as links', async () => {
                const response = await get(`/api/domains/${domainId}/preferences`)
                expect(response.status).toEqual(200)
                expect(response.body).toMatchObject({
                    domain_id: domainId,
                    ignore_allowed_ips: true,
                    concurrent_max: 7,
                    ua_header_replace: 'e2e agent',
                    nat_sipping: 'yes',
                    ncos: ncosLevelId,
                    rewrite_rule_set: ruleSetId,
                    rerouting_codes: {type: 'link', url: `/api/domains/${domainId}/preferences/@rerouting_codes`, total_count: 3},
                    allowed_ips: {type: 'link', url: `/api/domains/${domainId}/preferences/@allowed_ips`, total_count: 2},
                    ua_filter_list: {type: 'link', total_count: 0},
                })
                expect(response.body).not.toHaveProperty('id')
                expect(response.body).not.toHaveProperty('ncos_id')
                expect(response.body).not.toHaveProperty('rewrite_caller_in_dpid')
                expect(response.body).not.toHaveProperty('allowed_ips_grp')
            })

            it('leaves out a preference named like the owner key', async () => {
                const response = await get(`/api/domains/${domainId}/preferences`)
                expect(response.body.domain_id).toEqual(domainId)
                const catalogue = await get(`/api/preferences-meta?attribute=${reservedAttribute}`)
                expect(catalogue.body.data).toHaveLength(1)
            })

            it('inlines lists', async () => {
                const named = await get(`/api/domains/${domainId}/preferences?inline=rerouting_codes`)
                expect(named.status).toEqual(200)
                expect(named.body.rerouting_codes).toEqual(['603', '486', '487'])
                expect(named.body.allowed_ips).toMatchObject({type: 'link'})
                const all = await get(`/api/domains/${domainId}/preferences?inline=all`)
                expect(all.body.allowed_ips).toEqual(['10.0.0.0/8', '192.168.1.1'])
                expect(all.body.ua_filter_list).toEqual([])
            })

            it('rejects inlining an unknown field with 422', async () => {
                const response = await get(`/api/domains/${domainId}/preferences?inline=zzz`)
                expect(response.status).toEqual(422)
                expect(response.body.errorCode).toEqual('INLINE_NOT_POSSIBLE')
            })

            it('pages, filters and sorts a list', async () => {
                const response = await get(`/api/domains/${domainId}/preferences/@rerouting_codes?value=4*&order_by=value&order_by_direction=desc`)
                expect(response.status).toEqual(200)
                expect(response.body.total_count).toEqual(2)
                expect(response.body.data).toEqual([{value: '487'}, {value: '486'}])
                const ips = await get(`/api/domains/${domainId}/preferences/@allowed_ips?value=10.*`)
                expect(ips.body.data).toEqual([{value: '10.0.0.0/8'}])
            })

            it('404s a single value as a collection', async () => {
                expect((await get(`/api/domains/${domainId}/preferences/@concurrent_max`)).status).toEqual(404)
                expect((await get(`/api/domains/${domainId}/preferences/@zzz`)).status).toEqual(404)
            })

            it('links the collection rows to the preferences of their owners', async () => {
                const response = await get(`/api/domains/preferences?domain_id=${domainId},${otherDomainId}`)
                expect(response.status).toEqual(200)
                expect(response.body.total_count).toEqual(2)
                const row = (response.body.data as DomainPreferenceResponseDto[]).find(preferences => preferences.domain_id == domainId)
                expect(row['rerouting_codes']).toMatchObject({url: `/api/domains/${domainId}/preferences/@rerouting_codes`})
                const hal = await get(`/api/domains/preferences?domain_id=${domainId}`, RbacRole.admin, 'application/hal+json')
                expect(hal.body._links['ngcp:domains/preferences']).toEqual([{href: `/api/domains/${domainId}/preferences`}])
                expect(hal.body._embedded['ngcp:domains/preferences'][0]._links.self).toEqual({href: `/api/domains/${domainId}/preferences`})
            })

            it('filters by preference and value', async () => {
                const ids = `domain_id=${domainId},${otherDomainId}`
                const ncos = await get(`/api/domains/preferences?${ids}&attribute=ncos`)
                expect(ncos.body.data.map((preferences: DomainPreferenceResponseDto) => preferences.domain_id)).toEqual([domainId])
                const ips = await get(`/api/domains/preferences?${ids}&attribute=allowed_ips&value=10.0.0.*`)
                expect(ips.body.data.map((preferences: DomainPreferenceResponseDto) => preferences.domain_id)).toEqual([domainId])
                const none = await get(`/api/domains/preferences?${ids}&attribute=allowed_ips&value=172.*`)
                expect(none.body.total_count).toEqual(0)
                const ruleSet = await get(`/api/domains/preferences?${ids}&attribute=rewrite_rule_set&value=${ruleSetId}`)
                expect(ruleSet.body.total_count).toEqual(1)
                const max = await get(`/api/domains/preferences?${ids}&attribute=concurrent_max&value=2`)
                expect(max.body.data.map((preferences: DomainPreferenceResponseDto) => preferences.domain_id)).toEqual([otherDomainId])
            })

            it('rejects value without attribute with 400', async () => {
                const response = await get('/api/domains/preferences?value=1')
                expect(response.status).toEqual(400)
                expect(response.body.errors).toEqual([expect.objectContaining({parameter: 'value', code: 'PREFERENCE_VALUE_WITHOUT_ATTRIBUTE'})])
            })

            it('rejects an unknown preference with 422', async () => {
                const response = await get('/api/domains/preferences?attribute=zzz')
                expect(response.status).toEqual(422)
                expect(response.body.errors).toEqual([expect.objectContaining({parameter: 'attribute', code: 'PREFERENCE_UNKNOWN'})])
            })

            it('scopes reseller to its own domains', async () => {
                expect((await get(`/api/domains/${domainId}/preferences`, RbacRole.reseller)).status).toEqual(404)
                expect((await get(`/api/domains/${otherDomainId}/preferences`, RbacRole.reseller)).status).toEqual(200)
                const response = await get(`/api/domains/preferences?domain_id=${domainId},${otherDomainId}`, RbacRole.reseller)
                expect(response.body.data.map((preferences: DomainPreferenceResponseDto) => preferences.domain_id)).toEqual([otherDomainId])
            })

            it('keeps /domains/:id for the domain', async () => {
                expect((await get('/api/domains/preferences')).status).toEqual(200)
                expect((await get(`/api/domains/${domainId}`)).status).toEqual(200)
            })

            it('reads the journal', async () => {
                const response = await get(`/api/domains/${domainId}/preferences/journal`)
                expect(response.status).toEqual(200)
                expect(response.body.total_count).toEqual(0)
            })
        })

        describe('PUT', () => {
            const url = (): string => `/api/domains/${domainId}/preferences`

            it('keeps every row when the preferences are sent back as read', async () => {
                const rows = await storedRows(provisioningId)
                const read = await get(url())
                const response = await send('put', url(), read.body)
                expect(response.status).toEqual(200)
                expect(response.body).toEqual(read.body)
                expect(await storedRows(provisioningId)).toEqual(rows)
                expect(await ipEntries(ipGroupId)).toEqual(['10.0.0.0/8', '192.168.1.1'])
            })

            it('updates a changed value in place and deletes a dropped one', async () => {
                const [concurrentMax] = await storedRows(provisioningId, 'concurrent_max')
                const read = await get(url())
                const response = await send('put', url(), {...read.body, concurrent_max: 8, ua_header_replace: undefined})
                expect(response.status).toEqual(200)
                expect(response.body.concurrent_max).toEqual(8)
                expect(response.body).not.toHaveProperty('ua_header_replace')
                expect(await storedRows(provisioningId, 'concurrent_max')).toEqual([{...concurrentMax, value: '8'}])
                expect(await storedRows(provisioningId, 'ua_header_replace')).toEqual([])
            })

            it('rejects invalid values with a pointer each and writes nothing', async () => {
                const rows = await storedRows(provisioningId)
                const read = await get(url())
                const response = await send('put', url(), {
                    ...read.body,
                    zzz: 1,
                    inbound_upn: 'from_user',
                    allowed_ips: ['10.0.0.0/8', '300.1.1.1'],
                    rerouting_codes: ['486', '486'],
                    [readOnlyAttribute]: 'other',
                    ncos: otherNcosLevelId,
                })
                expect(response.status).toEqual(422)
                expect(response.body.errors.map((error: {pointer: string, code: string}) => [error.pointer, error.code])).toEqual(expect.arrayContaining([
                    ['/allowed_ips/1', 'PREFERENCE_VALUE_INVALID'],
                    ['/inbound_upn', 'PREFERENCE_VALUE_INVALID'],
                    ['/ncos', 'PREFERENCE_REFERENCE_NOT_FOUND'],
                    ['/rerouting_codes/1', 'PREFERENCE_VALUE_DUPLICATE'],
                    [`/${readOnlyAttribute}`, 'PREFERENCE_READ_ONLY'],
                    ['/zzz', 'PREFERENCE_UNKNOWN'],
                ]))
                expect(response.body.errors).toHaveLength(6)
                expect(await storedRows(provisioningId)).toEqual(rows)
            })

            it('404s a domain of another reseller', async () => {
                expect((await send('put', url(), {}, RbacRole.reseller)).status).toEqual(404)
            })

            it('writes a rewrite rule set as its dpids', async () => {
                const otherRuleSet = await db.provisioning.VoipRewriteRuleSet.findOneByOrFail({id: otherRuleSetId})
                const dpids = (await storedRows(provisioningId)).filter(row => /^rewrite_.*_dpid$/.test(row.attribute))
                expect(dpids).toHaveLength(6)
                const response = await send('patch', url(), [{op: 'replace', path: '/rewrite_rule_set', value: otherRuleSetId}])
                expect(response.status).toEqual(200)
                expect(response.body.rewrite_rule_set).toEqual(otherRuleSetId)
                const written = (await storedRows(provisioningId)).filter(row => /^rewrite_.*_dpid$/.test(row.attribute))
                expect(written.map(row => row.id)).toEqual(dpids.map(row => row.id))
                expect(written.find(row => row.attribute == 'rewrite_callee_lnp_dpid').value).toEqual(`${otherRuleSet.callee_lnp_dpid}`)
            })
        })

        describe('PATCH', () => {
            const url = (): string => `/api/domains/${domainId}/preferences`

            it('appends to a list keeping its rows', async () => {
                const rows = await storedRows(provisioningId, 'rerouting_codes')
                const response = await send('patch', url(), [{op: 'add', path: '/rerouting_codes/-', value: '480'}])
                expect(response.status).toEqual(200)
                const written = await storedRows(provisioningId, 'rerouting_codes')
                expect(written.slice(0, rows.length)).toEqual(rows)
                expect(written.slice(rows.length).map(row => row.value)).toEqual(['480'])
            })

            it('409s removing a value that is not there', async () => {
                const response = await send('patch', url(), [{op: 'remove', path: '/rerouting_codes', value: '999'}])
                expect(response.status).toEqual(409)
                expect(response.body.errors).toEqual([expect.objectContaining({pointer: '/0/value', code: 'PREFERENCE_VALUE_NOT_FOUND'})])
            })

            it('removes a value with remove and value', async () => {
                const response = await send('patch', url(), [{op: 'remove', path: '/rerouting_codes', value: '486'}])
                expect(response.status).toEqual(200)
                expect((await storedRows(provisioningId, 'rerouting_codes')).map(row => row.value)).toEqual(['603', '487', '480'])
            })

            it('400s add with mode', async () => {
                const response = await send('patch', url(), [{op: 'add', path: '/rerouting_codes', value: ['1'], mode: 'append'}])
                expect(response.status).toEqual(400)
                expect(response.body.errors).toEqual([expect.objectContaining({pointer: '/0/mode', code: 'JSON_PATCH_MODE_UNSUPPORTED'})])
            })

            it('replaces an unset value', async () => {
                const response = await send('patch', url(), [{op: 'replace', path: '/ua_header_replace', value: 'patched'}])
                expect(response.status).toEqual(200)
                expect(response.body.ua_header_replace).toEqual('patched')
            })

            it('removes a value back to its default', async () => {
                const response = await send('patch', url(), [{op: 'remove', path: '/nat_sipping'}])
                expect(response.status).toEqual(200)
                expect(response.body).not.toHaveProperty('nat_sipping')
                expect(await storedRows(provisioningId, 'nat_sipping')).toEqual([])
            })

            it('409s a failing test', async () => {
                const response = await send('patch', url(), [{op: 'test', path: '/concurrent_max', value: 1}])
                expect(response.status).toEqual(409)
            })

            it('rejects a change of a read-only preference', async () => {
                const response = await send('patch', url(), [{op: 'remove', path: `/${readOnlyAttribute}`}])
                expect(response.status).toEqual(422)
                expect(response.body.errors).toEqual([expect.objectContaining({pointer: `/${readOnlyAttribute}`, code: 'PREFERENCE_READ_ONLY'})])
            })
        })

        describe('IP groups', () => {
            const url = (): string => `/api/domains/${domainId}/preferences`
            let groupId: number

            it('deletes the group and its row with the last entry', async () => {
                const response = await send('patch', url(), [{op: 'replace', path: '/allowed_ips', value: []}])
                expect(response.status).toEqual(200)
                expect(await ipEntries(ipGroupId)).toEqual([])
                expect(await storedRows(provisioningId, 'allowed_ips_grp')).toEqual([])
            })

            it('creates a group with the first entry', async () => {
                const response = await send('patch', url(), [{op: 'add', path: '/allowed_ips/-', value: '10.1.0.0/16'}])
                expect(response.status).toEqual(200)
                const groups = await storedRows(provisioningId, 'allowed_ips_grp')
                expect(groups).toHaveLength(1)
                groupId = +groups[0].value
                expect(await ipEntries(groupId)).toEqual(['10.1.0.0/16'])
            })

            it('adds entries to the group', async () => {
                const response = await send('patch', url(), [{op: 'add', path: '/allowed_ips/-', value: '2001:db8::/32'}])
                expect(response.status).toEqual(200)
                expect((await storedRows(provisioningId, 'allowed_ips_grp')).map(row => +row.value)).toEqual([groupId])
                expect(await ipEntries(groupId)).toEqual(['10.1.0.0/16', '2001:db8::/32'])
                expect((await get(`${url()}?inline=allowed_ips`)).body.allowed_ips).toEqual(['10.1.0.0/16', '2001:db8::/32'])
            })
        })

        describe('blobs', () => {
            const url = (): string => `/api/domains/${domainId}/preferences`
            const blobRows = async (): Promise<number> => {
                const [row] = await storedRows(provisioningId, 'emergency_provider_info')
                return row ? await db.provisioning.VoipDomPreferenceBlob.countBy({preference_id: row.id}) : 0
            }

            it('stores a blob sent as base64', async () => {
                const read = await get(url())
                const response = await send('put', url(), {
                    ...read.body,
                    emergency_provider_info: {content_type: 'application/xml', data: blobData.toString('base64')},
                })
                expect(response.status).toEqual(200)
                expect(response.body.emergency_provider_info).toEqual({
                    type: 'blob',
                    url: `${url()}/@emergency_provider_info`,
                    content_type: 'application/xml',
                    size: blobData.length,
                })
                expect(await blobRows()).toEqual(1)
            })

            it('reads the blob as JSON and as it is', async () => {
                const json = await get(`${url()}/@emergency_provider_info`)
                expect(json.status).toEqual(200)
                expect(json.body).toEqual({content_type: 'application/xml', size: blobData.length, data: blobData.toString('base64')})
                const raw = await get(`${url()}/@emergency_provider_info`, RbacRole.admin, 'application/xml')
                expect(raw.status).toEqual(200)
                expect(raw.headers['content-type']).toMatch(/^application\/xml/)
                expect(raw.text).toEqual(blobData.toString())
                const octets = await get(`${url()}/@emergency_provider_info`, RbacRole.admin, 'application/octet-stream')
                expect(octets.headers['content-type']).toMatch(/^application\/xml/)
            })

            it('keeps the blob when its reference is sent back', async () => {
                const [row] = await storedRows(provisioningId, 'emergency_provider_info')
                const read = await get(url())
                expect((await send('put', url(), read.body)).status).toEqual(200)
                expect(await storedRows(provisioningId, 'emergency_provider_info')).toEqual([row])
                expect(await blobRows()).toEqual(1)
            })

            it('never inlines a blob', async () => {
                const named = await get(`${url()}?inline=emergency_provider_info`)
                expect(named.status).toEqual(422)
                expect(named.body.errorCode).toEqual('INLINE_NOT_POSSIBLE')
                const all = await get(`${url()}?inline=all`)
                expect(all.body.emergency_provider_info).toMatchObject({type: 'blob', size: blobData.length})
            })

            it('removes the blob', async () => {
                const response = await send('patch', url(), [{op: 'remove', path: '/emergency_provider_info'}])
                expect(response.status).toEqual(200)
                expect(response.body).not.toHaveProperty('emergency_provider_info')
                expect(await storedRows(provisioningId, 'emergency_provider_info')).toEqual([])
                expect((await get(`${url()}/@emergency_provider_info`)).status).toEqual(404)
            })
        })

        describe('bulk', () => {
            const url = '/api/domains/preferences'
            const concurrentMax = async (domainStorageId: number): Promise<string[]> =>
                (await storedRows(domainStorageId, 'concurrent_max')).map(row => row.value)

            it('patches the preferences of several owners', async () => {
                const response = await send('patch', url, {
                    [domainId]: [{op: 'replace', path: '/concurrent_max', value: 11}],
                    [otherDomainId]: [{op: 'replace', path: '/concurrent_max', value: 12}],
                })
                expect(response.status).toEqual(200)
                expect(await concurrentMax(provisioningId)).toEqual(['11'])
                expect(await concurrentMax(otherProvisioningId)).toEqual(['12'])
            })

            it('points the invalid preferences of a bulk patch and writes nothing', async () => {
                const response = await send('patch', url, {
                    [domainId]: [{op: 'replace', path: '/concurrent_max', value: 13}],
                    [otherDomainId]: [{op: 'replace', path: '/concurrent_max', value: 'x'}],
                })
                expect(response.status).toEqual(422)
                expect(response.body.errors).toEqual([expect.objectContaining({pointer: `/${otherDomainId}/concurrent_max`, code: 'PREFERENCE_VALUE_INVALID'})])
                expect(await concurrentMax(provisioningId)).toEqual(['11'])
            })

            it('replaces the preferences of several owners', async () => {
                const read = await get(`/api/domains/${domainId}/preferences`)
                const invalid = await send('put', url, {[domainId]: read.body, [otherDomainId]: {concurrent_max: 'y'}})
                expect(invalid.status).toEqual(422)
                expect(invalid.body.errors).toEqual([expect.objectContaining({pointer: `/${otherDomainId}/concurrent_max`})])
                const response = await send('put', url, {[domainId]: read.body, [otherDomainId]: {concurrent_max: 4}})
                expect(response.status).toEqual(200)
                expect(await concurrentMax(otherProvisioningId)).toEqual(['4'])
                expect(await concurrentMax(provisioningId)).toEqual(['11'])
            })

            // one multi-row INSERT each: their ids come back by RETURNING, not as the first id + index (dual-node
            // platforms count up by 2)
            it('creates the IP groups and blobs of the preferences of several owners together', async () => {
                const cleared = [
                    {op: 'replace', path: '/allowed_ips', value: []},
                    {op: 'replace', path: '/man_allowed_ips', value: []},
                    {op: 'remove', path: '/emergency_provider_info'},
                ]
                expect((await send('patch', url, {[domainId]: cleared, [otherDomainId]: cleared})).status).toEqual(200)
                const filled = (n: number): object[] => [
                    {op: 'add', path: '/allowed_ips/-', value: `10.${n}.0.0/16`},
                    {op: 'add', path: '/man_allowed_ips/-', value: `10.${n}.1.0/24`},
                    {op: 'add', path: '/emergency_provider_info', value: {content_type: 'application/xml', data: blobData.toString('base64')}},
                ]
                const response = await send('patch', url, {[domainId]: filled(1), [otherDomainId]: filled(2)})
                expect(response.status).toEqual(200)
                const groupIds: number[] = []
                for (const [storageId, n] of [[provisioningId, 1], [otherProvisioningId, 2]]) {
                    const [group] = await storedRows(storageId, 'allowed_ips_grp')
                    const [manGroup] = await storedRows(storageId, 'man_allowed_ips_grp')
                    groupIds.push(+group.value, +manGroup.value)
                    expect(await ipEntries(+group.value)).toEqual([`10.${n}.0.0/16`])
                    expect(await ipEntries(+manGroup.value)).toEqual([`10.${n}.1.0/24`])
                    const [blob] = await storedRows(storageId, 'emergency_provider_info')
                    expect(await db.provisioning.VoipDomPreferenceBlob.countBy({preference_id: blob.id})).toEqual(1)
                }
                expect(await db.provisioning.VoipAigSequence.countBy({id: In(groupIds)})).toEqual(4)
            })
        })

        describe('journal', () => {
            it('journals the writes of the preferences', async () => {
                const journals = await db.billing.Journal.findBy({resource_name: 'domains/preferences', resource_id: domainId})
                expect(journals.length).toBeGreaterThan(0)
                const response = await get(`/api/domains/${domainId}/preferences/journal`)
                expect(response.status).toEqual(200)
                expect(response.body.total_count).toEqual(journals.length)
            })
        })

        describe('JSON Patch members', () => {
            it('rejects members not defined for an operation on every PATCH', async () => {
                const from = await send('patch', '/api/customercontacts/999999999', [{op: 'replace', path: '/firstname', value: 'x', from: '/a'}])
                expect(from.status).toEqual(400)
                expect(from.body.errors).toEqual([expect.objectContaining({pointer: '/0/from', code: 'JSON_PATCH_MEMBER_UNKNOWN'})])
                const mode = await send('patch', '/api/customercontacts/999999999', [{op: 'add', path: '/firstname', value: 'x', mode: 'append'}])
                expect(mode.status).toEqual(400)
                expect(mode.body.errors).toEqual([expect.objectContaining({pointer: '/0/mode', code: 'JSON_PATCH_MODE_UNSUPPORTED'})])
            })
        })
    })

    describe('DomainPreference DELETE', () => {
        it('delete the fixtures', async () => {
            // the domain delete removes the IP groups of the domains
            for (const id of domainIds) {
                const response = await request(app.getHttpServer())
                    .delete(`/api/domains/${id}`)
                    .set(...headers[RbacRole.admin])
                    .set('Accept', 'application/json')
                expect(response.status).toEqual(204)
            }
            await db.provisioning.VoipAllowedIpGroup.delete({group_id: ipGroupId})
            if (reservedAttributeId)
                await db.provisioning.VoipPreference.delete(reservedAttributeId)
            if (readOnlyAttributeId)
                await db.provisioning.VoipPreference.delete(readOnlyAttributeId)
            if (domainIds.length) {
                await db.billing.Journal.delete({resource_name: 'domains', resource_id: In(domainIds), timestamp: MoreThanOrEqual(startedAt)})
                await db.billing.Journal.delete({resource_name: 'domains/preferences', resource_id: In(domainIds), timestamp: MoreThanOrEqual(startedAt)})
            }
            if (ruleSetId)
                await db.provisioning.VoipRewriteRuleSet.delete([ruleSetId, otherRuleSetId])
            if (ncosLevelId)
                await db.billing.NCOSLevel.delete([ncosLevelId, otherNcosLevelId])
            if (otherResellerId)
                await db.billing.Reseller.delete(otherResellerId)
            if (otherResellerContractId)
                await db.billing.Contract.delete(otherResellerContractId)
        })

        it('delete mock admins', async () => {
            await db.billing.Admin.delete({login: In(Object.values(logins))})
        })
    })
})

import {INestApplication} from '@nestjs/common'
import {Test} from '@nestjs/testing'
import request from 'supertest'
import {In, MoreThanOrEqual} from 'typeorm'

import {ResellerPreferenceResponseDto} from './dto/preference-response.dto'
import {ResellerPreferenceModule} from './preference.module'

import {AppModule} from '~/app.module'
import {setupApp} from '~/app.setup'
import {AuthService} from '~/auth/auth.service'
import {RbacRole} from '~/config/constants.config'
import {db} from '~/entities'
import {ContractStatus} from '~/entities/internal/contract.internal.entity'
import {ResellerStatus} from '~/entities/internal/reseller.internal.entity'

// seed rows: system contact (no reseller) and the product of class 'reseller'
const SYSTEM_CONTACT_ID = 2
const RESELLER_PRODUCT_ID = 3

describe('ResellerPreference', () => {
    let app: INestApplication
    let authService: AuthService
    const worker = process.env.JEST_WORKER_ID
    const suffix = `${worker}${Date.now()}`
    const startedAt = Date.now() / 1000
    const logins = {
        [RbacRole.admin]: `mockAdminUser${worker}`,
        [RbacRole.reseller]: `mockResellerUser${worker}`,
        [RbacRole.ccare]: `mockCcareUser${worker}`,
    }
    const contractIds: number[] = []
    const resellerIds: number[] = []
    let resellerId: number
    let otherResellerId: number
    let terminatedResellerId: number
    let ruleSetId: number
    let otherRuleSetId: number

    const createReseller = async (status: ResellerStatus): Promise<number> => {
        const now = new Date()
        const contract = await db.billing.Contract.create({
            contact_id: SYSTEM_CONTACT_ID,
            product_id: RESELLER_PRODUCT_ID,
            status: ContractStatus.Active,
            create_timestamp: now,
            modify_timestamp: now,
        }).save()
        contractIds.push(contract.id)
        const reseller = await db.billing.Reseller.create({
            contract_id: contract.id,
            name: `respref_${resellerIds.length}_${suffix}`,
            status,
        }).save()
        resellerIds.push(reseller.id)
        return reseller.id
    }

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

    // the fixture values replace those set on creation (defaults)
    const setPreference = async (id: number, attribute: string, value: string): Promise<void> => {
        const preference = await db.provisioning.VoipPreference.findOneByOrFail({attribute})
        await db.provisioning.VoipResellerPreference.delete({reseller_id: id, attribute_id: preference.id})
        await db.provisioning.VoipResellerPreference.insert({reseller_id: id, attribute_id: preference.id, value})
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

    const url = (id: number = resellerId): string => `/api/resellers/${id}/preferences`

    const storedRows = async (id: number, attribute: string): Promise<{id: number, value: string}[]> =>
        (await db.provisioning.VoipResellerPreference.find({
            where: {reseller_id: id, voipPreference: {attribute}},
            relations: {voipPreference: true},
            order: {id: 'ASC'},
        })).map(row => ({id: row.id, value: row.value}))

    const ownerIds = (response: request.Response): number[] =>
        (response.body.data as ResellerPreferenceResponseDto[]).map(preferences => preferences.reseller_id)

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [ResellerPreferenceModule, AppModule],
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
            resellerId = await createReseller(ResellerStatus.Active)
            otherResellerId = await createReseller(ResellerStatus.Active)
            terminatedResellerId = await createReseller(ResellerStatus.Terminated)
            await insertAdmin(logins[RbacRole.reseller], RbacRole.reseller, otherResellerId)
            await insertAdmin(logins[RbacRole.ccare], RbacRole.ccare, otherResellerId)
            ruleSetId = (await db.provisioning.VoipRewriteRuleSet.insert({reseller_id: resellerId, name: `respref${suffix}`.slice(0, 32)})).identifiers[0].id
            otherRuleSetId = (await db.provisioning.VoipRewriteRuleSet.insert({reseller_id: otherResellerId, name: `resprefo${suffix}`.slice(0, 32)})).identifiers[0].id
            await setPreference(resellerId, 'concurrent_max', '7')
            await setPreference(resellerId, 'cdr_export_field_separator', ';')
            await setPreference(resellerId, 'cdr_export_sclidui_rwrs_id', `${ruleSetId}`)
            await setPreference(otherResellerId, 'concurrent_max', '2')
            await setPreference(terminatedResellerId, 'concurrent_max', '1')
        })

        describe('GET', () => {
            it('reads the preferences with typed values and the rule set as id', async () => {
                const response = await get(url())
                expect(response.status).toEqual(200)
                expect(response.body).toMatchObject({
                    reseller_id: resellerId,
                    concurrent_max: 7,
                    cdr_export_field_separator: ';',
                    cdr_export_sclidui_rwrs: ruleSetId,
                })
                expect(response.body).not.toHaveProperty('id')
                expect(response.body).not.toHaveProperty('cdr_export_sclidui_rwrs_id')
            })

            it('lists the collection and filters by reseller and preference', async () => {
                const ids = `reseller_id=${resellerId},${otherResellerId},${terminatedResellerId}`
                const response = await get(`/api/resellers/preferences?${ids}`)
                expect(ownerIds(response)).toEqual([resellerId, otherResellerId])
                const set = await get(`/api/resellers/preferences?${ids}&attribute=cdr_export_field_separator`)
                expect(ownerIds(set)).toEqual([resellerId])
                const value = await get(`/api/resellers/preferences?${ids}&attribute=concurrent_max&value=2`)
                expect(ownerIds(value)).toEqual([otherResellerId])
                const ruleSet = await get(`/api/resellers/preferences?${ids}&attribute=cdr_export_sclidui_rwrs&value=${ruleSetId}`)
                expect(ownerIds(ruleSet)).toEqual([resellerId])
            })

            it('404s a terminated reseller', async () => {
                expect((await get(url(terminatedResellerId))).status).toEqual(404)
            })

            it('scopes reseller to its own reseller and rejects ccare', async () => {
                expect((await get(url(), RbacRole.reseller)).status).toEqual(404)
                expect((await get(url(otherResellerId), RbacRole.reseller)).status).toEqual(200)
                const list = await get(`/api/resellers/preferences?reseller_id=${resellerId},${otherResellerId}`, RbacRole.reseller)
                expect(ownerIds(list)).toEqual([otherResellerId])
                expect((await get(url(otherResellerId), RbacRole.ccare)).status).toEqual(403)
            })

            it('answers /resellers/preferences before /resellers/:id', async () => {
                expect((await get('/api/resellers/preferences')).status).toEqual(200)
                expect((await get(`/api/resellers/${resellerId}`)).status).toEqual(200)
            })
        })

        describe('PUT and PATCH', () => {
            it('updates a value in place and drops an absent one', async () => {
                const [row] = await storedRows(resellerId, 'concurrent_max')
                const read = await get(url())
                const response = await send('put', url(), {...read.body, concurrent_max: 8, cdr_export_field_separator: undefined})
                expect(response.status).toEqual(200)
                expect(await storedRows(resellerId, 'concurrent_max')).toEqual([{...row, value: '8'}])
                expect(await storedRows(resellerId, 'cdr_export_field_separator')).toEqual([])
            })

            it('writes the rule set of the reseller and rejects that of another reseller', async () => {
                const other = await send('patch', url(), [{op: 'replace', path: '/cdr_export_sclidui_rwrs', value: otherRuleSetId}])
                expect(other.status).toEqual(422)
                expect(other.body.errors).toEqual([expect.objectContaining({pointer: '/cdr_export_sclidui_rwrs', code: 'PREFERENCE_REFERENCE_NOT_FOUND'})])
                const response = await send('patch', url(), [{op: 'remove', path: '/cdr_export_sclidui_rwrs'}])
                expect(response.status).toEqual(200)
                expect(await storedRows(resellerId, 'cdr_export_sclidui_rwrs_id')).toEqual([])
                const set = await send('patch', url(), [{op: 'add', path: '/cdr_export_sclidui_rwrs', value: ruleSetId}])
                expect(set.status).toEqual(200)
                expect(set.body.cdr_export_sclidui_rwrs).toEqual(ruleSetId)
                expect((await storedRows(resellerId, 'cdr_export_sclidui_rwrs_id')).map(stored => stored.value)).toEqual([`${ruleSetId}`])
            })

            it('patches and replaces the preferences of several owners', async () => {
                const patch = await send('patch', '/api/resellers/preferences', {
                    [resellerId]: [{op: 'replace', path: '/concurrent_max', value: 11}],
                    [otherResellerId]: [{op: 'replace', path: '/concurrent_max', value: 12}],
                })
                expect(patch.status).toEqual(200)
                expect((await storedRows(otherResellerId, 'concurrent_max')).map(row => row.value)).toEqual(['12'])
                const invalid = await send('put', '/api/resellers/preferences', {
                    [resellerId]: {concurrent_max: 3},
                    [otherResellerId]: {concurrent_max: 'x'},
                })
                expect(invalid.status).toEqual(422)
                expect(invalid.body.errors).toEqual([expect.objectContaining({pointer: `/${otherResellerId}/concurrent_max`})])
                expect((await storedRows(resellerId, 'concurrent_max')).map(row => row.value)).toEqual(['11'])
            })

            it('404s a reseller of another reseller on its own route', async () => {
                expect((await send('put', url(), {}, RbacRole.reseller)).status).toEqual(404)
            })
        })

        describe('journal', () => {
            it('journals the writes of the preferences', async () => {
                const journals = await db.billing.Journal.findBy({resource_name: 'resellers/preferences', resource_id: resellerId})
                expect(journals.length).toBeGreaterThan(0)
                const response = await get(`${url()}/journal`)
                expect(response.status).toEqual(200)
                expect(response.body.total_count).toEqual(journals.length)
            })
        })
    })

    describe('ResellerPreference DELETE', () => {
        it('delete the fixtures', async () => {
            if (resellerIds.length) {
                await db.provisioning.VoipResellerPreference.delete({reseller_id: In(resellerIds)})
                await db.billing.Journal.delete({resource_name: 'resellers/preferences', resource_id: In(resellerIds), timestamp: MoreThanOrEqual(startedAt)})
            }
            if (ruleSetId)
                await db.provisioning.VoipRewriteRuleSet.delete([ruleSetId, otherRuleSetId])
            if (resellerIds.length)
                await db.billing.Reseller.delete(resellerIds)
            if (contractIds.length)
                await db.billing.Contract.delete(contractIds)
        })

        it('delete mock admins', async () => {
            await db.billing.Admin.delete({login: In(Object.values(logins))})
        })
    })
})

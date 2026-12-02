import {NotFoundException} from '@nestjs/common'
import {Test, TestingModule} from '@nestjs/testing'
import {Request} from 'express'

import {DomainPreferenceModule} from './preference.module'
import {DomainPreferenceService} from './preference.service'
import {DomainPreferenceMariadbRepository} from './repositories/preference.mariadb.repository'

import {PreferenceMetaMariadbRepository} from '~/api/preferences-meta/repositories/preference-meta.mariadb.repository'
import {PreferenceMetaMockRepository} from '~/api/preferences-meta/repositories/preference-meta.mock.repository'
import {AppModule} from '~/app.module'
import {AuthResponseDto} from '~/auth/dto/auth-response.dto'
import {internal} from '~/entities'
import {Dictionary} from '~/helpers/dictionary.helper'
import {
    ApiErrorException,
    ErrorListException,
    InvalidJsonPatchException,
    JsonPatchConflictException,
} from '~/helpers/errors.helper'
import {InlineRequest, setInlineRequest} from '~/helpers/lazy-field.helper'
import {Operation} from '~/helpers/patch.helper'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {PreferenceMockRepository} from '~/preferences/repositories/preference.mock.repository'

const user: AuthResponseDto = {
    readOnly: false,
    showPasswords: true,
    active: true,
    id: 1,
    is_master: true,
    reseller_id: 1,
    reseller_id_required: false,
    role: 'system',
    username: 'administrator',
}

const resellerUser: AuthResponseDto = {...user, role: 'reseller', reseller_id: 2, reseller_id_required: true}

function request(inline?: Partial<InlineRequest>, role: AuthResponseDto = user): ServiceRequest {
    const req = {method: 'GET', query: {}} as Request
    if (inline)
        setInlineRequest(req, {all: false, auto: false, fields: new Set(), budget: {used: 0}, expand: new Map(), ...inline})
    return {returnContent: true, headers: [undefined], params: undefined, query: {}, user: role, req}
}

// a write of the preferences of one owner names the owner in the path, a bulk write keys the body by owner id
function writeRequest(method: string, bodies: Dictionary<unknown>, single: boolean, role: AuthResponseDto = user): ServiceRequest {
    const id = Object.keys(bodies)[0]
    const req = {method, query: {}, body: single ? bodies[id] : bodies} as Request
    return {returnContent: true, headers: [undefined], params: single ? {domainId: id} : {}, query: {}, user: role, req}
}

async function errorOf(promise: Promise<unknown>): Promise<ErrorListException> {
    try {
        await promise
    } catch (err) {
        return err as ErrorListException
    }
    throw new Error('nothing thrown')
}

describe('DomainPreferenceService', () => {
    let service: DomainPreferenceService
    let valueMockRepo: PreferenceMockRepository

    const put = (id: number, body: unknown): Promise<number[]> =>
        service.update(new Dictionary<unknown>(`${id}`, body), writeRequest('PUT', {[id]: body}, true))
    const patch = (id: number, operations: object[]): Promise<number[]> =>
        service.adjust(new Dictionary<Operation[]>(`${id}`, operations as Operation[]), writeRequest('PATCH', {[id]: operations}, true))
    const readPreferences = async (id: number): Promise<internal.Preferences> => await service.read(id, request())

    beforeEach(async () => {
        valueMockRepo = new PreferenceMockRepository(
            [
                {id: 1, storageId: 11, resellerId: 1},
                {id: 2, storageId: 12, resellerId: 2},
            ],
            [
                {ownerId: 1, attribute: 'display_name', value: 'Example'},
                {ownerId: 1, attribute: 'concurrent_max', value: '3'},
                {ownerId: 1, attribute: 'nat_sipping', value: 'yes'},
                {ownerId: 1, attribute: 'ignore_allowed_ips', value: '1'},
                {ownerId: 1, attribute: 'rerouting_codes', value: '486'},
                {ownerId: 1, attribute: 'rerouting_codes', value: '487'},
                {ownerId: 1, attribute: 'rerouting_codes', value: '603'},
                {ownerId: 1, attribute: 'fixed_value', value: 'fixed'},
                {ownerId: 2, attribute: 'display_name', value: 'Other'},
            ],
            [{ownerId: 1, attribute: 'emergency_provider_info', contentType: 'application/xml', data: Buffer.from('<a/>')}],
            {ncos_level: [{id: 21, resellerId: 1}, {id: 22, resellerId: 2}]},
        )
        const module: TestingModule = await Test.createTestingModule({
            imports: [DomainPreferenceModule, AppModule],
        })
            .overrideProvider(DomainPreferenceMariadbRepository).useValue(valueMockRepo)
            .overrideProvider(PreferenceMetaMariadbRepository).useValue(new PreferenceMetaMockRepository())
            .compile()
        service = module.get<DomainPreferenceService>(DomainPreferenceService)
    })

    it('should be defined', () => {
        expect(service).toBeDefined()
    })

    describe('read', () => {
        it('types the values and counts the lists', async () => {
            const preferences = await service.read(1, request({}))
            expect(preferences.id).toEqual(1)
            expect(preferences.values).toEqual({display_name: 'Example', concurrent_max: 3, nat_sipping: 'yes', ignore_allowed_ips: true, fixed_value: 'fixed'})
            expect(preferences.blobs).toEqual({emergency_provider_info: {contentType: 'application/xml', size: 4}})
            expect(preferences.lazyCounts).toEqual({rerouting_codes: 3, allowed_ips: 0})
            expect(preferences.lazyData).toEqual({rerouting_codes: undefined, allowed_ips: undefined})
        })

        it('loads an inlined list', async () => {
            const preferences = await service.read(1, request({fields: new Set(['rerouting_codes'])}))
            expect(preferences.lazyData.rerouting_codes).toEqual(['486', '487', '603'])
            expect(preferences.lazyData.allowed_ips).toBeUndefined()
        })

        it('rejects inlining an unknown field', async () => {
            await expect(service.read(1, request({fields: new Set(['zzz'])}))).rejects.toThrow(ApiErrorException)
        })

        it('404s a domain of another reseller', async () => {
            await expect(service.read(1, request(undefined, resellerUser))).rejects.toThrow(NotFoundException)
            expect((await service.read(2, request(undefined, resellerUser))).values).toEqual({display_name: 'Other'})
        })
    })

    describe('readAll', () => {
        it('lists the domains of the reseller', async () => {
            const [result, totalCount] = await service.readAll(request(undefined, resellerUser))
            expect(totalCount).toEqual(1)
            expect(result.map(preferences => preferences.id)).toEqual([2])
        })
    })

    describe('readField', () => {
        it('pages a list', async () => {
            const page = await service.readField(1, 'rerouting_codes', request(), () => ({rerouting_codes: []}))
            expect(page).toEqual([['486', '487', '603'], 3])
        })

        it('reads a blob with its data', async () => {
            const blob = await service.readField(1, 'emergency_provider_info', request(), () => ({}))
            expect(blob).toEqual({contentType: 'application/xml', size: 4, data: Buffer.from('<a/>')})
        })

        it('404s a single value and an unset blob', async () => {
            await expect(service.readField(1, 'display_name', request(), () => ({}))).rejects.toThrow(NotFoundException)
            await expect(service.readField(2, 'emergency_provider_info', request(), () => ({}))).rejects.toThrow(NotFoundException)
        })
    })

    describe('update', () => {
        it('removes absent attributes and keeps links and read-only ones', async () => {
            expect(await put(1, {display_name: 'New', rerouting_codes: {type: 'link', url: '', total_count: 3}})).toEqual([1])
            const updated = await readPreferences(1)
            expect(updated.values).toEqual({display_name: 'New', fixed_value: 'fixed'})
            expect(updated.lazyCounts).toEqual({rerouting_codes: 3, allowed_ips: 0})
            expect(updated.blobs).toEqual({})
        })

        it('writes values, lists and blobs', async () => {
            await put(2, {
                domain_id: 2,
                concurrent_max: 5,
                ignore_allowed_ips: false,
                nat_sipping: 'no',
                allowed_ips: ['10.0.0.0/8'],
                ncos: 22,
                emergency_provider_info: {content_type: 'text/plain', data: Buffer.from('info').toString('base64')},
            })
            const updated = await readPreferences(2)
            expect(updated.values).toEqual({concurrent_max: 5, ignore_allowed_ips: false, nat_sipping: 'no', ncos: 22})
            expect(updated.lazyCounts).toEqual({rerouting_codes: 0, allowed_ips: 1})
            expect(updated.blobs).toEqual({emergency_provider_info: {contentType: 'text/plain', size: 4}})
        })

        it('accepts the stored value of a read-only attribute and rejects another', async () => {
            await put(1, {fixed_value: 'fixed'})
            const err = await errorOf(put(1, {fixed_value: 'other'}))
            expect(err.errorList).toEqual([expect.objectContaining({pointer: '/fixed_value', code: 'PREFERENCE_READ_ONLY'})])
        })

        it('rejects invalid preferences with all errors at once', async () => {
            const err = await errorOf(put(1, {
                domain_id: 2,
                display_name: null,
                rerouting_codes: '486',
                concurrent_max: '3',
                zzz: 1,
                ncos: 22,
                emergency_provider_info: {content_type: 'text/plain', data: '***'},
            }))
            expect(err).toBeInstanceOf(ApiErrorException)
            expect(err.errorList.map(entry => [entry.pointer, entry.code])).toEqual([
                ['/concurrent_max', 'PREFERENCE_VALUE_INVALID'],
                ['/domain_id', 'PREFERENCE_OWNER_ID_MISMATCH'],
                ['/emergency_provider_info/data', 'PREFERENCE_VALUE_INVALID'],
                ['/ncos', 'PREFERENCE_REFERENCE_NOT_FOUND'],
                ['/rerouting_codes', 'PREFERENCE_VALUE_INVALID'],
                ['/zzz', 'PREFERENCE_UNKNOWN'],
            ])
            expect((await readPreferences(1)).values.display_name).toEqual('Example')
        })

        it('rejects preferences that are no object', async () => {
            const err = await errorOf(put(1, ['x']))
            expect(err.errorList).toEqual([expect.objectContaining({pointer: '', code: 'PREFERENCES_INVALID'})])
        })

        it('points the errors of a bulk write to the owners and writes nothing', async () => {
            const bodies = new Dictionary<unknown>()
            bodies[1] = {concurrent_max: 'x'}
            bodies[2] = {display_name: 5}
            const err = await errorOf(service.update(bodies, writeRequest('PUT', bodies, false)))
            expect(err.errorList.map(entry => entry.pointer)).toEqual(['/1/concurrent_max', '/2/display_name'])
            bodies[2] = {display_name: 'Two'}
            bodies[9] = {}
            const missing = await errorOf(service.update(bodies, writeRequest('PUT', bodies, false)))
            expect(missing.errorList).toEqual([expect.objectContaining({pointer: '/9', code: 'ENTRY_NOT_FOUND'})])
            expect((await readPreferences(2)).values).toEqual({display_name: 'Other'})
        })

        it('404s a domain of another reseller on its own route', async () => {
            const body = {display_name: 'x'}
            await expect(service.update(new Dictionary<unknown>('1', body), writeRequest('PUT', {1: body}, true, resellerUser)))
                .rejects.toThrow(NotFoundException)
        })
    })

    describe('adjust', () => {
        it('replaces an unset value like add and removes a value', async () => {
            await patch(2, [{op: 'replace', path: '/concurrent_max', value: 4}, {op: 'remove', path: '/display_name'}])
            expect((await readPreferences(2)).values).toEqual({concurrent_max: 4})
        })

        it('changes only the attributes the patch touches', async () => {
            await patch(1, [{op: 'add', path: '/rerouting_codes/-', value: '480'}])
            const updated = await readPreferences(1)
            expect(updated.values).toEqual({display_name: 'Example', concurrent_max: 3, nat_sipping: 'yes', ignore_allowed_ips: true, fixed_value: 'fixed'})
            expect((await service.read(1, request({all: true}))).lazyData.rerouting_codes).toEqual(['486', '487', '603', '480'])
            expect(updated.blobs).toHaveProperty('emergency_provider_info')
        })

        it('loads only the touched lists', async () => {
            const listSources = jest.spyOn(valueMockRepo, 'listSources')
            await patch(1, [{op: 'remove', path: '/rerouting_codes/0'}])
            expect(listSources.mock.calls[0][1].map(definition => definition.attribute)).toEqual(['rerouting_codes'])
        })

        it('removes values with remove and value', async () => {
            await patch(1, [
                {op: 'remove', path: '/rerouting_codes', value: '487'},
                {op: 'remove', path: '/rerouting_codes', value: ['486', '603']},
                {op: 'remove', path: '/nat_sipping', value: 'yes'},
            ])
            const updated = await readPreferences(1)
            expect(updated.lazyCounts.rerouting_codes).toEqual(0)
            expect(updated.values).not.toHaveProperty('nat_sipping')
        })

        it('409s a value that is not there', async () => {
            const err = await errorOf(patch(1, [
                {op: 'remove', path: '/rerouting_codes', value: '999'},
                {op: 'remove', path: '/nat_sipping', value: 'no'},
            ]))
            expect(err).toBeInstanceOf(JsonPatchConflictException)
            expect(err.errorList).toEqual([expect.objectContaining({pointer: '/0/value', code: 'PREFERENCE_VALUE_NOT_FOUND'})])
            const several = await errorOf(patch(1, [{op: 'remove', path: '/rerouting_codes', value: ['486', '999']}]))
            expect(several.errorList.map(entry => entry.pointer)).toEqual(['/0/value/1'])
        })

        it('400s remove with value on a deeper path', async () => {
            const err = await errorOf(patch(1, [{op: 'remove', path: '/rerouting_codes/0', value: '486'}]))
            expect(err).toBeInstanceOf(InvalidJsonPatchException)
            expect(err.errorList).toEqual([expect.objectContaining({pointer: '/0/value', code: 'JSON_PATCH_MEMBER_UNKNOWN'})])
        })

        it('tests lists and blobs as rendered', async () => {
            await patch(1, [
                {op: 'test', path: '/rerouting_codes', value: ['486', '487', '603']},
                {op: 'test', path: '/emergency_provider_info', value: {content_type: 'application/xml', size: 4}},
                {op: 'test', path: '/fixed_value', value: 'fixed'},
            ])
            const err = await errorOf(patch(1, [{op: 'test', path: '/rerouting_codes', value: ['486']}]))
            expect(err).toBeInstanceOf(JsonPatchConflictException)
        })

        it('rejects a change of a read-only attribute and an invalid value', async () => {
            const err = await errorOf(patch(1, [
                {op: 'remove', path: '/fixed_value'},
                {op: 'add', path: '/allowed_ips/-', value: '10.0.0.300'},
            ]))
            expect(err.errorList.map(entry => [entry.pointer, entry.code])).toEqual([
                ['/allowed_ips/0', 'PREFERENCE_VALUE_INVALID'],
                ['/fixed_value', 'PREFERENCE_READ_ONLY'],
            ])
        })

        it('points the errors of a bulk patch to the owners', async () => {
            const patches = new Dictionary<Operation[]>()
            patches[1] = [{op: 'test', path: '/concurrent_max', value: 1}]
            patches[2] = [{op: 'add', path: '/concurrent_max', value: 'x'}]
            const err = await errorOf(service.adjust(patches, writeRequest('PATCH', patches, false)))
            expect(err).toBeInstanceOf(JsonPatchConflictException)
            expect(err.errorList.map(entry => entry.pointer)).toEqual(['/1/0/value'])
            patches[1] = [{op: 'replace', path: '/concurrent_max', value: 1}]
            const invalid = await errorOf(service.adjust(patches, writeRequest('PATCH', patches, false)))
            expect(invalid.errorList.map(entry => entry.pointer)).toEqual(['/2/concurrent_max'])
        })
    })
})

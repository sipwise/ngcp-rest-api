import {ForbiddenException} from '@nestjs/common'
import {Test, TestingModule} from '@nestjs/testing'
import {Request} from 'express'

import {SubscriberPreferenceModule} from './preference.module'
import {SubscriberPreferenceService} from './preference.service'
import {SubscriberPreferenceMariadbRepository} from './repositories/preference.mariadb.repository'
import {SubscriberPreferenceMockRepository} from './repositories/preference.mock.repository'

import {PreferenceMetaMariadbRepository} from '~/api/preferences-meta/repositories/preference-meta.mariadb.repository'
import {PreferenceMetaMockRepository} from '~/api/preferences-meta/repositories/preference-meta.mock.repository'
import {AppModule} from '~/app.module'
import {AuthResponseDto} from '~/auth/dto/auth-response.dto'
import {Dictionary} from '~/helpers/dictionary.helper'
import {ErrorListException} from '~/helpers/errors.helper'
import {Operation} from '~/helpers/patch.helper'
import {ServiceRequest} from '~/interfaces/service-request.interface'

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

const resellerUser: AuthResponseDto = {...user, role: 'reseller', reseller_id_required: true}
const ccareUser: AuthResponseDto = {...user, role: 'ccare', reseller_id_required: true}
const ccareAdminUser: AuthResponseDto = {...user, role: 'ccareadmin'}
const subscriberAdminUser: AuthResponseDto = {...user, role: 'subscriberadmin', reseller_id_required: true, customer_id: 5}
const subscriberUser: AuthResponseDto = {...user, id: 2, role: 'subscriber', reseller_id_required: true, customer_id: 5}

function request(role: AuthResponseDto = user): ServiceRequest {
    return {returnContent: true, headers: [undefined], params: undefined, query: {}, user: role, req: {method: 'GET', query: {}} as Request}
}

// a write of the preferences of one owner names the owner in the path, a bulk write keys the body by owner id
function writeRequest(method: string, id: number, body: unknown, role: AuthResponseDto): ServiceRequest {
    const req = {method, query: {}, body} as Request
    return {returnContent: true, headers: [undefined], params: {subscriberId: `${id}`}, query: {}, user: role, req}
}

async function errorOf(promise: Promise<unknown>): Promise<ErrorListException> {
    try {
        await promise
    } catch (err) {
        return err as ErrorListException
    }
    throw new Error('nothing thrown')
}

describe('SubscriberPreferenceService', () => {
    let service: SubscriberPreferenceService
    let repo: SubscriberPreferenceMockRepository

    const put = (id: number, body: unknown, role: AuthResponseDto = user): Promise<number[]> =>
        service.update(new Dictionary<unknown>(`${id}`, body), writeRequest('PUT', id, body, role))
    const patch = (id: number, operations: object[], role: AuthResponseDto = user): Promise<number[]> =>
        service.adjust(new Dictionary<Operation[]>(`${id}`, operations as Operation[]), writeRequest('PATCH', id, operations, role))
    const errors = async (promise: Promise<unknown>): Promise<string[][]> =>
        (await errorOf(promise)).errorList.map(entry => [entry.pointer, entry.code])

    beforeEach(async () => {
        repo = new SubscriberPreferenceMockRepository(
            [
                {id: 1, storageId: 11, resellerId: 1, profileId: null},
                {id: 2, storageId: 12, resellerId: 1, profileId: 100},
            ],
            [
                {ownerId: 1, attribute: 'display_name', value: 'One'},
                {ownerId: 1, attribute: 'concurrent_max', value: '3'},
                {ownerId: 1, attribute: 'cli', value: '4311'},
                {ownerId: 2, attribute: 'display_name', value: 'Two'},
                {ownerId: 2, attribute: 'concurrent_max', value: '4'},
            ],
            [],
            {
                sound_set: [
                    {id: 31, resellerId: 1, contractId: 5, exposeToCustomer: false},
                    {id: 32, resellerId: 1, contractId: null, exposeToCustomer: true},
                    {id: 33, resellerId: 1, contractId: null, exposeToCustomer: false},
                    {id: 34, resellerId: 1, contractId: 6, exposeToCustomer: true},
                ],
            },
            // the profile of subscriber 2 has the display name only
            new Map([[100, [1]]]),
            new Map([[5, ['4311', '4312']]]),
        )
        const module: TestingModule = await Test.createTestingModule({
            imports: [SubscriberPreferenceModule, AppModule],
        })
            .overrideProvider(SubscriberPreferenceMariadbRepository).useValue(repo)
            .overrideProvider(PreferenceMetaMariadbRepository).useValue(new PreferenceMetaMockRepository())
            .compile()
        service = module.get<SubscriberPreferenceService>(SubscriberPreferenceService)
    })

    it('should be defined', () => {
        expect(service).toBeDefined()
    })

    describe('scope', () => {
        it.each([
            ['system', user, {}],
            ['admin', {...user, role: 'admin'}, {}],
            ['ccareadmin', ccareAdminUser, {}],
            ['reseller', resellerUser, {resellerId: 1}],
            ['ccare', ccareUser, {resellerId: 1}],
            ['subscriberadmin', subscriberAdminUser, {customerId: 5}],
            ['subscriber', subscriberUser, {subscriberId: 2}],
        ])('maps %s to its owners', async (_role, role, scope) => {
            const readOwnersByIds = jest.spyOn(repo, 'readOwnersByIds')
            await service.read(1, request(role))
            expect(readOwnersByIds).toHaveBeenCalledWith([1], scope)
        })

        it('denies lintercept', async () => {
            await expect(service.read(1, request({...user, role: 'lintercept'}))).rejects.toThrow(ForbiddenException)
        })
    })

    describe('visibility', () => {
        it('shows subscriber roles the attributes they are exposed to', async () => {
            expect((await service.read(1, request(subscriberAdminUser))).values).toEqual({display_name: 'One', concurrent_max: 3, cli: '4311'})
            expect((await service.read(1, request(subscriberUser))).values).toEqual({display_name: 'One'})
        })

        it('narrows subscriber roles to the attributes of the profile', async () => {
            const [result] = await service.readAll(request(subscriberAdminUser))
            expect(result.map(preferences => preferences.values)).toEqual([
                {display_name: 'One', concurrent_max: 3, cli: '4311'},
                {display_name: 'Two'},
            ])
        })

        it('shows admin roles every attribute whatever the profile', async () => {
            expect((await service.read(2, request())).values).toEqual({display_name: 'Two', concurrent_max: 4})
        })

        it('rejects an attribute outside the profile and keeps its value on PUT', async () => {
            expect(await errors(put(2, {concurrent_max: 9}, subscriberAdminUser))).toEqual([['/concurrent_max', 'PREFERENCE_UNKNOWN']])
            await put(2, {display_name: 'New'}, subscriberAdminUser)
            expect((await service.read(2, request())).values).toEqual({display_name: 'New', concurrent_max: 4})
        })

        it('rejects a patch of an attribute outside the profile', async () => {
            expect(await errors(patch(2, [{op: 'replace', path: '/concurrent_max', value: 9}], subscriberAdminUser)))
                .toEqual([['/concurrent_max', 'PREFERENCE_UNKNOWN']])
        })

        it('does not let subscriber see the cli', async () => {
            expect(await errors(put(1, {cli: '4312'}, subscriberUser))).toEqual([['/cli', 'PREFERENCE_UNKNOWN']])
        })
    })

    describe('cli', () => {
        it('accepts numbers of the own customer from subscriberadmin', async () => {
            await put(1, {cli: '4312'}, subscriberAdminUser)
            expect((await service.read(1, request())).values.cli).toEqual('4312')
            await put(1, {cli: null}, subscriberAdminUser)
            expect((await service.read(1, request())).values).not.toHaveProperty('cli')
        })

        it('rejects other numbers from subscriberadmin', async () => {
            expect(await errors(put(1, {cli: '4399'}, subscriberAdminUser))).toEqual([['/cli', 'PREFERENCE_CLI_NOT_OWN_NUMBER']])
            expect(await errors(patch(1, [{op: 'replace', path: '/cli', value: '4399'}], subscriberAdminUser)))
                .toEqual([['/cli', 'PREFERENCE_CLI_NOT_OWN_NUMBER']])
        })

        it('points the errors of a bulk write to the owners', async () => {
            const bodies = new Dictionary<unknown>()
            bodies[1] = {cli: '4399'}
            bodies[2] = {display_name: 5}
            const req = {method: 'PUT', query: {}, body: bodies} as Request
            const sr: ServiceRequest = {returnContent: true, headers: [undefined], params: {}, query: {}, user: subscriberAdminUser, req}
            expect(await errors(service.update(bodies, sr))).toEqual([['/1/cli', 'PREFERENCE_CLI_NOT_OWN_NUMBER'], ['/2/display_name', 'PREFERENCE_VALUE_INVALID']])
        })

        it('lets admin roles set any cli', async () => {
            await put(1, {cli: '4399'})
            expect((await service.read(1, request())).values.cli).toEqual('4399')
        })
    })

    describe('sound sets', () => {
        it('accepts sets of the own customer and exposed sets of the reseller', async () => {
            await put(1, {sound_set: 31}, subscriberAdminUser)
            await put(1, {sound_set: 32}, subscriberAdminUser)
            expect((await service.read(1, request())).values.sound_set).toEqual(32)
        })

        it('rejects other sets like unknown ones', async () => {
            for (const id of [33, 34, 99])
                expect(await errors(put(1, {sound_set: id}, subscriberAdminUser))).toEqual([['/sound_set', 'PREFERENCE_REFERENCE_NOT_FOUND']])
            expect(await errors(put(1, {sound_set: 33}, subscriberUser))).toEqual([['/sound_set', 'PREFERENCE_REFERENCE_NOT_FOUND']])
        })

        it('lets admin roles use every set of the reseller', async () => {
            await put(1, {sound_set: 33})
            expect((await service.read(1, request())).values.sound_set).toEqual(33)
        })
    })

    describe('voicemail mailbox', () => {
        it('follows voicemail_echo_number', async () => {
            await put(1, {cli: '4311', voicemail_echo_number: '5000'})
            expect(repo.mailboxes.get(11)).toEqual('5000')
        })

        it('follows the cli without an echo number', async () => {
            await put(1, {cli: '4312'})
            expect(repo.mailboxes.get(11)).toEqual('4312')
        })

        it('stays as it is without both', async () => {
            await put(1, {display_name: 'New'})
            expect(repo.mailboxes.size).toEqual(0)
        })

        it('stays as it is if the write names neither', async () => {
            const update = jest.spyOn(repo, 'updateVoicemailMailboxes')
            await patch(1, [{op: 'replace', path: '/display_name', value: 'New'}])
            expect(update).not.toHaveBeenCalled()
        })

        it('is set by a patch of the echo number', async () => {
            await patch(1, [{op: 'add', path: '/voicemail_echo_number', value: '5001'}])
            expect(repo.mailboxes.get(11)).toEqual('5001')
        })
    })
})

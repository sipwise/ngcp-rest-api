import {ForbiddenException, NotFoundException} from '@nestjs/common'
import {Test, TestingModule} from '@nestjs/testing'
import {Request} from 'express'

import {CustomerPreferenceModule} from './preference.module'
import {CustomerPreferenceService} from './preference.service'
import {CustomerPreferenceMariadbRepository} from './repositories/preference.mariadb.repository'

import {PreferenceMetaMariadbRepository} from '~/api/preferences-meta/repositories/preference-meta.mariadb.repository'
import {PreferenceMetaMockRepository} from '~/api/preferences-meta/repositories/preference-meta.mock.repository'
import {AppModule} from '~/app.module'
import {AuthResponseDto} from '~/auth/dto/auth-response.dto'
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

function request(role: Partial<AuthResponseDto> = {}): ServiceRequest {
    const req = {method: 'GET', query: {}} as Request
    return {returnContent: true, headers: [undefined], params: undefined, query: {}, user: {...user, ...role}, req}
}

describe('CustomerPreferenceService', () => {
    let service: CustomerPreferenceService
    let valueMockRepo: PreferenceMockRepository

    beforeEach(async () => {
        valueMockRepo = new PreferenceMockRepository(
            [
                {id: 1, storageId: 11, resellerId: 1},
                {id: 2, storageId: 12, resellerId: 2},
            ],
            [
                {ownerId: 1, attribute: 'concurrent_max', value: '3'},
                {ownerId: 2, attribute: 'concurrent_max', value: '4'},
            ],
        )
        const module: TestingModule = await Test.createTestingModule({
            imports: [CustomerPreferenceModule, AppModule],
        })
            .overrideProvider(CustomerPreferenceMariadbRepository).useValue(valueMockRepo)
            .overrideProvider(PreferenceMetaMariadbRepository).useValue(new PreferenceMetaMockRepository())
            .compile()
        service = module.get<CustomerPreferenceService>(CustomerPreferenceService)
    })

    it('should be defined', () => {
        expect(service).toBeDefined()
    })

    it('types the values of a customer', async () => {
        const preferences = await service.read(1, request())
        expect(preferences.id).toEqual(1)
        expect(preferences.values).toEqual({concurrent_max: 3})
    })

    it('lists all customers for system, admin and ccareadmin', async () => {
        for (const role of ['system', 'admin', 'ccareadmin']) {
            const [result, totalCount] = await service.readAll(request({role}))
            expect([result.map(preferences => preferences.id), totalCount]).toEqual([[1, 2], 2])
        }
    })

    it('limits reseller and ccare to the customers of their reseller', async () => {
        for (const role of ['reseller', 'ccare']) {
            const [result] = await service.readAll(request({role, reseller_id: 2}))
            expect(result.map(preferences => preferences.id)).toEqual([2])
            await expect(service.read(1, request({role, reseller_id: 2}))).rejects.toThrow(NotFoundException)
        }
    })

    it('limits subscriberadmin to the own customer', async () => {
        const readOwners = jest.spyOn(valueMockRepo, 'readOwners')
        await service.readAll(request({role: 'subscriberadmin', customer_id: 2}))
        expect(readOwners).toHaveBeenCalledWith({customerId: 2}, expect.anything(), undefined)
    })

    it('rejects the subscriber role', async () => {
        await expect(service.read(1, request({role: 'subscriber'}))).rejects.toThrow(ForbiddenException)
    })
})

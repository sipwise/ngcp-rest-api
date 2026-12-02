import {ForbiddenException, NotFoundException} from '@nestjs/common'
import {Test, TestingModule} from '@nestjs/testing'
import {Request} from 'express'

import {ResellerPreferenceModule} from './preference.module'
import {ResellerPreferenceService} from './preference.service'
import {ResellerPreferenceMariadbRepository} from './repositories/preference.mariadb.repository'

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

describe('ResellerPreferenceService', () => {
    let service: ResellerPreferenceService

    beforeEach(async () => {
        const valueMockRepo = new PreferenceMockRepository(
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
            imports: [ResellerPreferenceModule, AppModule],
        })
            .overrideProvider(ResellerPreferenceMariadbRepository).useValue(valueMockRepo)
            .overrideProvider(PreferenceMetaMariadbRepository).useValue(new PreferenceMetaMockRepository())
            .compile()
        service = module.get<ResellerPreferenceService>(ResellerPreferenceService)
    })

    it('should be defined', () => {
        expect(service).toBeDefined()
    })

    it('reads the preferences of a reseller', async () => {
        const preferences = await service.read(1, request())
        expect(preferences.id).toEqual(1)
        expect(preferences.values).toEqual({})
    })

    it('lists all resellers for system and admin', async () => {
        for (const role of ['system', 'admin']) {
            const [result, totalCount] = await service.readAll(request({role}))
            expect([result.map(preferences => preferences.id), totalCount]).toEqual([[1, 2], 2])
        }
    })

    it('limits reseller to the own reseller', async () => {
        const reseller = {role: 'reseller', reseller_id: 2}
        const [result] = await service.readAll(request(reseller))
        expect(result.map(preferences => preferences.id)).toEqual([2])
        await expect(service.read(1, request(reseller))).rejects.toThrow(NotFoundException)
    })

    it('rejects the ccare roles', async () => {
        for (const role of ['ccare', 'ccareadmin']) {
            await expect(service.read(1, request({role}))).rejects.toThrow(ForbiddenException)
        }
    })
})

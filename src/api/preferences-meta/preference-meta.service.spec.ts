import {ForbiddenException, NotFoundException} from '@nestjs/common'
import {Test, TestingModule} from '@nestjs/testing'

import {PreferenceMetaModule} from './preference-meta.module'
import {PreferenceMetaService} from './preference-meta.service'
import {PreferenceMetaMariadbRepository} from './repositories/preference-meta.mariadb.repository'
import {PreferenceMetaMockRepository} from './repositories/preference-meta.mock.repository'

import {AppModule} from '~/app.module'
import {AuthResponseDto} from '~/auth/dto/auth-response.dto'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {PreferenceLevel} from '~/preferences/preference-level'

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

describe('PreferenceMetaService', () => {
    let service: PreferenceMetaService
    let repo: PreferenceMetaMockRepository

    const request = (role: string): ServiceRequest => ({
        returnContent: true,
        headers: [undefined],
        params: undefined,
        query: {},
        user: {...user, role, reseller_id_required: !['system', 'admin', 'ccareadmin'].includes(role)},
        req: undefined,
    })

    const attributes = async (role: string): Promise<string[]> =>
        (await service.readAll(request(role)))[0].map(definition => definition.attribute)

    beforeEach(async () => {
        repo = new PreferenceMetaMockRepository()
        const module: TestingModule = await Test.createTestingModule({
            imports: [PreferenceMetaModule, AppModule],
        })
            .overrideProvider(PreferenceMetaMariadbRepository).useValue(repo)
            .compile()
        service = module.get<PreferenceMetaService>(PreferenceMetaService)
    })

    it('should be defined', () => {
        expect(service).toBeDefined()
    })

    describe('readAll', () => {
        it('lists every level for system and admin', async () => {
            for (const role of ['system', 'admin'])
                expect(await attributes(role)).toContain('peer_only')
        })

        it('reads the ten levels for system and admin and all but peering servers for reseller', async () => {
            const readAll = jest.spyOn(repo, 'readAll')
            for (const role of ['system', 'admin']) {
                await service.readAll(request(role))
                expect(readAll.mock.lastCall[0].levels).toEqual(Object.values(PreferenceLevel))
                expect(readAll.mock.lastCall[0].levels).toHaveLength(10)
            }
            await service.readAll(request('reseller'))
            expect(readAll.mock.lastCall[0].levels).toEqual(Object.values(PreferenceLevel).filter(level => level != PreferenceLevel.PeeringServer))
            expect(readAll.mock.lastCall[0].levels).toHaveLength(9)
        })

        it('lists no peering server preferences for reseller', async () => {
            const listed = await attributes('reseller')
            expect(listed).toContain('rerouting_codes')
            expect(listed).not.toContain('peer_only')
        })

        it('lists subscriber and customer preferences for ccare roles', async () => {
            for (const role of ['ccareadmin', 'ccare'])
                expect(await attributes(role)).toEqual([
                    'display_name',
                    'concurrent_max',
                    'nat_sipping',
                    'allowed_ips',
                    'ignore_allowed_ips',
                    'cli',
                    'voicemail_echo_number',
                    'sound_set',
                ])
        })

        it('lists the exposed preferences for subscriber roles', async () => {
            expect(await attributes('subscriberadmin')).toEqual(['display_name', 'concurrent_max', 'cli', 'voicemail_echo_number', 'sound_set'])
            expect(await attributes('subscriber')).toEqual(['display_name', 'sound_set'])
        })

        it('counts the enum values', async () => {
            const [definitions] = await service.readAll(request('admin'))
            expect(definitions.find(definition => definition.attribute == 'nat_sipping').lazyCounts).toEqual({enumValues: 3})
        })

        it('denies lintercept', async () => {
            await expect(service.readAll(request('lintercept'))).rejects.toThrow(ForbiddenException)
        })
    })

    describe('readAll with a level', () => {
        const levelRequest = (role: string, level: string): ServiceRequest => ({...request(role), query: {level}})

        it('lists the preferences of the level with its enum values', async () => {
            const [definitions] = await service.readAll(levelRequest('reseller', 'domain'))
            expect(definitions.map(definition => definition.attribute)).toEqual([
                'display_name',
                'concurrent_max',
                'nat_sipping',
                'rerouting_codes',
                'allowed_ips',
                'ignore_allowed_ips',
                'emergency_provider_info',
                'ncos',
                'fixed_value',
            ])
            expect(definitions.find(definition => definition.attribute == 'nat_sipping').lazyCounts).toEqual({enumValues: 2})
        })

        it('counts the enum values of several levels', async () => {
            const [definitions] = await service.readAll(levelRequest('admin', 'domain,subscriber'))
            expect(definitions.find(definition => definition.attribute == 'nat_sipping').lazyCounts).toEqual({enumValues: 3})
        })

        it('lists nothing for a level the role may not read', async () => {
            const [definitions, totalCount] = await service.readAll(levelRequest('reseller', 'peering_server'))
            expect(definitions).toEqual([])
            expect(totalCount).toEqual(0)
        })
    })

    describe('readLevelDefinitions', () => {
        it('reads the definitions of the level for the preferences', async () => {
            const definitions = await service.readLevelDefinitions(PreferenceLevel.Domain, request('admin'))
            expect(definitions.find(definition => definition.attribute == 'nat_sipping').enumValues.map(value => value.value)).toEqual(['yes', 'no'])
        })

        it('denies a level the role may not read', async () => {
            await expect(service.readLevelDefinitions(PreferenceLevel.Domain, request('ccare'))).rejects.toThrow(ForbiddenException)
        })
    })

    describe('read', () => {
        it('404s a preference out of the role scope', async () => {
            await expect(service.read(7, request('reseller'))).rejects.toThrow(NotFoundException)
            expect((await service.read(7, request('admin'))).attribute).toEqual('peer_only')
        })
    })
})

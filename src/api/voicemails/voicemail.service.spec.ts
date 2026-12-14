import {InternalServerErrorException, UnprocessableEntityException} from '@nestjs/common'
import {Test, TestingModule} from '@nestjs/testing'

import {VoicemailMariadbRepository} from './repositories/voicemail.mariadb.repository'
import {VoicemailMockRepository} from './repositories/voicemail.mock.repository'
import {VoicemailModule} from './voicemail.module'
import {VoicemailService} from './voicemail.service'

import {AppModule} from '~/app.module'
import {AppService} from '~/app.service'
import {AuthResponseDto} from '~/auth/dto/auth-response.dto'
import {internal} from '~/entities'
import {voicemailSpoolDir} from '~/enums/supported-voicemail-folders.enum'
import {Dictionary} from '~/helpers/dictionary.helper'
import {ExpandModule} from '~/helpers/expand.module'
import {postCommitQueueStorage} from '~/helpers/post-commit-queue.helper'
import {ServiceRequest} from '~/interfaces/service-request.interface'

const user: AuthResponseDto = {
    readOnly: false,
    showPasswords: true,
    active: true,
    id: 1,
    is_master: true,
    reseller_id: 2,
    reseller_id_required: false,
    role: 'system',
    username: 'administrator',
}

describe('VoicemailsService', () => {
    let service: VoicemailService
    let voicemailMockRepo: VoicemailMockRepository

    let sr: ServiceRequest

    beforeAll(async () => {
        voicemailMockRepo = new VoicemailMockRepository()
        const module: TestingModule = await Test.createTestingModule({
            imports: [VoicemailModule, ExpandModule, AppModule],
        })
            .overrideProvider(VoicemailMariadbRepository).useValue(voicemailMockRepo)
            .compile()

        service = module.get<VoicemailService>(VoicemailService)
        sr = {headers: [undefined], params: undefined, query: undefined, user: user, req: undefined, returnContent:undefined}
    })

    it('should be defined', () => {
        expect(service).toBeDefined()
        expect(voicemailMockRepo).toBeDefined()
    })

    // runs fn like TransactionInterceptor: the post-commit callbacks after it resolves, each one's error only logged
    const committed = async <T>(fn: () => Promise<T>, commit = true): Promise<T> => {
        const store = {callbacks: []}
        const result = await postCommitQueueStorage.run(store, fn)
        if (commit) {
            for (const cb of store.callbacks)
                await Promise.resolve(cb()).catch(() => undefined)
        }
        return result
    }

    // describe('read', () => {

    // })

    // describe('readAll', () => {

    // })

    // describe('create', () => {

    // })

    describe('update', () => {
        const uuid = '31a16db6-e160-4a94-b7ff-bd4d1480c6b1'
        const basePath = `${voicemailSpoolDir}${uuid}`

        const voicemail = (id: number, dir: string): internal.Voicemail =>
            internal.Voicemail.create({id, dir, mailboxuser: uuid, msgnum: 0} as internal.Voicemail)

        const folderUpdate = (id: number, folder: string): Dictionary<internal.Voicemail> =>
            new Dictionary<internal.Voicemail>(id.toString(), internal.Voicemail.create({id, dir: folder} as internal.Voicemail))

        let updateSpy: jest.SpyInstance
        let renumberSpy: jest.SpyInstance
        let notifySpy: jest.SpyInstance

        beforeEach(() => {
            jest.restoreAllMocks()
            updateSpy = jest.spyOn(voicemailMockRepo, 'update').mockResolvedValue([1])
            renumberSpy = jest.spyOn(voicemailMockRepo, 'renumberDir')
            notifySpy = jest.spyOn(service, 'sendNotification').mockResolvedValue()
            jest.spyOn(voicemailMockRepo, 'read').mockResolvedValue(voicemail(1, `${basePath}/INBOX`))
        })

        it('keeps full path when the folder is unchanged', async () => {
            jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([voicemail(1, `${basePath}/Old`)])
            await committed(() => service.update(folderUpdate(1, 'Old'), sr))
            expect(updateSpy.mock.calls[0][0]['1'].dir).toEqual(`${basePath}/Old`)
            expect(updateSpy.mock.calls[0][0]['1'].msgnum).toBeUndefined()
            expect(renumberSpy).not.toHaveBeenCalled()
            expect(notifySpy).not.toHaveBeenCalled()
        })

        it('writes full path when the folder is changed', async () => {
            jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([voicemail(1, `${basePath}/INBOX`)])
            await committed(() => service.update(folderUpdate(1, 'Old'), sr))
            expect(updateSpy.mock.calls[0][0]['1'].dir).toEqual(`${basePath}/Old`)
            expect(updateSpy.mock.calls[0][0]['1'].msgnum).toEqual(0)
            expect(renumberSpy).toHaveBeenCalledWith(uuid, `${basePath}/INBOX`, sr)
            expect(notifySpy).toHaveBeenCalledWith(expect.anything(), sr, 'r')
        })

        it('reads and notifies the moved voicemail only after the commit', async () => {
            jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([voicemail(1, `${basePath}/INBOX`)])
            const readSpy = jest.spyOn(voicemailMockRepo, 'read')
            await committed(() => service.update(folderUpdate(1, 'Old'), sr), false)
            expect(readSpy).not.toHaveBeenCalled()
            expect(notifySpy).not.toHaveBeenCalled()
        })

        it('uses x action type when moving to INBOX', async () => {
            jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([voicemail(1, `${basePath}/Old`)])
            await committed(() => service.update(folderUpdate(1, 'INBOX'), sr))
            expect(updateSpy.mock.calls[0][0]['1'].dir).toEqual(`${basePath}/INBOX`)
            expect(notifySpy).toHaveBeenCalledWith(expect.anything(), sr, 'x')
        })

        it('repairs a stored dir without full path', async () => {
            jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([voicemail(1, 'Old')])
            await committed(() => service.update(folderUpdate(1, 'Old'), sr))
            expect(updateSpy.mock.calls[0][0]['1'].dir).toEqual(`${basePath}/Old`)
        })

        it('throws internal error when dir would be saved without full path', async () => {
            jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([])
            await expect(committed(() => service.update(folderUpdate(1, 'Old'), sr))).rejects.toThrow(InternalServerErrorException)
            expect(updateSpy).not.toHaveBeenCalled()
        })

        it('matches the folder name case-insensitively', async () => {
            jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([voicemail(1, `${basePath}/Old`)])
            await committed(() => service.update(folderUpdate(1, 'inbox'), sr))
            expect(updateSpy.mock.calls[0][0]['1'].dir).toEqual(`${basePath}/INBOX`)
            expect(notifySpy).toHaveBeenCalledWith(expect.anything(), sr, 'x')
        })

        it('appends after the highest msgnum of the destination folder', async () => {
            jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([voicemail(1, `${basePath}/INBOX`)])
            const folderSpy = jest.spyOn(voicemailMockRepo, 'readMaxMsgnumAndCountByDir').mockResolvedValue({maxMsgnum: 4, count: 5})
            await committed(() => service.update(folderUpdate(1, 'Work'), sr))
            expect(folderSpy).toHaveBeenCalledWith(uuid, `${basePath}/Work`, sr)
            expect(updateSpy.mock.calls[0][0]['1'].msgnum).toEqual(5)
        })

        it('gives consecutive msgnums to several messages moved into one folder', async () => {
            jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([
                voicemail(1, `${basePath}/INBOX`), voicemail(2, `${basePath}/INBOX`),
            ])
            const folderSpy = jest.spyOn(voicemailMockRepo, 'readMaxMsgnumAndCountByDir').mockResolvedValue({maxMsgnum: 4, count: 5})
            const updates = folderUpdate(1, 'Work')
            updates['2'] = internal.Voicemail.create({id: 2, dir: 'Work'} as internal.Voicemail)
            await committed(() => service.update(updates, sr))
            expect(folderSpy).toHaveBeenCalledTimes(1)
            expect(updateSpy.mock.calls[0][0]['1'].msgnum).toEqual(5)
            expect(updateSpy.mock.calls[0][0]['2'].msgnum).toEqual(6)
            expect(renumberSpy).toHaveBeenCalledTimes(1)
            expect(notifySpy).toHaveBeenCalledTimes(2)
        })

        it('updates without folder handling when no dir is given', async () => {
            jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([voicemail(1, `${basePath}/INBOX`)])
            const folderSpy = jest.spyOn(voicemailMockRepo, 'readMaxMsgnumAndCountByDir')
            const updates = new Dictionary<internal.Voicemail>('1', internal.Voicemail.create({id: 1} as internal.Voicemail))
            await expect(committed(() => service.update(updates, sr))).resolves.toEqual([1])
            expect(folderSpy).not.toHaveBeenCalled()
            expect(renumberSpy).not.toHaveBeenCalled()
            expect(notifySpy).not.toHaveBeenCalled()
        })

        describe('with a folder limit (voicemail.maxmsg)', () => {
            const savedVoicemail = AppService.config.voicemail
            let folderSpy: jest.SpyInstance

            const failure = async (fn: () => Promise<unknown>): Promise<UnprocessableEntityException> => {
                const err = await committed(fn).catch((e: unknown) => e)
                expect(err).toBeInstanceOf(UnprocessableEntityException)
                return err as UnprocessableEntityException
            }

            beforeEach(() => {
                AppService.config.voicemail = {maxmsg: 3}
                folderSpy = jest.spyOn(voicemailMockRepo, 'readMaxMsgnumAndCountByDir').mockResolvedValue({maxMsgnum: 1, count: 2})
            })

            afterEach(() => {
                AppService.config.voicemail = savedVoicemail
            })

            it('moves into a folder with room left', async () => {
                jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([voicemail(1, `${basePath}/INBOX`)])
                await committed(() => service.update(folderUpdate(1, 'Old'), sr))
                expect(folderSpy).toHaveBeenCalledWith(uuid, `${basePath}/Old`, sr)
                expect(updateSpy.mock.calls[0][0]['1'].dir).toEqual(`${basePath}/Old`)
                expect(updateSpy.mock.calls[0][0]['1'].msgnum).toEqual(2)
            })

            it('counts the messages, not the msgnums, of a folder with gaps', async () => {
                jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([voicemail(1, `${basePath}/INBOX`)])
                folderSpy.mockResolvedValue({maxMsgnum: 9000, count: 2})
                await committed(() => service.update(folderUpdate(1, 'Old'), sr))
                expect(updateSpy.mock.calls[0][0]['1'].msgnum).toEqual(9001)
            })

            it('throws 422 and updates nothing when the folder is full', async () => {
                jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([voicemail(1, `${basePath}/INBOX`)])
                folderSpy.mockResolvedValue({maxMsgnum: 2, count: 3})
                const err = await failure(() => service.update(folderUpdate(1, 'Old'), sr))
                expect(err.getStatus()).toEqual(422)
                expect(err.message).toContain('\'Old\'')
                expect(err.message).toContain('already holds 3 messages and the maximum allowed is 3')
                expect(updateSpy).not.toHaveBeenCalled()
                expect(renumberSpy).not.toHaveBeenCalled()
                expect(notifySpy).not.toHaveBeenCalled()
            })

            it('counts the messages moved before into the same folder', async () => {
                jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([
                    voicemail(1, `${basePath}/INBOX`), voicemail(2, `${basePath}/INBOX`),
                ])
                const updates = folderUpdate(1, 'Old')
                updates['2'] = internal.Voicemail.create({id: 2, dir: 'Old'} as internal.Voicemail)
                const err = await failure(() => service.update(updates, sr))
                expect(folderSpy).toHaveBeenCalledTimes(1)
                expect(err.message).toContain('already holds 3 messages')
                expect(updateSpy).not.toHaveBeenCalled()
            })

            it('counts every destination folder on its own', async () => {
                jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([
                    voicemail(1, `${basePath}/INBOX`), voicemail(2, `${basePath}/INBOX`),
                ])
                const updates = folderUpdate(1, 'Old')
                updates['2'] = internal.Voicemail.create({id: 2, dir: 'Work'} as internal.Voicemail)
                await committed(() => service.update(updates, sr))
                expect(folderSpy).toHaveBeenCalledTimes(2)
                expect(folderSpy).toHaveBeenCalledWith(uuid, `${basePath}/Old`, sr)
                expect(folderSpy).toHaveBeenCalledWith(uuid, `${basePath}/Work`, sr)
                expect(updateSpy).toHaveBeenCalledTimes(1)
            })

            it('rejects every move when the voicebox is greetings-only', async () => {
                AppService.config.voicemail = {maxmsg: 0}
                folderSpy.mockResolvedValue({maxMsgnum: -1, count: 0})
                jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([voicemail(1, `${basePath}/INBOX`)])
                const err = await failure(() => service.update(folderUpdate(1, 'Old'), sr))
                expect(err.message).toContain('greetings-only')
                expect(updateSpy).not.toHaveBeenCalled()
            })

            it('does not check a folder that is unchanged', async () => {
                folderSpy.mockResolvedValue({maxMsgnum: 2, count: 3})
                jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([voicemail(1, `${basePath}/Old`)])
                await expect(committed(() => service.update(folderUpdate(1, 'Old'), sr))).resolves.toEqual([1])
                expect(folderSpy).not.toHaveBeenCalled()
            })

            it('moves into any folder when no limit is configured', async () => {
                AppService.config.voicemail = undefined
                folderSpy.mockResolvedValue({maxMsgnum: 99, count: 99})
                jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue([voicemail(1, `${basePath}/INBOX`)])
                await committed(() => service.update(folderUpdate(1, 'Old'), sr))
                expect(updateSpy.mock.calls[0][0]['1'].dir).toEqual(`${basePath}/Old`)
                expect(updateSpy.mock.calls[0][0]['1'].msgnum).toEqual(100)
            })
        })
    })

    // describe('adjust', () => {

    // })

    describe('delete', () => {
        const uuid = '31a16db6-e160-4a94-b7ff-bd4d1480c6b1'
        const basePath = `${voicemailSpoolDir}${uuid}`

        const voicemail = (id: number, msgnum: number): internal.Voicemail =>
            internal.Voicemail.create({id, dir: `${basePath}/INBOX`, mailboxuser: uuid, msgnum} as internal.Voicemail)

        const vms = [voicemail(1, 0), voicemail(2, 1)]
        let notifySpy: jest.SpyInstance

        beforeEach(() => {
            jest.restoreAllMocks()
            jest.spyOn(voicemailMockRepo, 'readWhereInIds').mockResolvedValue(vms)
            jest.spyOn(voicemailMockRepo, 'delete').mockResolvedValue([1, 2])
            jest.spyOn(voicemailMockRepo, 'renumberDir').mockResolvedValue()
            notifySpy = jest.spyOn(service, 'sendNotification').mockResolvedValue()
        })

        it('notifies only after the commit', async () => {
            await committed(() => service.delete([1, 2], sr), false)
            expect(notifySpy).not.toHaveBeenCalled()
            await committed(() => service.delete([1, 2], sr))
            expect(notifySpy).toHaveBeenCalledTimes(2)
            expect(notifySpy).toHaveBeenCalledWith(vms[0], sr, 'd')
        })

        it('notifies the other voicemails when one notification fails', async () => {
            notifySpy.mockRejectedValueOnce(new Error('vmnotify failed'))
            await expect(committed(() => service.delete([1, 2], sr))).resolves.toEqual([1, 2])
            expect(notifySpy).toHaveBeenCalledTimes(2)
            expect(notifySpy).toHaveBeenLastCalledWith(vms[1], sr, 'd')
        })
    })

})

import {execFile} from 'child_process'
import {promisify} from 'util'

import {Inject, Injectable, InternalServerErrorException, UnprocessableEntityException} from '@nestjs/common'
import {I18nService} from 'nestjs-i18n'

import {VoicemailMariadbRepository} from './repositories/voicemail.mariadb.repository'

import {AppService} from '~/app.service'
import {internal} from '~/entities'
import {supportedVoicemailFolders, voicemailSpoolDir} from '~/enums/supported-voicemail-folders.enum'
import {Dictionary} from '~/helpers/dictionary.helper'
import {ApiErrors, itemPointer, throwMissingIds} from '~/helpers/errors.helper'
import {runOnTransactionCommit} from '~/helpers/post-commit-queue.helper'
import {CrudService} from '~/interfaces/crud-service.interface'
import {ErrorMessage} from '~/interfaces/error-message.interface'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {LoggerService} from '~/logger/logger.service'


const execFileAsync = promisify(execFile)

interface VoicemailFolder {
    mailboxuser: string
    dir: string
}

@Injectable()
export class VoicemailService implements CrudService<internal.Voicemail> {
    readonly voicemailDir = voicemailSpoolDir
    readonly supported_dirs = supportedVoicemailFolders
    private readonly log = new LoggerService(VoicemailService.name)

    constructor(
        @Inject(I18nService) private readonly i18n: I18nService,
        @Inject(VoicemailMariadbRepository) private readonly voicemailRepo: VoicemailMariadbRepository,
    ) {
    }

    async sendNotification(voicemail: internal.Voicemail, sr: ServiceRequest, actionType: string = 'r'): Promise<void> {
        const context: string = 'default'
        const messagesCount = await this.voicemailRepo.readMessagesCountByUUID(voicemail.mailboxuser, sr)
        const new_messages = messagesCount.new_messages.toString()
        const old_messages = messagesCount.old_messages.toString()
        const urgent_messages = '0'
        const cli = voicemail.username
        const from = voicemail.callerid
        const uuid = voicemail.mailboxuser
        const msgnum = voicemail.msgnum.toString()
        const idStr = voicemail.id.toString()
        const duration = voicemail.duration.toString()
        const callId = voicemail.call_id.toString()
        const date = new Date(parseInt(voicemail.origtime) * 1000).toISOString()
        const actions: Array<string> = [actionType, idStr, callId]

        this.log.debug({
            message:
                'send vmnotify with args ' +
                `context=${context} cli=${cli} uuid=${uuid} ` +
                `new_messages=${new_messages} old_messages=${old_messages} ` +
                `urgent_messages=${urgent_messages} ` +
                `msgnum=${msgnum} from=${from} date=${date} ` +
                `duration=${duration} actions=${actions}`,
            func: this.readAll.name,
            user: sr.user.username,
        })

        const args = [
            context, cli, uuid,
            new_messages, old_messages, urgent_messages,
            msgnum, from, date, duration, ...actions,
        ]

        await execFileAsync('/usr/bin/ngcp-vmnotify', args, {cwd: '/usr/bin', shell: false, timeout: 5 * 1000},
        ).then((_ret) => {
            return true
        }).catch(error => {
            this.log.error(`execFileAsync ${error.cmd} error: ${error.stdout}, ${error.stderr}`)
            throw new UnprocessableEntityException(this.i18n.t('errors.REQUEST_PROCESSING_ERROR'))
        })
    }

    async readAll(sr: ServiceRequest): Promise<[internal.Voicemail[], number]> {
        return this.voicemailRepo.readAll(sr)
    }

    async read(id: number, sr: ServiceRequest): Promise<internal.Voicemail> {
        return this.voicemailRepo.read(id, sr)
    }

    async delete(ids: number[], sr: ServiceRequest): Promise<number[]> {
        const voicemails: Array<internal.Voicemail> = await this.voicemailRepo.readWhereInIds(ids, sr)
        throwMissingIds(sr, ids, voicemails.map(voicemail => voicemail.id), this.i18n.t('errors.ENTRY_NOT_FOUND'))
        const folders = this.collectFolders(voicemails)
        const deletedIds: number[] = await this.voicemailRepo.delete(voicemails.map(voicemail => voicemail.id), sr)

        for (const folder of folders.values())
            await this.voicemailRepo.renumberDir(folder.mailboxuser, folder.dir, sr)

        for (const voicemail of voicemails)
            runOnTransactionCommit(async () => await this.sendNotification(voicemail, sr, 'd'))

        return deletedIds
    }

    async update(updates: Dictionary<internal.Voicemail>, sr: ServiceRequest): Promise<number[]> {
        const ids = Object.keys(updates).map(id => parseInt(id))
        const voicemails: Array<internal.Voicemail> = await this.voicemailRepo.readWhereInIds(ids, sr)
        throwMissingIds(sr, ids, voicemails.map(voicemail => voicemail.id), this.i18n.t('errors.ENTRY_NOT_FOUND'))
        await this.voicemailRepo.lockMailboxesWrite(voicemails.map(voicemail => voicemail.mailboxuser), sr)
        const notifies: Array<[number, string]> = []
        const originFolders = new Map<string, VoicemailFolder>()
        const targetFolders = new Map<string, {nextMsgnum: number, count: number}>()
        const maxmsg = AppService.config.voicemail?.maxmsg
        const dirErrors = new ApiErrors()

        for (const voicemail of voicemails) {
            const id = voicemail.id
            const update = updates[id]
            let action_type = 'r'
            if (update.dir) {
                let validDir = undefined
                this.supported_dirs.forEach((checkDir) => {
                    if (checkDir.toLowerCase() == update.dir.toLowerCase()) {
                        validDir = checkDir
                        return
                    }
                })

                if (!validDir) {
                    dirErrors.add(this.i18n.t('errors.VOICEMAIL_FOLDER_INVALID', {args: {dir: update.dir}}), itemPointer(sr, id, update, 'dir'))
                    continue
                }

                const targetDir = `${this.voicemailDir}${voicemail.mailboxuser}/${validDir}`
                update.dir = targetDir

                if (targetDir == voicemail.dir)
                    continue

                if (validDir.toLowerCase() == 'inbox')
                    action_type = 'x'

                const targetKey = this.folderKey(voicemail.mailboxuser, targetDir)

                let target = targetFolders.get(targetKey)
                if (target == undefined) {
                    const {maxMsgnum, count} = await this.voicemailRepo.readMaxMsgnumAndCountByDir(voicemail.mailboxuser, targetDir, sr)
                    target = {nextMsgnum: maxMsgnum + 1, count: count}
                    targetFolders.set(targetKey, target)
                }

                if (maxmsg != undefined && target.count >= maxmsg) {
                    const error: ErrorMessage = maxmsg == 0
                        ? this.i18n.t('errors.VOICEMAIL_FOLDER_GREETINGS_ONLY', {args: {dir: validDir}})
                        : this.i18n.t('errors.VOICEMAIL_FOLDER_FULL', {args: {dir: validDir, count: target.count, maxmsg}})
                    dirErrors.add(error, itemPointer(sr, id, update, 'dir'))
                    continue
                }

                // the moved message becomes the last one of the destination folder
                update.msgnum = target.nextMsgnum
                target.nextMsgnum++
                target.count++

                // the origin folder has to be renumbered to close the hole left behind
                originFolders.set(this.folderKey(voicemail.mailboxuser, voicemail.dir), {
                    dir: voicemail.dir,
                    mailboxuser: voicemail.mailboxuser,
                })
                notifies.push([id, action_type])
            }
        }

        dirErrors.throwIfAny()

        for (const id of ids) {
            const dir = updates[id].dir
            if (dir != undefined && !dir.includes('/')) {
                this.log.error({
                    message: 'voicemail folder is not a full path',
                    func: this.update.name,
                    id: id,
                    dir: dir,
                })
                throw new InternalServerErrorException(this.i18n.t('errors.REQUEST_PROCESSING_ERROR'))
            }
        }

        const result = await this.voicemailRepo.update(updates, sr)

        for (const folder of originFolders.values())
            await this.voicemailRepo.renumberDir(folder.mailboxuser, folder.dir, sr)

        for (const [id, action_type] of notifies) {
            runOnTransactionCommit(async () => {
                const voicemail = await this.voicemailRepo.read(id, sr)
                await this.sendNotification(voicemail, sr, action_type)
            })
        }

        return result
    }

    private folderKey(mailboxuser: string, dir: string): string {
        return `${mailboxuser}|${dir}`
    }

    private collectFolders(voicemails: internal.Voicemail[]): Map<string, VoicemailFolder> {
        const folders = new Map<string, VoicemailFolder>()
        for (const voicemail of voicemails) {
            folders.set(this.folderKey(voicemail.mailboxuser, voicemail.dir), {
                dir: voicemail.dir,
                mailboxuser: voicemail.mailboxuser,
            })
        }
        return folders
    }
}

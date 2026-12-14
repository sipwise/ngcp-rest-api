import {SelectQueryBuilder} from 'typeorm'

import {VoicemailSearchDto} from '~/api/voicemails/dto/voicemail-search.dto'
import {VoicemailRepository} from '~/api/voicemails/interfaces/voicemail.repository'
import {db, internal} from '~/entities'
import {Dictionary} from '~/helpers/dictionary.helper'
import {configureQueryBuilder} from '~/helpers/query-builder.helper'
import {SearchLogic} from '~/helpers/search-logic.helper'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {LoggerService} from '~/logger/logger.service'
import {MariaDbRepository} from '~/repositories/mariadb.repository'

export class MessagesCount {
    new_messages: number
    old_messages: number

    constructor(new_m: number = 0, old_m: number = 0) {
        this.new_messages = new_m
        this.old_messages = old_m
    }
}

export class VoicemailMariadbRepository extends MariaDbRepository implements VoicemailRepository {
    private readonly log = new LoggerService(VoicemailMariadbRepository.name)

    async readAll(sr: ServiceRequest): Promise<[internal.Voicemail[], number]> {
        const qb = await this.createBaseQueryBuilder(sr)
        const searchDto = new VoicemailSearchDto()
        configureQueryBuilder(
            qb,
            sr.query,
            new SearchLogic(
                sr,
                Object.keys(searchDto),
                undefined,
                searchDto._alias,
            ),
        )
        const [result, count] = await qb.getManyAndCount()
        return [result.map(voicemail => voicemail.toInternal()), count]
    }

    async read(id: number, sr: ServiceRequest): Promise<internal.Voicemail> {
        const qb = await this.createBaseQueryBuilder(sr)
        qb.andWhere('voicemail.id = :id', {id: id})
        const result = await qb.getOneOrFail()
        return result.toInternal()
    }

    async readWhereInIds(ids: number[], sr: ServiceRequest): Promise<internal.Voicemail[]> {
        const qb = await this.createBaseQueryBuilder(sr)
        qb.andWhereInIds(ids)
        const voicemails = await qb.getMany()
        return await Promise.all(voicemails.map(async (voicemail) => voicemail.toInternal()))
    }

    async readCountOfIds(ids: number[], sr: ServiceRequest): Promise<number> {
        const qb = await this.createBaseQueryBuilder(sr)
        return await qb.andWhereInIds(ids).getCount()
    }

    async delete(ids: number[], _sr: ServiceRequest): Promise<number[]> {
        await db.kamailio.VoicemailSpool.delete(ids)
        return ids
    }

    async update(updates: Dictionary<internal.Voicemail>, sr: ServiceRequest): Promise<number[]> {
        const ids = Object.keys(updates).map(id => parseInt(id))
        this.log.debug({message: 'update voicemail by id', func: this.update.name, user: sr.user.username, ids: ids})
        for (const id of ids) {
            const update = new db.kamailio.VoicemailSpool().fromInternal(updates[id])
            Object.keys(update).map(key => {
                if (update[key] == undefined)
                    delete update[key]
            })
            await db.kamailio.VoicemailSpool.update(id, update)
        }
        return ids
    }

    async readMaxMsgnumAndCountByDir(mailboxuser: string, dir: string, _sr: ServiceRequest): Promise<{maxMsgnum: number, count: number}> {
        const qb = db.kamailio.VoicemailSpool.createQueryBuilder('voicemail')
        qb.select('MAX(voicemail.msgnum)', 'max')
        qb.addSelect('COUNT(*)', 'count')
        qb.where('voicemail.mailboxuser = :mailboxuser', {mailboxuser: mailboxuser})
        qb.andWhere('voicemail.dir = :dir', {dir: dir})
        // greetings live in the same table with msgnum -1
        qb.andWhere('voicemail.msgnum >= 0')
        qb.setFindOptions({lock: {mode: 'pessimistic_write'}})
        const result = await qb.getRawOne()
        return {
            maxMsgnum: result?.max == undefined ? -1 : +result.max,
            count: +(result?.count ?? 0),
        }
    }

    async lockMailboxesWrite(mailboxusers: string[], _sr: ServiceRequest): Promise<void> {
        const unique = [...new Set(mailboxusers)].sort()
        if (!unique.length)
            return
        const qb = db.kamailio.VoicemailUser.createQueryBuilder('mailbox')
        qb.select('mailbox.uniqueid')
        qb.where('mailbox.customer_id IN (:...mailboxusers)', {mailboxusers: unique})
        qb.orderBy('mailbox.customer_id')
        qb.setFindOptions({lock: {mode: 'pessimistic_write'}})
        await qb.getMany()
    }

    async renumberDir(mailboxuser: string, dir: string, sr: ServiceRequest): Promise<void> {
        this.log.debug({
            message: 'renumber voicemail messages of folder',
            func: this.renumberDir.name,
            user: sr.user.username,
            mailboxuser: mailboxuser,
            dir: dir,
        })
        const qb = db.kamailio.VoicemailSpool.createQueryBuilder('voicemail')
        qb.select(['voicemail.id', 'voicemail.msgnum'])
        qb.where('voicemail.mailboxuser = :mailboxuser', {mailboxuser: mailboxuser})
        qb.andWhere('voicemail.dir = :dir', {dir: dir})
        qb.orderBy('voicemail.msgnum', 'ASC')
        qb.addOrderBy('voicemail.id', 'ASC')
        const voicemails = await qb.getMany()
        for (const [msgnum, voicemail] of voicemails.entries()) {
            if (voicemail.msgnum == msgnum)
                continue
            await db.kamailio.VoicemailSpool.update(voicemail.id, {msgnum: msgnum})
        }
    }

    async readMessagesCountByUUID(uuid: string, _sr: ServiceRequest): Promise<MessagesCount> {
        const qb = db.kamailio.VoicemailSpool.createQueryBuilder('v')
        qb.select(['v.dir as dir', 'COUNT(v.dir) as dir_count'])
        qb.where('v.mailboxuser = :uuid', {uuid: uuid})
        qb.groupBy('v.dir')
        const result = await qb.getRawMany()
        const mCount = new MessagesCount()
        result.map(async (entry) => {
            const dir = entry['dir']
            const dir_count = entry['dir_count']
            if (dir.endsWith('INBOX'))
                mCount.new_messages = dir_count
            else if (dir.endsWith('Old'))
                mCount.old_messages = dir_count
        })
        return mCount
    }

    private async createBaseQueryBuilder(sr: ServiceRequest): Promise<SelectQueryBuilder<db.kamailio.VoicemailSpool>> {
        const qb = db.kamailio.VoicemailSpool.createQueryBuilder('voicemail')
        qb.leftJoinAndSelect('voicemail.billingSubscriber', 'bSubscriber')
        qb.leftJoinAndSelect('voicemail.provisioningSubscriber', 'pSubscriber')
        if (sr.user.reseller_id_required) {
            qb.innerJoin('bSubscriber.contract', 'contract')
            qb.innerJoin('contract.contact', 'contact')
            qb.andWhere('contact.reseller_id = :reseller_id', {reseller_id: sr.user.reseller_id})
        }
        return qb
    }
}
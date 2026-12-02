import {Injectable} from '@nestjs/common'
import {In, QueryDeepPartialEntity, SelectQueryBuilder} from 'typeorm'

import {SubscriberPreferenceSearchDto} from '~/api/subscribers/preferences/dto/preference-search.dto'
import {db} from '~/entities'
import {ProductClass} from '~/entities/internal/product.internal.entity'
import {VoipSubscriberStatus} from '~/entities/internal/voip-subscriber.internal.entity'
import {PreferenceScope} from '~/preferences/interfaces/preference.repository'
import {PreferenceMariadbRepository, chunks} from '~/preferences/repositories/preference.mariadb.repository'

@Injectable()
export class SubscriberPreferenceMariadbRepository extends PreferenceMariadbRepository<db.provisioning.VoipUsrPreference> {
    readonly valueMaxLength = 128
    protected readonly values = db.provisioning.VoipUsrPreference
    protected readonly blobs = db.provisioning.VoipUsrPreferenceBlob
    protected readonly ownerColumn = 'subscriber_id'
    protected readonly ownerIdColumn = 'subscriber.id'
    protected readonly storageIdColumn = 'prov.id'
    // typed wide: the effective preferences have a search DTO without the preference filters
    protected readonly search: new () => {_alias: Record<string, string | object>} = SubscriberPreferenceSearchDto

    protected async ownerQuery(scope: PreferenceScope): Promise<SelectQueryBuilder<db.billing.VoipSubscriber>> {
        const qb = db.billing.VoipSubscriber.createQueryBuilder('subscriber')
            .innerJoin('subscriber.provisioningVoipSubscriber', 'prov')
            .innerJoin('subscriber.contract', 'contract')
            .innerJoin('contract.contact', 'contact')
            .innerJoin('contract.product', 'product')
            .select([
                'subscriber.id AS owner_id',
                'prov.id AS storage_id',
                'contact.reseller_id AS reseller_id',
                'prov.profile_id AS profile_id',
            ])
            .where('subscriber.status != :terminated', {terminated: VoipSubscriberStatus.Terminated})
            .andWhere('product.class IN (:...productClasses)', {productClasses: [ProductClass.SipAccount, ProductClass.PbxAccount]})
        if (scope.resellerId != undefined)
            qb.andWhere('contact.reseller_id = :resellerId', {resellerId: scope.resellerId})
        if (scope.customerId != undefined)
            qb.andWhere('subscriber.contract_id = :customerId', {customerId: scope.customerId})
        if (scope.subscriberId != undefined)
            qb.andWhere('subscriber.id = :subscriberId', {subscriberId: scope.subscriberId})
        return Promise.resolve(qb)
    }

    // the ids of the attributes of each subscriber profile
    async readProfileAttributeIds(profileIds: number[]): Promise<Map<number, Set<number>>> {
        const attributeIds = new Map<number, Set<number>>()
        const rows = await db.provisioning.VoipSubscriberProfileAttribute.find({where: {profile_id: In(profileIds)}})
        for (const row of rows) {
            if (!attributeIds.has(row.profile_id))
                attributeIds.set(row.profile_id, new Set())
            attributeIds.get(row.profile_id).add(row.attribute_id)
        }
        return attributeIds
    }

    // the numbers (`cc ac sn`) among `numbers` that belong to a subscriber of the customer
    async readCustomerNumbers(customerId: number, numbers: string[]): Promise<Set<string>> {
        const rows = await db.billing.VoipNumber.createQueryBuilder('number')
            .innerJoin('number.subscriber', 'subscriber')
            .select('CONCAT(number.cc, number.ac, number.sn)', 'number')
            .where('subscriber.contract_id = :customerId', {customerId})
            .andWhere('subscriber.status != :terminated', {terminated: VoipSubscriberStatus.Terminated})
            .andWhere('CONCAT(number.cc, number.ac, number.sn) IN (:...numbers)', {numbers})
            .getRawMany<{number: string}>()
        return new Set(rows.map(row => row.number))
    }

    async updateVoicemailMailboxes(entries: {storageId: number, mailbox: string}[]): Promise<void> {
        const subscribers = await db.provisioning.VoipSubscriber.find({
            select: {id: true, uuid: true},
            where: {id: In(entries.map(entry => entry.storageId))},
        })
        const uuids = new Map(subscribers.map(subscriber => [subscriber.id, subscriber.uuid]))
        const mailboxes = entries
            .filter(entry => uuids.has(entry.storageId))
            .map(entry => ({uuid: uuids.get(entry.storageId), mailbox: entry.mailbox}))
        // one statement per 1000 subscribers, the mailboxes differ: SET mailbox = CASE customer_id ... END
        for (const chunk of chunks(mailboxes)) {
            const parameters: Record<string, unknown> = {}
            const cases = chunk.map(({uuid, mailbox}, index) => {
                parameters[`uuid${index}`] = uuid
                parameters[`mailbox${index}`] = mailbox
                return `WHEN :uuid${index} THEN :mailbox${index}`
            })
            await db.kamailio.VoicemailUser.createQueryBuilder()
                .update()
                .set({mailbox: () => `CASE customer_id ${cases.join(' ')} END`} as QueryDeepPartialEntity<db.kamailio.VoicemailUser>)
                .where('customer_id IN (:...uuids)', {uuids: chunk.map(({uuid}) => uuid)})
                .setParameters(parameters)
                .execute()
        }
    }
}

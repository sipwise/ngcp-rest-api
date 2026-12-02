import {ForbiddenException, Inject, Injectable} from '@nestjs/common'
import {I18nService} from 'nestjs-i18n'

import {SubscriberPreferenceMariadbRepository} from './repositories/preference.mariadb.repository'

import {PreferenceMetaService} from '~/api/preferences-meta/preference-meta.service'
import {RbacRole} from '~/config/constants.config'
import {internal} from '~/entities'
import {ErrorEntry, errorMessage} from '~/helpers/errors.helper'
import {PreferenceReference, referenceNotFoundError} from '~/helpers/preference.helper'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {
    PreferenceOwner,
    PreferenceReferenceRow,
    PreferenceScope,
    PreferenceWrite,
} from '~/preferences/interfaces/preference.repository'
import {PreferenceLevel} from '~/preferences/preference-level'
import {PreferenceService} from '~/preferences/preference.service'

const subscriberRoles: string[] = [
    RbacRole.subscriberadmin,
    RbacRole.subscriber,
]

// the voicemail mailbox follows these, readSingleValues() needs only the names
const mailboxDefinitions = ['voicemail_echo_number', 'cli']
    .map(attribute => Object.assign(new internal.PreferenceDefinition(), {attribute}))

@Injectable()
export class SubscriberPreferenceService extends PreferenceService {
    protected readonly level = PreferenceLevel.Subscriber

    constructor(
        @Inject(I18nService) i18n: I18nService,
        @Inject(PreferenceMetaService) metaService: PreferenceMetaService,
        @Inject(SubscriberPreferenceMariadbRepository) protected readonly repo: SubscriberPreferenceMariadbRepository,
    ) {
        super(i18n, metaService, repo)
    }

    protected scope(sr: ServiceRequest): PreferenceScope {
        switch (sr.user.role) {
            case RbacRole.system:
            case RbacRole.admin:
            case RbacRole.ccareadmin:
                return {}
            case RbacRole.reseller:
            case RbacRole.ccare:
                return {resellerId: sr.user.reseller_id}
            case RbacRole.subscriberadmin:
                return {customerId: sr.user.customer_id}
            case RbacRole.subscriber:
                return {subscriberId: sr.user.id}
        }
        throw new ForbiddenException(this.i18n.t('errors.PERMISSION_DENIED'))
    }

    // subscriber roles see only the attributes of the subscriber's profile, if it has one
    protected async ownerDefinitions(
        owners: PreferenceOwner[],
        definitions: internal.PreferenceDefinition[],
        sr: ServiceRequest,
    ): Promise<Map<number, internal.PreferenceDefinition[]>> {
        const profileIds = [...new Set(owners.map(owner => owner.profileId).filter(profileId => profileId != null))]
        if (!subscriberRoles.includes(sr.user.role) || !profileIds.length)
            return await super.ownerDefinitions(owners, definitions, sr)
        const attributeIds = await this.repo.readProfileAttributeIds(profileIds)
        const profileDefinitions = new Map(profileIds.map(profileId =>
            [profileId, definitions.filter(definition => attributeIds.get(profileId)?.has(definition.id))]))
        return new Map(owners.map(owner => [
            owner.id,
            owner.profileId == null ? definitions : profileDefinitions.get(owner.profileId),
        ]))
    }

    protected async checkWrites(
        writes: PreferenceWrite[],
        references: Map<PreferenceReference['target'], Map<number, PreferenceReferenceRow>>,
        sr: ServiceRequest,
        errors: ErrorEntry[],
    ): Promise<void> {
        if (!subscriberRoles.includes(sr.user.role))
            return
        this.checkSoundSets(writes, references, sr, errors)
        if (sr.user.role == RbacRole.subscriberadmin)
            await this.checkClis(writes, sr, errors)
    }

    // the voicemail mailbox is voicemail_echo_number, else cli
    protected async afterWrite(writes: PreferenceWrite[]): Promise<void> {
        const changed = writes.filter(write => write.singles.has('cli') || write.singles.has('voicemail_echo_number'))
        if (!changed.length)
            return
        const stored = await this.repo.readSingleValues(changed.map(write => write.owner), mailboxDefinitions)
        const mailboxes: {storageId: number, mailbox: string}[] = []
        for (const write of changed) {
            const values = stored.get(write.owner.id)
            const mailbox = values?.get('voicemail_echo_number') ?? values?.get('cli')
            if (mailbox)
                mailboxes.push({storageId: write.owner.storageId, mailbox})
        }
        await this.repo.updateVoicemailMailboxes(mailboxes)
    }

    // sound sets of the own customer, or of its reseller if they are exposed to customers
    private checkSoundSets(
        writes: PreferenceWrite[],
        references: Map<PreferenceReference['target'], Map<number, PreferenceReferenceRow>>,
        sr: ServiceRequest,
        errors: ErrorEntry[],
    ): void {
        for (const write of writes) {
            for (const attribute of ['sound_set', 'contract_sound_set']) {
                const value = write.singles.get(attribute)
                const set = value ? references.get('sound_set')?.get(+value) : undefined
                // unknown sets and those of another reseller are errors of the reference check already
                if (!set || set.resellerId !== write.owner.resellerId)
                    continue
                if (set.contractId === sr.user.customer_id || set.contractId == null && set.exposeToCustomer)
                    continue
                errors.push(referenceNotFoundError(attribute, value, `${this.ownerPointer(sr, write.owner.id)}/${attribute}`))
            }
        }
    }

    // a subscriberadmin sets only numbers of the own customer as cli
    private async checkClis(writes: PreferenceWrite[], sr: ServiceRequest, errors: ErrorEntry[]): Promise<void> {
        const clis = new Set(writes.map(write => write.singles.get('cli')).filter(cli => cli))
        if (!clis.size)
            return
        const customerNumbers = await this.repo.readCustomerNumbers(sr.user.customer_id, [...clis])
        for (const write of writes) {
            const cli = write.singles.get('cli')
            if (!cli || customerNumbers.has(cli))
                continue
            const error = errorMessage('PREFERENCE_CLI_NOT_OWN_NUMBER')
            errors.push({pointer: `${this.ownerPointer(sr, write.owner.id)}/cli`, code: error.errorCode, message: error.message})
        }
    }
}

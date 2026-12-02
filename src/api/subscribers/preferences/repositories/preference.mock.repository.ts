import {PreferenceReference} from '~/helpers/preference.helper'
import {PreferenceOwner, PreferenceReferenceRow} from '~/preferences/interfaces/preference.repository'
import {
    PreferenceMockBlob,
    PreferenceMockRepository,
    PreferenceMockRow,
} from '~/preferences/repositories/preference.mock.repository'

export class SubscriberPreferenceMockRepository extends PreferenceMockRepository {
    // the voicemail mailbox set by the writes, by storage id
    readonly mailboxes = new Map<number, string>()

    constructor(
        owners: PreferenceOwner[],
        rows: PreferenceMockRow[],
        blobs: PreferenceMockBlob[],
        references: Partial<Record<PreferenceReference['target'], PreferenceReferenceRow[]>>,
        private readonly profileAttributeIds: Map<number, number[]>,
        private readonly customerNumbers: Map<number, string[]>,
    ) {
        super(owners, rows, blobs, references)
    }

    async readProfileAttributeIds(profileIds: number[]): Promise<Map<number, Set<number>>> {
        return Promise.resolve(new Map(profileIds.map(profileId => [profileId, new Set(this.profileAttributeIds.get(profileId))])))
    }

    async readCustomerNumbers(customerId: number, numbers: string[]): Promise<Set<string>> {
        return Promise.resolve(new Set(numbers.filter(number => this.customerNumbers.get(customerId)?.includes(number))))
    }

    async updateVoicemailMailboxes(entries: {storageId: number, mailbox: string}[]): Promise<void> {
        for (const {storageId, mailbox} of entries)
            this.mailboxes.set(storageId, mailbox)
        return Promise.resolve()
    }
}

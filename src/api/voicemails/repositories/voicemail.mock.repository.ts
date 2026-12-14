import {VoicemailRepository} from '~/api/voicemails/interfaces/voicemail.repository'
import {internal} from '~/entities'
import {Dictionary} from '~/helpers/dictionary.helper'
import {ServiceRequest} from '~/interfaces/service-request.interface'

interface VoicemailMockDB {
    [key: number]: internal.Voicemail
}

export class VoicemailMockRepository implements VoicemailRepository {

    private readonly voicemailDB: VoicemailMockDB

    delete(_ids: number[], _sr: ServiceRequest): Promise<number[]> {
        return Promise.resolve([0])
    }

    read(_id: number, _sr: ServiceRequest): Promise<internal.Voicemail> {
        return Promise.resolve(undefined)
    }

    readAll(_sr: ServiceRequest): Promise<[internal.Voicemail[], number]> {
        return Promise.resolve([[] as internal.Voicemail[], 0])
    }

    update(_updates: Dictionary<internal.Voicemail>, _sr: ServiceRequest): Promise<number[]> {
        return Promise.resolve(undefined)
    }

    readWhereInIds(_ids: number[], _sr: ServiceRequest): Promise<internal.Voicemail[]> {
        return Promise.resolve([] as internal.Voicemail[])
    }


    readMaxMsgnumAndCountByDir(_mailboxuser: string, _dir: string, _sr: ServiceRequest): Promise<{maxMsgnum: number, count: number}> {
        return Promise.resolve({maxMsgnum: -1, count: 0})
    }

    lockMailboxesWrite(_mailboxusers: string[], _sr: ServiceRequest): Promise<void> {
        return Promise.resolve()
    }

    readMessagesCountByUUID(_mailboxuser: string, _sr: ServiceRequest): Promise<{new_messages: number, old_messages: number}> {
        return Promise.resolve({new_messages: 0, old_messages: 0})
    }

    renumberDir(_mailboxuser: string, _dir: string, _sr: ServiceRequest): Promise<void> {
        return Promise.resolve()
    }

}
import {Injectable} from '@nestjs/common'
import {SelectQueryBuilder} from 'typeorm'

import {PeeringServerPreferenceSearchDto} from '~/api/peerings/groups/servers/preferences/dto/preference-search.dto'
import {db} from '~/entities'
import {PreferenceScope} from '~/preferences/interfaces/preference.repository'
import {PreferenceMariadbRepository} from '~/preferences/repositories/preference.mariadb.repository'

@Injectable()
export class PeeringServerPreferenceMariadbRepository extends PreferenceMariadbRepository<db.provisioning.VoipPeerPreference> {
    readonly valueMaxLength = 255
    protected readonly values = db.provisioning.VoipPeerPreference
    protected readonly blobs = db.provisioning.VoipPeerPreferenceBlob
    protected readonly ownerColumn = 'peer_host_id'
    protected readonly ownerIdColumn = 'server.id'
    protected readonly storageIdColumn = 'server.id'
    protected readonly search = PeeringServerPreferenceSearchDto

    // peering servers are not bound to a reseller: no scope, the reseller of an owner is unset
    protected async ownerQuery(_scope: PreferenceScope): Promise<SelectQueryBuilder<db.provisioning.VoipPeeringServer>> {
        const qb = db.provisioning.VoipPeeringServer.createQueryBuilder('server')
            .select([
                'server.id AS owner_id',
                'server.id AS storage_id',
                'NULL AS reseller_id',
            ])
        return Promise.resolve(qb)
    }
}

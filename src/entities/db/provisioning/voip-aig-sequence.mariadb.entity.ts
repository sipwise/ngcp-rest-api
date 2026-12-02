import {BaseEntity, Entity, PrimaryGeneratedColumn} from 'typeorm'

// ids of the allowed IP groups (voip_allowed_ip_groups.group_id)
@Entity({
    name: 'voip_aig_sequence',
    database: 'provisioning',
})
export class VoipAigSequence extends BaseEntity {

    @PrimaryGeneratedColumn()
        id!: number
}

import {ApiHideProperty, ApiPropertyOptional} from '@nestjs/swagger'

export class PeeringServerPreferenceSearchDto {
    @ApiPropertyOptional({description: 'Id of the peering server'})
        server_id: number
    @ApiPropertyOptional({description: 'Peering group of the server'})
        group_id: number
    @ApiPropertyOptional({description: 'Peering servers that have this preference set themselves, by its attribute name'})
        attribute: string
    @ApiPropertyOptional({description: 'Peering servers with one of these values of the preference given by attribute'})
        value: string
    @ApiHideProperty()
        _alias = {
            server_id: 'server.id',
            group_id: 'server.group_id',
        }
}

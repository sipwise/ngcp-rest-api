import {ApiPropertyOptional} from '@nestjs/swagger'

export class TimezoneSearchDto {
    @ApiPropertyOptional({description: 'IANA name of the time zone, such as `Europe/Vienna`'})
        name: string
}

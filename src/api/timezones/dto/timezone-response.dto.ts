import {ApiProperty} from '@nestjs/swagger'
import {IsNotEmpty, IsString} from 'class-validator'

import {ResponseDto} from '~/dto/response.dto'
import {ResponseDtoOptions} from '~/types/response-dto-options'

export class TimezoneResponseDto extends ResponseDto {
    @IsString()
    @IsNotEmpty()
    @ApiProperty({description: 'IANA name of the time zone, such as `Europe/Vienna`'})
        name: string

    constructor(name: string, options?: ResponseDtoOptions) {
        super(options)
        this.name = name
    }
}

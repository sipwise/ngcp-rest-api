import {ApiProperty} from '@nestjs/swagger'
import {IsInt, IsString} from 'class-validator'

import {internal} from '~/entities'

export class PreferenceBlobResponseDto {
    @IsString()
    @ApiProperty({description: 'Content type of the blob'})
        content_type: string

    @IsInt()
    @ApiProperty({description: 'Size of the blob in bytes'})
        size: number

    @IsString()
    @ApiProperty({description: 'Content of the blob, base64 encoded'})
        data: string

    constructor(blob: internal.PreferenceBlob) {
        this.content_type = blob.contentType
        this.size = blob.size
        this.data = blob.data.toString('base64')
    }
}

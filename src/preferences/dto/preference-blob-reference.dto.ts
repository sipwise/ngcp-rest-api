import {ApiProperty} from '@nestjs/swagger'

export class PreferenceBlobReferenceDto {
    @ApiProperty({enum: ['blob'], description: 'Always `blob`'})
        type: 'blob'

    @ApiProperty({description: 'Url of the blob: `GET` returns it as JSON, or as it is with `Accept` its content type', example: '/api/v2/domains/5/preferences/@emergency_provider_info'})
        url: string

    @ApiProperty({description: 'Content type of the blob', example: 'application/xml'})
        content_type: string

    @ApiProperty({description: 'Size of the blob in bytes', example: 312})
        size: number
}

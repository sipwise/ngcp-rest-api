import {ApiProperty} from '@nestjs/swagger'
import {IsEnum, IsInt, IsString} from 'class-validator'

import {CanBeNull} from '~/decorators/can-be-null.decorator'
import {ResponseDto} from '~/dto/response.dto'
import {internal} from '~/entities'
import {InvoiceTemplateCallDirection, InvoiceTemplateCategory, InvoiceTemplateType} from '~/entities/internal/invoice-template.internal.entity'
import {ResponseDtoOptions} from '~/types/response-dto-options'

export class InvoiceTemplateResponseDto extends ResponseDto {
    @IsInt()
    @ApiProperty({description: 'Id of the invoice template'})
        id: number

    @CanBeNull()
    @IsInt()
    @ApiProperty({description: 'Reseller of the template; null for `peer` and `reseller` templates', nullable: true})
        reseller_id: number | null

    @IsString()
    @ApiProperty({description: 'Name of the invoice template'})
        name: string

    @IsEnum(InvoiceTemplateType)
    @ApiProperty({description: 'Template format', enum: InvoiceTemplateType, example: InvoiceTemplateType.SVG})
        type: InvoiceTemplateType

    @IsEnum(InvoiceTemplateCallDirection)
    @ApiProperty({description: 'Calls listed on the invoice: `in` incoming, `out` outgoing, `in_out` both', enum: InvoiceTemplateCallDirection, example: InvoiceTemplateCallDirection.Out})
        call_direction: InvoiceTemplateCallDirection

    @IsEnum(InvoiceTemplateCategory)
    @ApiProperty({description: 'Contract the invoices are for: `customer`, `did` (customer, per number), `peer` or `reseller`', enum: InvoiceTemplateCategory, example: InvoiceTemplateCategory.Customer})
        category: InvoiceTemplateCategory

    constructor(entity: internal.InvoiceTemplate, options?: ResponseDtoOptions) {
        super(options)
        if (!entity) return

        this.id = entity.id
        this.reseller_id = entity.resellerId ?? null
        this.name = entity.name
        this.type = entity.type
        this.call_direction = entity.callDirection
        this.category = entity.category
    }
}

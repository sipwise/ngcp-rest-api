import {StreamableFile} from '@nestjs/common'
import {Request, Response} from 'express'

import {internal} from '~/entities'
import {PreferenceBlobResponseDto} from '~/preferences/dto/preference-blob-response.dto'

const OCTET_STREAM = 'application/octet-stream'

/**
 * A blob preference (`GET .../preferences/@<blob>`): JSON with the base64 data, or the bytes as they are when
 * requested with `Accept: <its content type>` or `application/octet-stream` (JSON blobs only with the latter)
 */
export function preferenceBlobResponse(blob: internal.PreferenceBlob, req: Request, res: Response): PreferenceBlobResponseDto | StreamableFile {
    res.vary('Accept')
    const type = req.accepts(['application/json', blob.contentType, OCTET_STREAM])
    if (!type || type == 'application/json')
        return new PreferenceBlobResponseDto(blob)
    // sent as is, not transformed to json (see TransformInterceptor)
    res['passthrough'] = true
    return new StreamableFile(blob.data, {type: blob.contentType})
}

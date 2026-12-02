import {ArgumentMetadata, Injectable, PipeTransform} from '@nestjs/common'

import {Operation, PatchMembers, assertJsonPatch, normalisePatch} from '~/helpers/patch.helper'

/**
 * Checks that the body is a well-formed JSON Patch (400 INVALID_JSON_PATCH with pointers into the patch document)
 */
@Injectable()
export class ParsePatchPipe implements PipeTransform {
    // members allowed in addition to those of RFC 6902
    constructor(private readonly extraMembers: PatchMembers = {}) {
    }

    transform(value: unknown, _metadata: ArgumentMetadata): Operation[] {
        assertJsonPatch(value, '', this.extraMembers)
        return normalisePatch(value as Operation[])
    }
}

import {ValidationError} from 'class-validator'
import * as core from 'fast-json-patch'

import {
    ErrorEntry,
    ErrorListException,
    InvalidJsonPatchException,
    ValidationFailedException,
    errorMessage,
    escapePointerToken,
    formatValidationErrors,
    isErrorListException,
    jsonPatchException,
    mergeErrorListExceptions,
} from './errors.helper'

import {RequestDto} from '~/dto/request.dto'
import {currentRequestTimezone} from '~/helpers/date-time-input.helper'
import {renderDateTimes} from '~/helpers/date-time-renderer.helper'
import {Dictionary} from '~/helpers/dictionary.helper'
import {plainToInstanceInChunks, validateInChunks} from '~/helpers/validate.helper'

export function normalisePatch(patch: core.Operation | core.Operation[]): core.Operation[] {
    return Array.isArray(patch) ? patch : Array(patch)
}

export function applyPatch<T>(document: T, patch: core.Operation | core.Operation[], validateOperation?: | core.Validator<T> | boolean, mutateDocument?: boolean): core.PatchResult<T> {
    const patchArray = normalisePatch(patch)
    return core.applyPatch<T>(document, patchArray, validateOperation, mutateDocument)
}

export function validate<T>(sequence: core.Operation | core.Operation[], document?: T, externalValidator?: core.Validator<T>): core.JsonPatchError {
    const patchArray = normalisePatch(sequence)
    return core.validate<T>(patchArray, document, externalValidator)
}

/**
 * Members a JSON Patch operation may have besides `op` and `path`, by operation
 */
export type PatchMembers = Partial<Record<core.Operation['op'], string[]>>

// RFC 6902 section 4
const PATCH_MEMBERS: PatchMembers = {
    add: ['value'],
    remove: [],
    replace: ['value'],
    move: ['from'],
    copy: ['from'],
    test: ['value'],
}

/**
 * Throws INVALID_JSON_PATCH (400) if the patch document is not well-formed (RFC 6902) or an operation has a member
 * RFC 6902 doesn't define for it. Such members are rejected, not ignored: a client sending one (`mode`, `value` on
 * `remove`) expects a different change than the operation makes.
 * @param patch operations
 * @param base pointer of the patch document in the request body
 * @param extraMembers members allowed in addition, e.g. `value` on `remove` for preferences
 */
export function assertJsonPatch(patch: unknown, base = '', extraMembers: PatchMembers = {}): void {
    const operations: unknown[] = Array.isArray(patch) ? patch : [patch]
    const errors: ErrorListException[] = []
    operations.forEach((op, index) => {
        const err = core.validate([op as core.Operation])
        if (err)
            errors.push(jsonPatchException(err, index, base))
        const memberErrors = unknownMemberErrors(op, index, base, extraMembers)
        if (memberErrors.length)
            errors.push(new InvalidJsonPatchException(memberErrors))
    })
    if (errors.length)
        throw mergeErrorListExceptions(errors)
}

function unknownMemberErrors(op: unknown, index: number, base: string, extraMembers: PatchMembers): ErrorEntry[] {
    if (typeof op != 'object' || op == null || !('op' in op) || typeof op.op != 'string' || !Object.hasOwn(PATCH_MEMBERS, op.op))
        return []
    const name = op.op as core.Operation['op']
    const defined = ['op', 'path', ...PATCH_MEMBERS[name], ...extraMembers[name] ?? []]
    return Object.keys(op).filter(member => !defined.includes(member)).map(member => {
        const error = member == 'mode'
            ? errorMessage('JSON_PATCH_MODE_UNSUPPORTED', {path: (op as core.Operation).path})
            : errorMessage('JSON_PATCH_MEMBER_UNKNOWN', {member, op: name})
        return {pointer: `${base}/${index}/${escapePointerToken(member)}`, code: error.errorCode, message: error.message}
    })
}

// replace and remove of a missing object member (an unset optional field) pass, of a missing array element they fail
const optionalFieldValidator: core.Validator<unknown> = (operation, index, document, existingPath) => {
    if ((operation.op == 'replace' || operation.op == 'remove')
        && operation.path.split('/').length == existingPath.split('/').length + 1
        && !Array.isArray(core.getValueByPointer(document, existingPath)))
        return
    core.validator(operation, index, document, existingPath)
}

/**
 * Applies one operation. A failing one (test, unresolvable path) throws JSON_PATCH_CONFLICT (409) with a pointer
 * into the patch document.
 * @param index index of the operation in the patch document
 * @param base pointer of the patch document in the request body
 */
export function applyPatchOperation<T>(document: T, op: core.Operation, index: number, base: string): T {
    try {
        return core.applyOperation<T>(document, op, optionalFieldValidator as core.Validator<T>, true, true, index).newDocument
    } catch (err) {
        if (err instanceof core.JsonPatchError)
            throw jsonPatchException(err, index, base)
        throw err
    }
}

function applyToDocument<T>(document: T, patch: core.Operation[], base: string): T {
    patch.forEach((op, index) => {
        document = applyPatchOperation(document, op, index, base)
    })
    return document
}

// the attribute a JSON pointer starts with, `/a~1b/0` -> `a/b`
export function topLevelKey(path: string): string {
    return path?.split('/')[1]?.replace(/~1/g, '/').replace(/~0/g, '~')
}

/**
 * Validation errors of the request dto fields in `keys` that are null or missing. A field may only be
 * emptied if the request dto marks it optional.
 */
export async function validateEmptiedFields(reqDto: object, keys: string[]): Promise<ValidationError[]> {
    const errors = await validateInChunks(reqDto, {whitelist: true, forbidNonWhitelisted: true})
    return errors.filter(err => keys.includes(err.property))
}

/**
 * Applies a JSON Patch to an internal entity through its request dto.
 * 400 malformed patch, 409 patch conflicts with the entity, 422 patched fields fail the request dto validation
 * (also paths outside the request dto). Pointers start with `base` (`/<id>` in bulk PATCH).
 * The operations apply to the document with its date/time fields rendered as in a response of the request
 * (tz), so `test` values copied from a GET with the same tz match; patched values are parsed back like a body.
 */
export async function patchToEntity<T extends {id?: number}, D extends RequestDto>(oldEntity: T, patch: core.Operation[], requestDto: new(oldEntity: T) => D, base = ''): Promise<T> {
    assertJsonPatch(patch, base)
    const patchEntity = Object.assign(Object.create(oldEntity), oldEntity)
    const dto = new requestDto(patchEntity)
    const rendered = new requestDto(patchEntity)
    const timezone = currentRequestTimezone()
    if (timezone)
        await renderDateTimes(rendered, timezone)
    const document = applyToDocument(rendered, patch, base)
    // only the patched fields are validated, as a request body (nested dtos, dates)
    const keys = new Set(patch.filter(op => op.op != 'test').map(op => topLevelKey(op.path)).filter(key => key != null))
    for (const key of keys)
        dto[key] = document[key]
    const values = Object.assign(new requestDto(null), Object.fromEntries([...keys].map(key => [key, dto[key]])))
    const reqDto = await plainToInstanceInChunks(requestDto, values)
    const options = {whitelist: true, forbidNonWhitelisted: true}
    let errors = await validateInChunks(reqDto, {...options, skipMissingProperties: true})
    // emptied fields (remove, null) are skipped above; they must be optional in the request dto
    const emptied = [...keys].filter(key => dto[key] == null)
    if (emptied.length)
        errors = errors.concat(await validateEmptiedFields(reqDto, emptied))
    if (errors.length)
        throw new ValidationFailedException(formatValidationErrors(errors, base))
    for (const key of keys) {
        if (reqDto[key] !== undefined)
            dto[key] = reqDto[key]
    }
    const entity: T = Object.assign(patchEntity, dto.toInternal({id: +oldEntity.id}))
    return entity
}

/**
 * patchToEntity for a bulk PATCH; every failing item is reported (pointers `/<id>/...`)
 * @param patches operations by id
 * @param read reads the entity of an id
 * @param requestDto request dto class
 */
export async function patchManyToEntities<T extends {id?: number}, D extends RequestDto>(patches: Dictionary<core.Operation[]>, read: (id: number) => Promise<T>, requestDto: new(oldEntity: T) => D): Promise<Dictionary<T>> {
    const entities = new Dictionary<T>()
    const errors: ErrorListException[] = []
    for (const id of Object.keys(patches)) {
        try {
            entities[id] = await patchToEntity<T, D>(await read(+id), patches[id], requestDto, `/${escapePointerToken(id)}`)
        } catch (err) {
            if (!isErrorListException(err))
                throw err
            errors.push(err)
        }
    }
    if (errors.length)
        throw mergeErrorListExceptions(errors)
    return entities
}

export * from 'fast-json-patch'

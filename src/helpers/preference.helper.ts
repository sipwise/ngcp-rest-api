import {isIP} from 'node:net'

import {AppService} from '~/app.service'
import {setRuntimeLazyFields} from '~/decorators/lazy.decorator'
import {internal} from '~/entities'
import {PreferenceDataType} from '~/entities/internal/preference-definition.internal.entity'
import {PreferenceValue} from '~/entities/internal/preferences.internal.entity'
import {
    ApiErrorException,
    ErrorEntry,
    InvalidJsonPatchException,
    InvalidParameterException,
    JsonPatchConflictException,
    errorMessage,
    escapePointerToken,
} from '~/helpers/errors.helper'
import {lazyArray, lazyObject} from '~/helpers/lazy-field.helper'
import {Operation, PatchMembers, _areEquals, topLevelKey} from '~/helpers/patch.helper'
import {booleanFilterValue} from '~/helpers/query-builder.helper'
import {ErrorMessage} from '~/interfaces/error-message.interface'
import {
    PreferenceBlobWrite,
    PreferenceCondition,
    PreferenceReferenceRow,
    PreferenceWrite,
} from '~/preferences/interfaces/preference.repository'

export interface PreferenceReference {
    target: 'ncos_level' | 'ncos_set' | 'emergency_container' | 'rewrite_rule_set' | 'sound_set' | 'header_rule_set'
    // the attribute whose rows store the referenced id, if not set the preference itself stores it
    storage?: string
}

// preferences whose value is the id of another resource
export const PREFERENCE_REFERENCES: Record<string, PreferenceReference> = {
    ncos: {target: 'ncos_level', storage: 'ncos_id'},
    adm_ncos: {target: 'ncos_level', storage: 'adm_ncos_id'},
    adm_cf_ncos: {target: 'ncos_level', storage: 'adm_cf_ncos_id'},
    ncos_set: {target: 'ncos_set', storage: 'ncos_set_id'},
    adm_ncos_set: {target: 'ncos_set', storage: 'adm_ncos_set_id'},
    adm_cf_ncos_set: {target: 'ncos_set', storage: 'adm_cf_ncos_set_id'},
    emergency_mapping_container: {target: 'emergency_container', storage: 'emergency_mapping_container_id'},
    cdr_export_sclidui_rwrs: {target: 'rewrite_rule_set', storage: 'cdr_export_sclidui_rwrs_id'},
    // stored as the six dpids of the set, read back through caller_in_dpid
    rewrite_rule_set: {target: 'rewrite_rule_set', storage: 'rewrite_caller_in_dpid'},
    sound_set: {target: 'sound_set'},
    contract_sound_set: {target: 'sound_set'},
    header_rule_set: {target: 'header_rule_set'},
}

// names of the targets in errors
const REFERENCE_TARGET_NAMES: Record<PreferenceReference['target'], string> = {
    ncos_level: 'NCOS level',
    ncos_set: 'NCOS set',
    emergency_container: 'emergency container',
    rewrite_rule_set: 'rewrite rule set',
    sound_set: 'sound set',
    header_rule_set: 'header rule set',
}

// the six dpid attributes a rewrite rule set reference is stored as, with the voip_rewrite_rule_sets column of each
export const REWRITE_DPID_ATTRIBUTES: Record<string, string> = {
    rewrite_caller_in_dpid: 'caller_in_dpid',
    rewrite_callee_in_dpid: 'callee_in_dpid',
    rewrite_caller_out_dpid: 'caller_out_dpid',
    rewrite_callee_out_dpid: 'callee_out_dpid',
    rewrite_caller_lnp_dpid: 'caller_lnp_dpid',
    rewrite_callee_lnp_dpid: 'callee_lnp_dpid',
}

// the IP lists, whose entries are voip_allowed_ip_groups rows, with the attribute of the rows holding their group ids
export const IP_LIST_ATTRIBUTES: Record<string, string> = {
    allowed_ips: 'allowed_ips_grp',
    man_allowed_ips: 'man_allowed_ips_grp',
}

const CODECS = [
    'amr',
    'amr-wb',
    'celb',
    'clearmode',
    'cn',
    'dvi4',
    'g722',
    'g723',
    'g728',
    'g729',
    'gsm',
    'h261',
    'h263',
    'h263-1998',
    'h264',
    'jpeg',
    'l16',
    'mp2t',
    'mpa',
    'mpv',
    'nv',
    'opus',
    'pcma',
    'pcmu',
    'qcelp',
    'speex',
    'telephone-event',
    'vp8',
    'vp9',
]

// read-only for every role, whatever the catalogue says
export const PREFERENCE_READ_ONLY_PREFIX = 'peer_auth_'

// the values kamailio (lua-ngcp-kamailio) loads for preferences no level sets; the platform configuration overrides
// them (`preferences` in api.conf)
const PREFERENCE_RUNTIME_DEFAULTS: Record<string, string | number> = {
    sst_enable: 'yes',
    sst_expires: 300,
    sst_min_timer: 90,
    sst_max_timer: 7200,
    sst_refresh_method: 'UPDATE_FALLBACK_INVITE',
    outbound_from_user: 'npn',
    inbound_upn: 'from_user',
    inbound_npn: 'from_user',
    inbound_uprn: 'from_user',
    ip_header: 'P-NGCP-Src-Ip',
}

const BLOB_CONTENT_TYPE_MAX_LENGTH = 128
// `type` of the reference GET returns for a blob, next to `link` of the lists
const BLOB_REFERENCE = 'blob'
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/

// the JSON Patch members preferences accept beyond RFC 6902: `remove` with `value` removes these values from the
// attribute
export const PREFERENCE_PATCH_MEMBERS: PatchMembers = {
    remove: ['value'],
}

/**
 * What a preference is when no level the owner inherits from sets it: the platform's value, else false for
 * booleans (kamailio reads them as unset = false), else null (unset)
 */
export function preferenceDefaultValue(definition: internal.PreferenceDefinition): PreferenceValue | null {
    const value = AppService.config.preferences?.[definition.attribute] ?? PREFERENCE_RUNTIME_DEFAULTS[definition.attribute]
    if (value !== undefined)
        return definition.dataType == PreferenceDataType.Int ? Number(value) : String(value)
    return definition.dataType == PreferenceDataType.Boolean ? false : null
}

export function toPreferenceValue(definition: internal.PreferenceDefinition, stored: string): PreferenceValue {
    switch (definition.dataType) {
        case PreferenceDataType.Boolean:
            return stored == '1'
        case PreferenceDataType.Int:
            return Number(stored)
    }
    return stored
}

export function toStoredValue(definition: internal.PreferenceDefinition, value: PreferenceValue): string {
    if (definition.dataType == PreferenceDataType.Boolean)
        return value ? '1' : '0'
    return `${value}`
}

// an IPv4 or IPv6 address, or a network as `<address>/<prefix length>`
export function isIpNet(value: string): boolean {
    const [address, length, ...rest] = value.split('/')
    const version = isIP(address)
    if (!version || rest.length)
        return false
    if (length === undefined)
        return true
    return /^\d{1,3}$/.test(length) && +length <= (version == 4 ? 32 : 128)
}

/**
 * The condition of the `attribute` and `value` query parameters, undefined without them.
 * `value` alone is 400, an attribute not among `definitions` is 422.
 */
export function preferenceCondition(
    definitions: internal.PreferenceDefinition[],
    attribute: string | undefined,
    value: string | undefined,
): PreferenceCondition | undefined {
    if (attribute === undefined) {
        if (value === undefined)
            return undefined
        const error = errorMessage('PREFERENCE_VALUE_WITHOUT_ATTRIBUTE')
        throw new InvalidParameterException([{parameter: 'value', code: error.errorCode, message: error.message}])
    }
    const definition = definitions.find(definition => definition.attribute == attribute)
    if (!definition) {
        const error = errorMessage('PREFERENCE_UNKNOWN', {attribute})
        throw new ApiErrorException([{parameter: 'attribute', code: error.errorCode, message: error.message}])
    }
    const condition: PreferenceCondition = {definition, exact: [], like: []}
    if (value === undefined)
        return condition
    for (const entry of value.split(',').map(entry => entry.trim())) {
        if (definition.dataType == PreferenceDataType.Boolean) {
            condition.exact.push(`${booleanFilterValue('value', entry)}`)
        } else if (entry.includes('*')) {
            condition.like.push(entry.replace(/\*/g, '%'))
        } else {
            condition.exact.push(entry)
        }
    }
    return condition
}

/**
 * Copies the preferences of an owner into its response DTO and registers the lists and blobs as runtime lazy
 * fields. Blobs are never inlined: they are `{type: 'blob', url, content_type, size}`.
 */
export function assignPreferences(target: object, preferences: internal.Preferences): void {
    const lists: Record<string, unknown[]> = {}
    for (const [attribute, count] of Object.entries(preferences.lazyCounts ?? {}))
        lists[attribute] = lazyArray(preferences.lazyData?.[attribute], count)
    const blobs: Record<string, object> = {}
    for (const [attribute, blob] of Object.entries(preferences.blobs))
        blobs[attribute] = lazyObject({type: BLOB_REFERENCE, members: {content_type: blob.contentType, size: blob.size}})
    Object.assign(target, preferences.values, lists, blobs)
    setRuntimeLazyFields(target, [
        ...Object.keys(lists).map(field => ({field, isArray: true, inlinable: true})),
        ...Object.keys(blobs).map(field => ({field, isArray: false, inlinable: false})),
    ])
}

export interface PreferencesOptions {
    // the owner id member and the id it must have if it is sent
    ownerKey: string
    ownerId: number
    // pointer of the owner's preferences in the request body
    pointer: string
    // size of the value column
    maxLength: number
    // stored single values by attribute, a read-only attribute may be sent with its stored value
    stored?: Map<string, string>
}

// validated preferences in stored form: every writable attribute except those sent as link objects, which stay
// unchanged. Absent attributes are null, absent lists [].
export interface ValidatedPreferences {
    values: Map<string, string | null>
    lists: Map<string, string[]>
    blobs: Map<string, PreferenceBlobWrite | null>
    errors: ErrorEntry[]
}

/**
 * Validates the preferences of an owner sent by the client against the definitions the caller sees. All problems
 * are reported at once, one error each.
 */
export function validatePreferences(
    preferences: Record<string, unknown>,
    definitions: internal.PreferenceDefinition[],
    options: PreferencesOptions,
): ValidatedPreferences {
    const result: ValidatedPreferences = {values: new Map(), lists: new Map(), blobs: new Map(), errors: []}
    const byAttribute = new Map(definitions.map(definition => [definition.attribute, definition]))
    const unchanged = new Set<string>()
    for (const [attribute, value] of Object.entries(preferences)) {
        const pointer = `${options.pointer}/${escapePointerToken(attribute)}`
        if (attribute == options.ownerKey) {
            if (value !== options.ownerId)
                addError(result, pointer, errorMessage('PREFERENCE_OWNER_ID_MISMATCH', {field: attribute, id: options.ownerId}))
            continue
        }
        const definition = byAttribute.get(attribute)
        if (!definition) {
            addError(result, pointer, errorMessage('PREFERENCE_UNKNOWN', {attribute}))
            continue
        }
        if (isLink(value)) {
            unchanged.add(attribute)
            continue
        }
        if (definition.readOnly) {
            unchanged.add(attribute)
            if (!isStoredValue(definition, value, options))
                addError(result, pointer, errorMessage('PREFERENCE_READ_ONLY', {attribute}))
            continue
        }
        if (definition.dataType == PreferenceDataType.Blob)
            addBlob(result, definition, value, pointer)
        else if (definition.multiValue)
            addList(result, definition, value, pointer, options.maxLength)
        else
            addSingleValue(result, definition, value, pointer, options.maxLength)
    }
    for (const definition of definitions) {
        const attribute = definition.attribute
        if (attribute in preferences || unchanged.has(attribute) || definition.readOnly)
            continue
        if (definition.dataType == PreferenceDataType.Blob)
            result.blobs.set(attribute, null)
        else if (definition.multiValue)
            result.lists.set(attribute, [])
        else
            result.values.set(attribute, null)
    }
    return result
}

// a link or blob reference, as GET returns lists and blobs
function isLink(value: unknown): boolean {
    return typeof value == 'object' && value != null && 'type' in value
        && (value.type == 'link' || value.type == BLOB_REFERENCE)
}

function isStoredValue(definition: internal.PreferenceDefinition, value: unknown, options: PreferencesOptions): boolean {
    if (definition.multiValue || definition.dataType == PreferenceDataType.Blob)
        return false
    if (value === null)
        return !options.stored?.has(definition.attribute)
    return storedSingleValue(definition, value, options.maxLength) === options.stored?.get(definition.attribute)
}

function addSingleValue(
    result: ValidatedPreferences,
    definition: internal.PreferenceDefinition,
    value: unknown,
    pointer: string,
    maxLength: number,
): void {
    if (value === null) {
        result.values.set(definition.attribute, null)
        return
    }
    if (Array.isArray(value)) {
        const expected = 'a single value'
        addError(result, pointer, errorMessage('PREFERENCE_VALUE_INVALID', {attribute: definition.attribute, expected}))
        return
    }
    const stored = storedSingleValue(definition, value, maxLength)
    if (stored === undefined) {
        const expected = expectedValue(definition, maxLength)
        addError(result, pointer, errorMessage('PREFERENCE_VALUE_INVALID', {attribute: definition.attribute, expected}))
        return
    }
    result.values.set(definition.attribute, stored)
}

// the stored form of a single value, undefined if invalid
function storedSingleValue(definition: internal.PreferenceDefinition, value: unknown, maxLength: number): string | undefined {
    switch (definition.dataType) {
        case PreferenceDataType.Boolean:
            return typeof value == 'boolean' ? toStoredValue(definition, value) : undefined
        case PreferenceDataType.Int:
            return typeof value == 'number' && Number.isInteger(value) ? toStoredValue(definition, value) : undefined
        case PreferenceDataType.Enum:
            return typeof value == 'string' && enumValues(definition).includes(value) ? value : undefined
    }
    if (typeof value != 'string' || value.length > maxLength)
        return undefined
    if (definition.attribute == 'codecs_list' && !isCodecList(value))
        return undefined
    return value
}

function addBlob(result: ValidatedPreferences, definition: internal.PreferenceDefinition, value: unknown, pointer: string): void {
    if (value === null) {
        result.blobs.set(definition.attribute, null)
        return
    }
    const blob = blobWrite(value, definition.attribute, pointer, result.errors)
    if (blob)
        result.blobs.set(definition.attribute, blob)
}

/**
 * Converts a blob as the client sends it, `{content_type, data}` with base64 data. If it is invalid, the errors are
 * added and the result is undefined.
 */
export function blobWrite(value: unknown, attribute: string, pointer: string, errors: ErrorEntry[]): PreferenceBlobWrite | undefined {
    const invalid = (memberPointer: string, expected: string): undefined => {
        errors.push(errorEntry(memberPointer, errorMessage('PREFERENCE_VALUE_INVALID', {attribute, expected})))
        return undefined
    }
    if (typeof value != 'object' || value == null || Array.isArray(value)
        || Object.keys(value).some(member => member != 'content_type' && member != 'data'))
        return invalid(pointer, 'an object of content_type and data')
    const {content_type: contentType, data} = value as Record<string, unknown>
    if (typeof contentType != 'string' || !contentType.length || contentType.length > BLOB_CONTENT_TYPE_MAX_LENGTH)
        return invalid(`${pointer}/content_type`, `a content type of 1 to ${BLOB_CONTENT_TYPE_MAX_LENGTH} characters`)
    if (typeof data != 'string' || !BASE64.test(data))
        return invalid(`${pointer}/data`, 'base64 encoded data')
    return {contentType, data: Buffer.from(data, 'base64')}
}

function addList(
    result: ValidatedPreferences,
    definition: internal.PreferenceDefinition,
    value: unknown,
    pointer: string,
    maxLength: number,
): void {
    const attribute = definition.attribute
    if (!Array.isArray(value)) {
        addError(result, pointer, errorMessage('PREFERENCE_VALUE_INVALID', {attribute, expected: 'a list'}))
        return
    }
    const entries: string[] = []
    const seen = new Set<string>()
    for (let index = 0; index < value.length; index++) {
        const entry: unknown = value[index]
        const entryPointer = `${pointer}/${index}`
        if (!isListEntry(definition, entry, maxLength)) {
            const expected = expectedEntry(definition, entry, maxLength)
            addError(result, entryPointer, errorMessage('PREFERENCE_VALUE_INVALID', {attribute, expected}))
            continue
        }
        if (seen.has(entry)) {
            addError(result, entryPointer, errorMessage('PREFERENCE_VALUE_DUPLICATE', {attribute, value: entry}))
            continue
        }
        seen.add(entry)
        entries.push(entry)
    }
    result.lists.set(attribute, entries)
}

function isListEntry(definition: internal.PreferenceDefinition, entry: unknown, maxLength: number): entry is string {
    if (typeof entry != 'string' || entry.length > maxLength)
        return false
    if (definition.attribute in IP_LIST_ATTRIBUTES)
        return isIpNet(entry)
    if (definition.dataType == PreferenceDataType.Int)
        return /^-?\d+$/.test(entry)
    if (definition.dataType == PreferenceDataType.Enum)
        return enumValues(definition).includes(entry)
    return true
}

function expectedEntry(definition: internal.PreferenceDefinition, entry: unknown, maxLength: number): string {
    if (typeof entry != 'string' || entry.length > maxLength)
        return `a string of at most ${maxLength} characters`
    if (definition.attribute in IP_LIST_ATTRIBUTES)
        return 'an IP address or network'
    return expectedValue(definition, maxLength)
}

function expectedValue(definition: internal.PreferenceDefinition, maxLength: number): string {
    switch (definition.dataType) {
        case PreferenceDataType.Boolean:
            return 'true or false'
        case PreferenceDataType.Int:
            return 'an integer'
        case PreferenceDataType.Enum:
            return `one of ${enumValues(definition).join(', ')}`
    }
    if (definition.attribute == 'codecs_list')
        return 'a comma separated list of codecs without duplicates'
    return `a string of at most ${maxLength} characters`
}

// the values a client may send, the option without a value is null in the response
function enumValues(definition: internal.PreferenceDefinition): string[] {
    return (definition.enumValues ?? []).map(value => value.value).filter(value => value !== null)
}

function isCodecList(value: string): boolean {
    const codecs = value.split(',').map(codec => codec.toLowerCase())
    return codecs.every(codec => CODECS.includes(codec)) && new Set(codecs).size == codecs.length
}

function addError(result: ValidatedPreferences, pointer: string, error: ErrorMessage): void {
    result.errors.push(errorEntry(pointer, error))
}

function errorEntry(pointer: string, error: ErrorMessage): ErrorEntry {
    return {pointer, code: error.errorCode, message: error.message}
}

export function referencedIds(writes: PreferenceWrite[]): Map<PreferenceReference['target'], Set<number>> {
    const ids = new Map<PreferenceReference['target'], Set<number>>()
    for (const write of writes) {
        for (const [attribute, value] of write.singles) {
            const reference = PREFERENCE_REFERENCES[attribute]
            if (!reference || value === null)
                continue
            const targetIds = ids.get(reference.target) ?? new Set<number>()
            targetIds.add(+value)
            ids.set(reference.target, targetIds)
        }
    }
    return ids
}

/**
 * Errors of the references of a write to unknown resources or to resources of another reseller than the owner's.
 * Owners without a reseller may refer to any.
 * @param rows the referenced resources by target and id
 */
export function referenceErrors(
    write: PreferenceWrite,
    rows: Map<PreferenceReference['target'], Map<number, PreferenceReferenceRow>>,
    pointer: string,
): ErrorEntry[] {
    const errors: ErrorEntry[] = []
    for (const [attribute, value] of write.singles) {
        const reference = PREFERENCE_REFERENCES[attribute]
        if (!reference || value === null)
            continue
        const row = rows.get(reference.target)?.get(+value)
        if (row && (write.owner.resellerId === null || row.resellerId === write.owner.resellerId))
            continue
        errors.push(referenceNotFoundError(attribute, value, `${pointer}/${escapePointerToken(attribute)}`))
    }
    return errors
}

export function referenceNotFoundError(attribute: string, id: string, pointer: string): ErrorEntry {
    const target = REFERENCE_TARGET_NAMES[PREFERENCE_REFERENCES[attribute].target]
    return errorEntry(pointer, errorMessage('PREFERENCE_REFERENCE_NOT_FOUND', {target, id, attribute}))
}

export interface StoredRow {
    id: number
    value: string
}

// how the stored rows of an attribute change: rows to delete, values to insert in order, rows to update
export interface RowDiff {
    deleted: number[]
    inserted: string[]
    updated: StoredRow[]
}

/**
 * Rows (by id) of a single value: the lowest one is updated if the value differs, the others are deleted. If the
 * value is null, all of them are deleted.
 */
export function diffSingle(rows: StoredRow[], value: string | null): RowDiff {
    if (value === null)
        return {deleted: rows.map(row => row.id), inserted: [], updated: []}
    if (!rows.length)
        return {deleted: [], inserted: [value], updated: []}
    const [first, ...others] = rows
    return {
        deleted: others.map(row => row.id),
        inserted: [],
        updated: first.value === value ? [] : [{id: first.id, value}],
    }
}

/**
 * Rows (by id) of a list, kept where they can be. Rows of values no longer in the list are deleted. Of the others,
 * those matching the start of the list are kept, the rest are deleted and the remaining values inserted in order.
 * So appending and removing keep every other row, a change of order rewrites the list from its first change on.
 */
export function diffList(rows: StoredRow[], values: string[]): RowDiff {
    const wanted = new Set(values)
    const candidates = rows.filter(row => wanted.has(row.value))
    let kept = 0
    while (kept < candidates.length && kept < values.length && candidates[kept].value === values[kept])
        kept++
    const keptIds = new Set(candidates.slice(0, kept).map(row => row.id))
    return {
        deleted: rows.filter(row => !keptIds.has(row.id)).map(row => row.id),
        inserted: values.slice(kept),
        updated: [],
    }
}

/**
 * The preferences of an owner as JSON Patch operations see them: the owner id, the single values, the lists as
 * arrays (they must be loaded) and the blobs as `{content_type, size}`
 */
export function renderPreferences(preferences: internal.Preferences, ownerKey: string): Record<string, unknown> {
    const rendered: Record<string, unknown> = {[ownerKey]: preferences.id, ...preferences.values, ...preferences.lazyData}
    for (const [attribute, blob] of Object.entries(preferences.blobs))
        rendered[attribute] = {content_type: blob.contentType, size: blob.size}
    return rendered
}

/**
 * The attributes the operations touch, the first segment of `path` and `from`. Undefined if one of them is the
 * whole object.
 */
export function touchedAttributes(patch: Operation[]): Set<string> | undefined {
    const touched = new Set<string>()
    for (const op of patch) {
        for (const path of [op.path, 'from' in op ? op.from : undefined]) {
            if (path === undefined)
                continue
            if (path == '')
                return undefined
            touched.add(topLevelKey(path))
        }
    }
    return touched
}

/**
 * `remove` with `value`: removes these values (`value` or its elements) from the attribute `path` names, entries
 * of a list or a single value. A value that isn't there is a conflict (409).
 * @param index index of the operation in the patch document
 * @param base pointer of the patch document in the request body
 */
export function removePreferenceValues(
    preferences: Record<string, unknown>,
    op: Operation & {value: unknown},
    index: number,
    base: string,
): void {
    const pointer = `${base}/${index}/value`
    const segments = op.path.split('/')
    if (segments.length != 2) {
        const error = errorMessage('JSON_PATCH_MEMBER_UNKNOWN', {member: 'value', op: op.op})
        throw new InvalidJsonPatchException([errorEntry(pointer, error)])
    }
    const attribute = topLevelKey(op.path)
    const values = Array.isArray(op.value) ? op.value : [op.value]
    const errors: ErrorEntry[] = []
    for (let n = 0; n < values.length; n++) {
        const value: unknown = values[n]
        const current = preferences[attribute]
        if (Array.isArray(current)) {
            const entry = current.findIndex(item => _areEquals(item, value))
            if (entry >= 0) {
                preferences[attribute] = current.filter((_item, i) => i != entry)
                continue
            }
        } else if (current !== undefined && _areEquals(current, value)) {
            delete preferences[attribute]
            continue
        }
        const error = errorMessage('PREFERENCE_VALUE_NOT_FOUND', {value: JSON.stringify(value), attribute})
        errors.push(errorEntry(Array.isArray(op.value) ? `${pointer}/${n}` : pointer, error))
    }
    if (errors.length)
        throw new JsonPatchConflictException(errors)
}

/**
 * The values a PATCH changes, to validate like a PUT: the touched attributes whose value changed, removed ones as
 * null (lists as []). Unknown attributes are always included, so they are reported.
 * @param touched the attributes the operations touch, undefined for all
 */
export function changedValues(
    before: Record<string, unknown>,
    after: Record<string, unknown>,
    touched: Set<string> | undefined,
    definitions: internal.PreferenceDefinition[],
    ownerKey: string,
): Record<string, unknown> {
    const byAttribute = new Map(definitions.map(definition => [definition.attribute, definition]))
    const attributes = touched ?? new Set([...Object.keys(before), ...Object.keys(after)])
    const changed: Record<string, unknown> = {}
    for (const attribute of attributes) {
        const definition = byAttribute.get(attribute)
        if (definition && _areEquals(before[attribute], after[attribute]))
            continue
        if (attribute in after)
            changed[attribute] = after[attribute]
        else if (attribute != ownerKey)
            changed[attribute] = definition?.multiValue ? [] : null
    }
    return changed
}

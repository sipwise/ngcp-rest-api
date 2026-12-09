import {AppService} from '~/app.service'
import {internal} from '~/entities'
import {PreferenceDataType} from '~/entities/internal/preference-definition.internal.entity'
import {ApiErrorException, ErrorEntry, InvalidParameterException} from '~/helpers/errors.helper'
import {
    PreferencesOptions,
    blobWrite,
    diffList,
    diffSingle,
    isIpNet,
    preferenceCondition,
    preferenceDefaultValue,
    referencedIds,
    toPreferenceValue,
    toStoredValue,
    validatePreferences,
} from '~/helpers/preference.helper'

function definition(attribute: string, dataType: PreferenceDataType, fields: Partial<internal.PreferenceDefinition> = {}): internal.PreferenceDefinition {
    return Object.assign(new internal.PreferenceDefinition(), {
        id: 1,
        attribute,
        dataType,
        multiValue: false,
        readOnly: false,
        reference: false,
        ...fields,
    })
}

function enumValue(value: string | null): internal.PreferenceEnumValue {
    return Object.assign(new internal.PreferenceEnumValue(), {value})
}

const definitions = [
    definition('ignore_allowed_ips', PreferenceDataType.Boolean),
    definition('concurrent_max', PreferenceDataType.Int),
    definition('display_name', PreferenceDataType.String),
    definition('nat_sipping', PreferenceDataType.Enum, {enumValues: [enumValue(null), enumValue('yes'), enumValue('no')]}),
    definition('rerouting_codes', PreferenceDataType.Int, {multiValue: true}),
    definition('allowed_clis', PreferenceDataType.String, {multiValue: true}),
    definition('allowed_ips', PreferenceDataType.String, {multiValue: true}),
    definition('codecs_list', PreferenceDataType.String),
    definition('lock', PreferenceDataType.Enum, {readOnly: true, enumValues: [enumValue('1'), enumValue('2')]}),
]

const options: PreferencesOptions = {ownerKey: 'domain_id', ownerId: 5, pointer: '', maxLength: 128}

describe('preference.helper', () => {
    describe('preferenceDefaultValue', () => {
        const savedPreferences = AppService.config.preferences

        afterEach(() => {
            AppService.config.preferences = savedPreferences
        })

        it('is the configured value, else the built-in one, typed by the data type', () => {
            AppService.config.preferences = {sst_enable: 'no', sst_expires: '600', lbrtp_set: '51'}
            expect(preferenceDefaultValue(definition('sst_enable', PreferenceDataType.Enum))).toBe('no')
            expect(preferenceDefaultValue(definition('sst_expires', PreferenceDataType.Int))).toBe(600)
            expect(preferenceDefaultValue(definition('lbrtp_set', PreferenceDataType.Enum))).toBe('51')
            expect(preferenceDefaultValue(definition('sst_min_timer', PreferenceDataType.Int))).toBe(90)
            expect(preferenceDefaultValue(definition('outbound_from_user', PreferenceDataType.Enum))).toBe('npn')
        })

        it('is false for booleans and null for anything else without a value', () => {
            AppService.config.preferences = undefined
            expect(preferenceDefaultValue(definition('ignore_allowed_ips', PreferenceDataType.Boolean))).toBe(false)
            expect(preferenceDefaultValue(definition('concurrent_max', PreferenceDataType.Int))).toBeNull()
            expect(preferenceDefaultValue(definition('display_name', PreferenceDataType.String))).toBeNull()
            expect(preferenceDefaultValue(definition('lbrtp_set', PreferenceDataType.Enum))).toBeNull()
            expect(preferenceDefaultValue(definition('sst_enable', PreferenceDataType.Enum))).toBe('yes')
        })
    })

    describe('toPreferenceValue / toStoredValue', () => {
        it('converts by data type', () => {
            const [boolean, int, string, enumDefinition] = definitions
            expect(toPreferenceValue(boolean, '1')).toBe(true)
            expect(toPreferenceValue(boolean, '0')).toBe(false)
            expect(toPreferenceValue(int, '42')).toBe(42)
            expect(toPreferenceValue(string, 'Alice')).toBe('Alice')
            expect(toPreferenceValue(enumDefinition, 'yes')).toBe('yes')
            expect(toStoredValue(boolean, true)).toBe('1')
            expect(toStoredValue(boolean, false)).toBe('0')
            expect(toStoredValue(int, 42)).toBe('42')
            expect(toStoredValue(string, 'Alice')).toBe('Alice')
        })
    })

    describe('isIpNet', () => {
        it('accepts addresses and networks', () => {
            expect(isIpNet('10.0.0.1')).toBe(true)
            expect(isIpNet('10.0.0.0/8')).toBe(true)
            expect(isIpNet('::1/128')).toBe(true)
            expect(isIpNet('10.0.0.0/33')).toBe(false)
            expect(isIpNet('10.0.0.0/8/1')).toBe(false)
            expect(isIpNet('abc')).toBe(false)
        })
    })

    describe('validatePreferences', () => {
        it('returns the stored values, absent attributes removed', () => {
            const result = validatePreferences({
                domain_id: 5,
                ignore_allowed_ips: true,
                concurrent_max: 3,
                display_name: null,
                nat_sipping: 'yes',
                allowed_clis: ['1', '2'],
                allowed_ips: ['10.0.0.0/8', '::1'],
                codecs_list: 'PCMA,pcmu',
                rerouting_codes: {type: 'link', url: '/api/domains/5/preferences/@rerouting_codes', total_count: 3},
            }, definitions, options)
            expect(result.errors).toEqual([])
            expect(Object.fromEntries(result.values)).toEqual({
                ignore_allowed_ips: '1',
                concurrent_max: '3',
                display_name: null,
                nat_sipping: 'yes',
                codecs_list: 'PCMA,pcmu',
            })
            expect(Object.fromEntries(result.lists)).toEqual({allowed_clis: ['1', '2'], allowed_ips: ['10.0.0.0/8', '::1']})
        })

        it('removes every writable attribute of empty preferences', () => {
            const result = validatePreferences({}, definitions, options)
            expect(result.values.get('display_name')).toBeNull()
            expect(result.lists.get('rerouting_codes')).toEqual([])
            expect(result.values.has('lock')).toBe(false)
        })

        it('reports every problem with its pointer', () => {
            const result = validatePreferences({
                domain_id: 6,
                zzz: 1,
                ignore_allowed_ips: 1,
                concurrent_max: '3',
                display_name: 'x'.repeat(129),
                nat_sipping: 'maybe',
                allowed_clis: '1',
                rerouting_codes: ['1', 'a', 2, '1'],
                allowed_ips: ['10.0.0.0/33'],
                codecs_list: 'pcma,zzz',
                lock: '2',
            }, definitions, {...options, pointer: '/5', stored: new Map([['lock', '1']])})
            expect(result.errors.map(error => [error.pointer, error.code, error.message])).toEqual([
                ['/5/domain_id', 'PREFERENCE_OWNER_ID_MISMATCH', 'domain_id must be 5, the id the preferences are written to'],
                ['/5/zzz', 'PREFERENCE_UNKNOWN', 'Unknown preference zzz'],
                ['/5/ignore_allowed_ips', 'PREFERENCE_VALUE_INVALID', 'Invalid value for ignore_allowed_ips, expected true or false'],
                ['/5/concurrent_max', 'PREFERENCE_VALUE_INVALID', 'Invalid value for concurrent_max, expected an integer'],
                ['/5/display_name', 'PREFERENCE_VALUE_INVALID', 'Invalid value for display_name, expected a string of at most 128 characters'],
                ['/5/nat_sipping', 'PREFERENCE_VALUE_INVALID', 'Invalid value for nat_sipping, expected one of yes, no'],
                ['/5/allowed_clis', 'PREFERENCE_VALUE_INVALID', 'Invalid value for allowed_clis, expected a list'],
                ['/5/rerouting_codes/1', 'PREFERENCE_VALUE_INVALID', 'Invalid value for rerouting_codes, expected an integer'],
                ['/5/rerouting_codes/2', 'PREFERENCE_VALUE_INVALID', 'Invalid value for rerouting_codes, expected a string of at most 128 characters'],
                ['/5/rerouting_codes/3', 'PREFERENCE_VALUE_DUPLICATE', 'Value 1 is in rerouting_codes more than once'],
                ['/5/allowed_ips/0', 'PREFERENCE_VALUE_INVALID', 'Invalid value for allowed_ips, expected an IP address or network'],
                ['/5/codecs_list', 'PREFERENCE_VALUE_INVALID', 'Invalid value for codecs_list, expected a comma separated list of codecs without duplicates'],
                ['/5/lock', 'PREFERENCE_READ_ONLY', 'Preference lock is read-only'],
            ])
        })

        it('takes a read-only attribute with its stored value', () => {
            const result = validatePreferences({lock: '1'}, definitions, {...options, stored: new Map([['lock', '1']])})
            expect(result.errors).toEqual([])
            expect(result.values.has('lock')).toBe(false)
            expect(validatePreferences({lock: null}, definitions, options).errors).toEqual([])
        })

        it('rejects null and scalars on lists, lists on single values', () => {
            const result = validatePreferences({allowed_clis: null, display_name: ['a']}, definitions, options)
            expect(result.errors.map(error => [error.pointer, error.message])).toEqual([
                ['/allowed_clis', 'Invalid value for allowed_clis, expected a list'],
                ['/display_name', 'Invalid value for display_name, expected a single value'],
            ])
        })

        it('rejects duplicate codecs', () => {
            const result = validatePreferences({codecs_list: 'PCMA,pcma'}, definitions, options)
            expect(result.errors.map(error => error.pointer)).toEqual(['/codecs_list'])
        })
    })

    describe('preferenceCondition', () => {
        it('is undefined without parameters', () => {
            expect(preferenceCondition(definitions, undefined, undefined)).toBeUndefined()
        })

        it('needs attribute for value', () => {
            expect(() => preferenceCondition(definitions, undefined, 'x')).toThrow(InvalidParameterException)
        })

        it('rejects an unknown attribute', () => {
            expect(() => preferenceCondition(definitions, 'zzz', undefined)).toThrow(ApiErrorException)
        })

        it('splits exact values and patterns', () => {
            expect(preferenceCondition(definitions, 'allowed_ips', '10.0.0.*, ::1')).toMatchObject({
                definition: {attribute: 'allowed_ips'},
                exact: ['::1'],
                like: ['10.0.0.%'],
            })
            expect(preferenceCondition(definitions, 'display_name', undefined)).toMatchObject({exact: [], like: []})
        })

        it('takes booleans as true and false', () => {
            expect(preferenceCondition(definitions, 'ignore_allowed_ips', 'true,0').exact).toEqual(['1', '0'])
            expect(() => preferenceCondition(definitions, 'ignore_allowed_ips', 'yes')).toThrow(InvalidParameterException)
            try {
                preferenceCondition(definitions, 'ignore_allowed_ips', 'yes')
            } catch (err) {
                expect((err as InvalidParameterException).getResponse()).toMatchObject({
                    errors: [{parameter: 'value', code: 'INVALID_BOOLEAN'}],
                })
            }
        })
    })

    describe('diffSingle', () => {
        const rows = [{id: 1, value: 'a'}, {id: 2, value: 'b'}]

        it('updates the lowest row and deletes the others', () => {
            expect(diffSingle(rows, 'c')).toEqual({deleted: [2], inserted: [], updated: [{id: 1, value: 'c'}]})
            expect(diffSingle(rows, 'a')).toEqual({deleted: [2], inserted: [], updated: []})
            expect(diffSingle([{id: 1, value: 'a'}], 'a')).toEqual({deleted: [], inserted: [], updated: []})
        })

        it('inserts a new value and deletes for null', () => {
            expect(diffSingle([], 'a')).toEqual({deleted: [], inserted: ['a'], updated: []})
            expect(diffSingle(rows, null)).toEqual({deleted: [1, 2], inserted: [], updated: []})
        })
    })

    describe('diffList', () => {
        const rows = ['a', 'b', 'c', 'd'].map((value, index) => ({id: index + 1, value}))

        it('keeps every row when appending', () => {
            expect(diffList(rows, ['a', 'b', 'c', 'd', 'e'])).toEqual({deleted: [], inserted: ['e'], updated: []})
            expect(diffList(rows, ['a', 'b', 'c', 'd'])).toEqual({deleted: [], inserted: [], updated: []})
        })

        it('deletes only the removed rows', () => {
            expect(diffList(rows, ['a', 'c', 'd'])).toEqual({deleted: [2], inserted: [], updated: []})
            expect(diffList(rows, [])).toEqual({deleted: [1, 2, 3, 4], inserted: [], updated: []})
        })

        it('rewrites from the first change of order', () => {
            expect(diffList(rows, ['x', 'a', 'b', 'c', 'd'])).toEqual({deleted: [1, 2, 3, 4], inserted: ['x', 'a', 'b', 'c', 'd'], updated: []})
            expect(diffList(rows, ['a', 'b', 'd', 'c'])).toEqual({deleted: [3, 4], inserted: ['d', 'c'], updated: []})
        })

        it('deletes duplicate rows beyond the list', () => {
            const duplicates = [{id: 1, value: 'a'}, {id: 2, value: 'a'}, {id: 3, value: 'b'}]
            expect(diffList(duplicates, ['a', 'b'])).toEqual({deleted: [2, 3], inserted: ['b'], updated: []})
        })
    })

    describe('blobWrite', () => {
        it('decodes the data', () => {
            const errors: ErrorEntry[] = []
            const blob = blobWrite({content_type: 'application/xml', data: Buffer.from('<a/>').toString('base64')}, 'info', '/info', errors)
            expect(blob).toEqual({contentType: 'application/xml', data: Buffer.from('<a/>')})
            expect(errors).toEqual([])
        })

        it('points invalid members', () => {
            const errors: ErrorEntry[] = []
            expect(blobWrite({content_type: 'text/plain'}, 'info', '/info', errors)).toBeUndefined()
            expect(blobWrite({content_type: 'text/plain', data: 'a b'}, 'info', '/info', errors)).toBeUndefined()
            expect(blobWrite({content_type: '', data: ''}, 'info', '/info', errors)).toBeUndefined()
            expect(blobWrite({content_type: 'text/plain', data: '', size: 0}, 'info', '/info', errors)).toBeUndefined()
            expect(blobWrite('text', 'info', '/info', errors)).toBeUndefined()
            expect(errors.map(error => [error.pointer, error.code])).toEqual([
                ['/info/data', 'PREFERENCE_VALUE_INVALID'],
                ['/info/data', 'PREFERENCE_VALUE_INVALID'],
                ['/info/content_type', 'PREFERENCE_VALUE_INVALID'],
                ['/info', 'PREFERENCE_VALUE_INVALID'],
                ['/info', 'PREFERENCE_VALUE_INVALID'],
            ])
        })

        it('keeps a blob sent as its reference or as link and removes one sent as null', () => {
            const blob = definition('info', PreferenceDataType.Blob)
            const reference = {type: 'blob', url: '', content_type: 'text/plain', size: 3}
            expect(validatePreferences({info: reference}, [blob], options).blobs.size).toEqual(0)
            const kept = validatePreferences({info: {type: 'link', url: '', total_count: 1}}, [blob], options)
            expect(kept.blobs.size).toEqual(0)
            expect(validatePreferences({info: null}, [blob], options).blobs).toEqual(new Map([['info', null]]))
            expect(validatePreferences({}, [blob], options).blobs).toEqual(new Map([['info', null]]))
        })
    })

    describe('referencedIds', () => {
        it('collects the referenced ids by target', () => {
            const owner = {id: 1, storageId: 1, resellerId: 1}
            const ids = referencedIds([
                {owner, singles: new Map([['ncos', '3'], ['adm_ncos', '4'], ['rewrite_rule_set', '5'], ['display_name', '6']]), lists: new Map(), blobs: new Map()},
                {owner, singles: new Map([['ncos', '3'], ['ncos_set', null]]), lists: new Map(), blobs: new Map()},
            ])
            expect(ids).toEqual(new Map([['ncos_level', new Set([3, 4])], ['rewrite_rule_set', new Set([5])]]))
        })
    })
})

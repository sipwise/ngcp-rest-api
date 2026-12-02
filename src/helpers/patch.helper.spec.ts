import {
    ErrorListException,
    InvalidJsonPatchException,
    JsonPatchConflictException,
} from '~/helpers/errors.helper'
import {Operation, applyPatchOperation, assertJsonPatch} from '~/helpers/patch.helper'

function thrown(fn: () => unknown): ErrorListException {
    try {
        fn()
    } catch (err) {
        return err as ErrorListException
    }
    throw new Error('nothing thrown')
}

describe('patch.helper', () => {
    describe('assertJsonPatch', () => {
        it('accepts the members RFC 6902 defines', () => {
            expect(() => assertJsonPatch([
                {op: 'add', path: '/a', value: 1},
                {op: 'remove', path: '/a'},
                {op: 'replace', path: '/a', value: 1},
                {op: 'move', path: '/a', from: '/b'},
                {op: 'copy', path: '/a', from: '/b'},
                {op: 'test', path: '/a', value: 1},
            ])).not.toThrow()
        })

        it('rejects undefined members per operation with pointers', () => {
            const err = thrown(() => assertJsonPatch([
                {op: 'remove', path: '/a', value: 1},
                {op: 'replace', path: '/a', value: 1, from: '/b'},
                {op: 'move', path: '/a', from: '/b', value: 1},
                {op: 'test', path: '/a', value: 1, 'x/y': 2},
            ]))
            expect(err).toBeInstanceOf(InvalidJsonPatchException)
            expect(err.errorList).toEqual([
                {pointer: '/0/value', code: 'JSON_PATCH_MEMBER_UNKNOWN', message: 'Member value is not defined for the remove operation'},
                {pointer: '/1/from', code: 'JSON_PATCH_MEMBER_UNKNOWN', message: 'Member from is not defined for the replace operation'},
                {pointer: '/2/value', code: 'JSON_PATCH_MEMBER_UNKNOWN', message: 'Member value is not defined for the move operation'},
                {pointer: '/3/x~1y', code: 'JSON_PATCH_MEMBER_UNKNOWN', message: 'Member x/y is not defined for the test operation'},
            ])
        })

        it('points mode to add with /-', () => {
            const err = thrown(() => assertJsonPatch({op: 'add', path: '/list', value: ['1'], mode: 'append'}, '/5'))
            expect(err.errorList).toEqual([{
                pointer: '/5/0/mode',
                code: 'JSON_PATCH_MODE_UNSUPPORTED',
                message: 'Member mode is not supported, append to a list with add and the path /list/-',
            }])
        })

        it('allows extra members', () => {
            expect(() => assertJsonPatch([{op: 'remove', path: '/a', value: 1}], '', {remove: ['value']})).not.toThrow()
            const err = thrown(() => assertJsonPatch([{op: 'add', path: '/a', value: 1, mode: 'append'}], '', {remove: ['value']}))
            expect(err.errorList.map(entry => entry.code)).toEqual(['JSON_PATCH_MODE_UNSUPPORTED'])
        })

        it('reports malformed operations and undefined members at once, in operation order', () => {
            const err = thrown(() => assertJsonPatch([
                {op: 'remove', path: '/a', value: 1},
                {op: 'add', path: 'a'},
            ]))
            expect(err.errorList.map(entry => [entry.pointer, entry.code])).toEqual([
                ['/0/value', 'JSON_PATCH_MEMBER_UNKNOWN'],
                ['/1/path', 'OPERATION_PATH_INVALID'],
            ])
        })
    })

    describe('applyPatchOperation', () => {
        it('applies one operation', () => {
            expect(applyPatchOperation({a: [1]}, {op: 'add', path: '/a/-', value: 2}, 0, '')).toEqual({a: [1, 2]})
        })

        it('replaces and removes an unset field', () => {
            expect(applyPatchOperation<object>({}, {op: 'replace', path: '/a', value: 1}, 0, '')).toEqual({a: 1})
            expect(applyPatchOperation<object>({}, {op: 'remove', path: '/a'}, 0, '')).toEqual({})
        })

        it('returns a conflict with a pointer into the patch document', () => {
            const failing: [object, Operation, string][] = [
                [{a: 1}, {op: 'test', path: '/a', value: 2}, '/7/3/value'],
                [{a: [1]}, {op: 'remove', path: '/a/4'}, '/7/3/path'],
                [{a: [1]}, {op: 'replace', path: '/a/4', value: 1}, '/7/3/path'],
            ]
            for (const [document, op, pointer] of failing) {
                const err = thrown(() => applyPatchOperation(document, op, 3, '/7'))
                expect(err).toBeInstanceOf(JsonPatchConflictException)
                expect(err.errorList[0].pointer).toEqual(pointer)
            }
        })
    })
})

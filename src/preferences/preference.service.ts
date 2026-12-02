import {NotFoundException} from '@nestjs/common'
import {I18nService} from 'nestjs-i18n'

import {PreferenceMetaService} from '~/api/preferences-meta/preference-meta.service'
import {internal} from '~/entities'
import {PreferenceDataType} from '~/entities/internal/preference-definition.internal.entity'
import {Dictionary} from '~/helpers/dictionary.helper'
import {
    ApiErrorException,
    ErrorEntry,
    ErrorListException,
    errorMessage,
    isErrorListException,
    mergeErrorListExceptions,
    throwMissingIds,
} from '~/helpers/errors.helper'
import {applyRuntimeLazyFields, checkRuntimeInline, readLazyField} from '~/helpers/lazy-field.helper'
import {Operation, applyPatchOperation, deepClone} from '~/helpers/patch.helper'
import {
    PreferenceReference,
    changedValues,
    preferenceCondition,
    referenceErrors,
    referencedIds,
    removePreferenceValues,
    renderPreferences,
    toPreferenceValue,
    touchedAttributes,
    validatePreferences,
} from '~/helpers/preference.helper'
import {forEachYield, mapYield} from '~/helpers/yield.helper'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {
    PreferenceCondition,
    PreferenceOwner,
    PreferenceReferenceRow,
    PreferenceRepository,
    PreferenceScope,
    PreferenceWrite,
} from '~/preferences/interfaces/preference.repository'
import {PREFERENCE_LEVEL_OWNER_KEYS, PreferenceOwnerLevel} from '~/preferences/preference-level'

/**
 * Reads and writes the preferences of the owners of one level. A level supplies the level, its repository and the scope
 * of each role.
 */
export abstract class PreferenceService {
    protected abstract readonly level: PreferenceOwnerLevel

    constructor(
        protected readonly i18n: I18nService,
        protected readonly metaService: PreferenceMetaService,
        protected readonly repo: PreferenceRepository,
    ) {
    }

    // the owners the caller's role may see, throws 403 for roles without access
    protected abstract scope(sr: ServiceRequest): PreferenceScope

    async readAll(sr: ServiceRequest): Promise<[internal.Preferences[], number]> {
        const definitions = await this.metaService.readLevelDefinitions(this.level, sr)
        checkRuntimeInline(sr.req, this.listDefinitions(definitions).map(definition => definition.attribute))
        const condition = this.queryCondition(sr, definitions)
        const [owners, totalCount] = await this.repo.readOwners(this.scope(sr), sr, condition)
        return [await this.readPreferences(owners, definitions, sr), totalCount]
    }

    async read(ownerId: number, sr: ServiceRequest): Promise<internal.Preferences> {
        const definitions = await this.metaService.readLevelDefinitions(this.level, sr)
        checkRuntimeInline(sr.req, this.listDefinitions(definitions).map(definition => definition.attribute))
        const [preferences] = await this.readPreferences([await this.readOwner(ownerId, sr)], definitions, sr)
        return preferences
    }

    /**
     * `<item>/@<attribute>`: a page of a list attribute, or a blob with its data. Other attributes and unset blobs
     * are 404.
     */
    async readField(
        ownerId: number,
        field: string,
        sr: ServiceRequest,
        toResponse: (preferences: internal.Preferences) => object,
    ): Promise<[unknown[], number] | internal.PreferenceBlob> {
        const definitions = await this.metaService.readLevelDefinitions(this.level, sr)
        const definition = definitions.find(definition => definition.attribute == field
            && (definition.multiValue || definition.dataType == PreferenceDataType.Blob))
        if (!definition)
            throw new NotFoundException()
        const owner = await this.readOwner(ownerId, sr)
        const ownerDefinitions = await this.ownerDefinitions([owner], definitions, sr)
        if (!ownerDefinitions.get(owner.id).includes(definition))
            throw new NotFoundException()
        if (definition.dataType == PreferenceDataType.Blob) {
            const blob = await this.repo.readBlob(owner, definition)
            if (!blob)
                throw new NotFoundException()
            return blob
        }
        const preferences = new internal.Preferences()
        preferences.id = owner.id
        return await readLazyField(preferences, field, this.repo.listSources([owner], [definition]), sr, toResponse)
    }

    /**
     * PUT: replaces the writable preferences the caller sees of each owner. Returns the owner ids.
     */
    async update(bodies: Dictionary<unknown>, sr: ServiceRequest): Promise<number[]> {
        const ids = Object.keys(bodies).map(Number)
        const owners = await this.readWriteOwners(ids, sr)
        const definitions = await this.metaService.readLevelDefinitions(this.level, sr)
        const ownerDefinitions = await this.ownerDefinitions(owners, definitions, sr)
        const stored = await this.repo.readSingleValues(owners, this.singleDefinitions(definitions))
        const errors: ErrorEntry[] = []
        const writes = await mapYield(owners, owner => {
            const body = bodies[owner.id]
            const pointer = this.ownerPointer(sr, owner.id)
            if (typeof body != 'object' || body == null || Array.isArray(body)) {
                const error = errorMessage('PREFERENCES_INVALID')
                errors.push({pointer, code: error.errorCode, message: error.message})
                return undefined
            }
            const preferences = body as Record<string, unknown>
            return this.validateWrite(owner, preferences, ownerDefinitions.get(owner.id), stored.get(owner.id), sr, errors)
        })
        await this.write(writes, errors, sr)
        return ids
    }

    /**
     * PATCH: applies the JSON Patch of each owner to its preferences as GET returns them, then validates the changed
     * preferences like a PUT and writes them. Returns the owner ids.
     */
    async adjust(patches: Dictionary<Operation[]>, sr: ServiceRequest): Promise<number[]> {
        const ids = Object.keys(patches).map(Number)
        const owners = await this.readWriteOwners(ids, sr)
        const definitions = await this.metaService.readLevelDefinitions(this.level, sr)
        const ownerDefinitions = await this.ownerDefinitions(owners, definitions, sr)
        const ownerKey = PREFERENCE_LEVEL_OWNER_KEYS[this.level]
        const touched = new Map(owners.map(owner => [owner.id, touchedAttributes(patches[owner.id])]))
        const lists = this.listDefinitions(definitions).filter(definition =>
            [...touched.values()].some(attributes => !attributes || attributes.has(definition.attribute)))
        const stored = await this.repo.readSingleValues(owners, this.singleDefinitions(definitions))
        const current = await this.toPreferences(owners, definitions, ownerDefinitions, stored)
        // without a request the touched lists are loaded whole, not paged
        await applyRuntimeLazyFields(current, this.repo.listSources(owners, lists))
        await this.dropHiddenLists(current, ownerDefinitions)
        const patchErrors: ErrorListException[] = []
        const errors: ErrorEntry[] = []
        const writes = await mapYield(owners, (owner, index) => {
            const pointer = this.ownerPointer(sr, owner.id)
            const before = renderPreferences(current[index], ownerKey)
            let after: unknown
            try {
                after = this.applyPreferencePatch(deepClone(before), patches[owner.id], pointer)
            } catch (err) {
                if (!isErrorListException(err))
                    throw err
                patchErrors.push(err)
                return undefined
            }
            if (typeof after != 'object' || after == null || Array.isArray(after)) {
                const error = errorMessage('PREFERENCES_INVALID')
                errors.push({pointer, code: error.errorCode, message: error.message})
                return undefined
            }
            const changed = changedValues(before, after as Record<string, unknown>, touched.get(owner.id),
                ownerDefinitions.get(owner.id), ownerKey)
            const write = this.validateWrite(owner, changed, ownerDefinitions.get(owner.id), stored.get(owner.id), sr, errors)
            // validated like a PUT, the write would remove every attribute missing in `changed`
            for (const attributes of [write.singles, write.lists, write.blobs]) {
                for (const attribute of attributes.keys()) {
                    if (!(attribute in changed))
                        attributes.delete(attribute)
                }
            }
            return write
        })
        if (patchErrors.length)
            throw mergeErrorListExceptions(patchErrors)
        await this.write(writes, errors, sr)
        return ids
    }

    // the definitions each owner shows, by owner id: all definitions of the level unless a level restricts them
    protected async ownerDefinitions(
        owners: PreferenceOwner[],
        definitions: internal.PreferenceDefinition[],
        _sr: ServiceRequest,
    ): Promise<Map<number, internal.PreferenceDefinition[]>> {
        return Promise.resolve(new Map(owners.map(owner => [owner.id, definitions])))
    }

    // role checks of a level on the validated writes, their errors are added to `errors`
    protected async checkWrites(
        _writes: PreferenceWrite[],
        _references: Map<PreferenceReference['target'], Map<number, PreferenceReferenceRow>>,
        _sr: ServiceRequest,
        _errors: ErrorEntry[],
    ): Promise<void> {
        return Promise.resolve()
    }

    protected async afterWrite(_writes: PreferenceWrite[]): Promise<void> {
        return Promise.resolve()
    }

    // `attribute` and `value` filter on the preference rows, not on the owners: they are removed from the
    // query and returned as a condition
    protected queryCondition(sr: ServiceRequest, definitions: internal.PreferenceDefinition[]): PreferenceCondition | undefined {
        const attribute = sr.query.attribute == undefined ? undefined : `${sr.query.attribute}`
        const value = sr.query.value == undefined ? undefined : `${sr.query.value}`
        delete sr.query.attribute
        delete sr.query.value
        return preferenceCondition(definitions, attribute, value)
    }

    private async readPreferences(
        owners: PreferenceOwner[],
        definitions: internal.PreferenceDefinition[],
        sr: ServiceRequest,
    ): Promise<internal.Preferences[]> {
        const ownerDefinitions = await this.ownerDefinitions(owners, definitions, sr)
        const stored = await this.repo.readSingleValues(owners, this.singleDefinitions(definitions))
        const result = await this.toPreferences(owners, definitions, ownerDefinitions, stored)
        await applyRuntimeLazyFields(result, this.repo.listSources(owners, this.listDefinitions(definitions)), sr)
        await this.dropHiddenLists(result, ownerDefinitions)
        return result
    }

    private async toPreferences(
        owners: PreferenceOwner[],
        definitions: internal.PreferenceDefinition[],
        ownerDefinitions: Map<number, internal.PreferenceDefinition[]>,
        stored: Map<number, Map<string, string>>,
    ): Promise<internal.Preferences[]> {
        const blobDefinitions = definitions.filter(definition => definition.dataType == PreferenceDataType.Blob)
        const blobs = await this.repo.readBlobs(owners, blobDefinitions)
        const byAttribute = new Map(definitions.map(definition => [definition.attribute, definition]))
        const ownerAttributes = this.ownerAttributes(ownerDefinitions)
        return await mapYield(owners, owner => {
            const attributes = ownerAttributes.get(owner.id)
            const preferences = new internal.Preferences()
            preferences.id = owner.id
            for (const [attribute, value] of stored.get(owner.id) ?? []) {
                if (attributes.has(attribute))
                    preferences.values[attribute] = toPreferenceValue(byAttribute.get(attribute), value)
            }
            for (const [attribute, blob] of blobs.get(owner.id) ?? []) {
                if (attributes.has(attribute))
                    preferences.blobs[attribute] = blob
            }
            return preferences
        })
    }

    private async readOwner(ownerId: number, sr: ServiceRequest): Promise<PreferenceOwner> {
        const [owner] = await this.repo.readOwnersByIds([ownerId], this.scope(sr))
        if (!owner)
            throw new NotFoundException(this.i18n.t('errors.ENTRY_NOT_FOUND'))
        return owner
    }

    // an unknown owner is 404 on single routes, 422 per id on bulk routes
    private async readWriteOwners(ids: number[], sr: ServiceRequest): Promise<PreferenceOwner[]> {
        if (this.isSingleOwnerRequest(sr))
            return [await this.readOwner(ids[0], sr)]
        const owners = await this.repo.readOwnersByIds(ids, this.scope(sr))
        throwMissingIds(sr, ids, owners.map(owner => owner.id), this.i18n.t('errors.ENTRY_NOT_FOUND'))
        return owners
    }

    private validateWrite(
        owner: PreferenceOwner,
        preferences: Record<string, unknown>,
        definitions: internal.PreferenceDefinition[],
        stored: Map<string, string> | undefined,
        sr: ServiceRequest,
        errors: ErrorEntry[],
    ): PreferenceWrite {
        const result = validatePreferences(preferences, definitions, {
            ownerKey: PREFERENCE_LEVEL_OWNER_KEYS[this.level],
            ownerId: owner.id,
            pointer: this.ownerPointer(sr, owner.id),
            maxLength: this.repo.valueMaxLength,
            stored,
        })
        errors.push(...result.errors)
        return {owner, singles: result.values, lists: result.lists, blobs: result.blobs}
    }

    // checks the references of the valid writes, then writes them if there are no errors at all
    private async write(writes: (PreferenceWrite | undefined)[], errors: ErrorEntry[], sr: ServiceRequest): Promise<void> {
        const valid = writes.filter(write => write)
        const rows = new Map<PreferenceReference['target'], Map<number, PreferenceReferenceRow>>()
        for (const [target, ids] of referencedIds(valid))
            rows.set(target, new Map((await this.repo.readReferences(target, [...ids])).map(row => [row.id, row])))
        await forEachYield(valid, write => {
            errors.push(...referenceErrors(write, rows, this.ownerPointer(sr, write.owner.id)))
        })
        await this.checkWrites(valid, rows, sr, errors)
        // sorted by pointer: the errors of each owner together, whichever check found them
        if (errors.length)
            throw new ApiErrorException(errors.sort((a, b) => a.pointer.localeCompare(b.pointer, undefined, {numeric: true})))
        await this.repo.write(valid)
        await this.afterWrite(valid)
    }

    private singleDefinitions(definitions: internal.PreferenceDefinition[]): internal.PreferenceDefinition[] {
        return definitions.filter(definition => !definition.multiValue && definition.dataType != PreferenceDataType.Blob)
    }

    private listDefinitions(definitions: internal.PreferenceDefinition[]): internal.PreferenceDefinition[] {
        return definitions.filter(definition => definition.multiValue)
    }

    // the attributes each owner shows, by owner id. Owners with the same definitions share one set.
    private ownerAttributes(ownerDefinitions: Map<number, internal.PreferenceDefinition[]>): Map<number, Set<string>> {
        const sets = new Map<internal.PreferenceDefinition[], Set<string>>()
        const result = new Map<number, Set<string>>()
        for (const [ownerId, definitions] of ownerDefinitions) {
            if (!sets.has(definitions))
                sets.set(definitions, new Set(definitions.map(definition => definition.attribute)))
            result.set(ownerId, sets.get(definitions))
        }
        return result
    }

    // the lists are counted for all definitions of the level in one query, each owner drops those it doesn't show
    private async dropHiddenLists(
        items: internal.Preferences[],
        ownerDefinitions: Map<number, internal.PreferenceDefinition[]>,
    ): Promise<void> {
        const ownerAttributes = this.ownerAttributes(ownerDefinitions)
        await forEachYield(items, preferences => {
            const attributes = ownerAttributes.get(preferences.id)
            for (const attribute of Object.keys(preferences.lazyCounts ?? {})) {
                if (!attributes.has(attribute)) {
                    delete preferences.lazyCounts[attribute]
                    delete preferences.lazyData?.[attribute]
                }
            }
        })
    }

    // single routes name the owner in the path (`:domainId/preferences`), bulk routes key the body by owner id
    private isSingleOwnerRequest(sr: ServiceRequest): boolean {
        return Object.keys(sr.params ?? {}).length > 0
    }

    // pointer of an owner's preferences in the request body
    protected ownerPointer(sr: ServiceRequest, ownerId: number): string {
        return this.isSingleOwnerRequest(sr) ? '' : `/${ownerId}`
    }

    // `remove` with `value` removes these values from the attribute, the other operations are plain JSON Patch
    private applyPreferencePatch(preferences: Record<string, unknown>, patch: Operation[], base: string): unknown {
        let result: unknown = preferences
        patch.forEach((op, index) => {
            if (op.op == 'remove' && 'value' in op)
                removePreferenceValues(result as Record<string, unknown>, op as Operation & {value: unknown}, index, base)
            else
                result = applyPatchOperation(result, op, index, base)
        })
        return result
    }
}

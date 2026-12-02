import {
    BaseEntity,
    Brackets,
    In,
    QueryDeepPartialEntity,
    SelectQueryBuilder,
} from 'typeorm'

import {db, internal} from '~/entities'
import {
    IP_LIST_ATTRIBUTES,
    PREFERENCE_REFERENCES,
    PreferenceReference,
    REWRITE_DPID_ATTRIBUTES,
    RowDiff,
    StoredRow,
    diffList,
    diffSingle,
} from '~/helpers/preference.helper'
import {addTiebreakerOrder, configureQueryBuilder, sqlFieldSource} from '~/helpers/query-builder.helper'
import {SearchLogic} from '~/helpers/search-logic.helper'
import {forEachYield} from '~/helpers/yield.helper'
import {LazyFieldSource, LazyFieldSources} from '~/interfaces/lazy-field-source.interface'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {PreferenceIpNetSearchDto, PreferenceValueSearchDto} from '~/preferences/dto/preference-value-search.dto'
import {
    PreferenceBlobWrite,
    PreferenceCondition,
    PreferenceOwner,
    PreferenceReferenceRow,
    PreferenceRepository,
    PreferenceScope,
    PreferenceWrite,
} from '~/preferences/interfaces/preference.repository'
import {MariaDbRepository} from '~/repositories/mariadb.repository'

/**
 * A row of a preference value table (voip_dom_preferences, ...)
 */
export interface PreferenceValueRow extends BaseEntity {
    id: number
    attribute_id: number
    value: string
}

/**
 * A row of a preference blob table (voip_dom_preferences_blob, ...)
 */
export interface PreferenceBlobRow extends BaseEntity {
    id: number
    preference_id: number
    content_type: string
    value?: Buffer
}

// rows per statement, keeps the statements well below max_allowed_packet
const CHUNK_SIZE = 1000

// read directly, not through the other modules: the check is scoped by the owner's reseller, not by the caller's
// role, and is one query per target
const REFERENCE_TABLES: Record<PreferenceReference['target'], typeof BaseEntity> = {
    ncos_level: db.billing.NCOSLevel,
    ncos_set: db.billing.NCOSSet,
    emergency_container: db.provisioning.EmergencyContainer,
    rewrite_rule_set: db.provisioning.VoipRewriteRuleSet,
    sound_set: db.provisioning.VoipSoundSet,
    header_rule_set: db.provisioning.VoipHeaderRuleSet,
}

interface RawOwner {
    owner_id: number
    storage_id: number
    reseller_id: number | null
    profile_id?: number | null
}

export interface RawValue {
    storage_id: number
    attribute: string
    value: string
}

export interface RawCount {
    storage_id: number
    attribute: string
    count: string
}

interface RawBlob {
    storage_id: number
    attribute: string
    content_type: string
    size: string | null
    value?: Buffer | null
}

interface RawReference {
    id: number
    reseller_id: number | null
    contract_id?: number | null
    expose_to_customer?: number
}

interface NewRow {
    storageId: number
    attributeId: number
    value: string
}

/**
 * What a write changes, built from the stored rows: the rows and IP group entries to delete, update and insert, the
 * IP groups to create with their `_grp` row and entries, and the blobs to store in new or kept preference rows
 */
interface WritePlan {
    deletedRows: number[]
    updatedRows: StoredRow[]
    insertedRows: NewRow[]
    deletedEntries: number[]
    insertedEntries: {groupId: number, ipnet: string}[]
    newGroups: {storageId: number, attributeId: number, entries: string[]}[]
    newBlobs: {row: NewRow, blob: PreferenceBlobWrite}[]
    keptBlobs: {preferenceId: number, blob: PreferenceBlobWrite}[]
}

function rowKey(storageId: number, attributeId: number): string {
    return `${storageId}:${attributeId}`
}

export function chunks<T>(items: T[]): T[][] {
    const result: T[][] = []
    for (let i = 0; i < items.length; i += CHUNK_SIZE)
        result.push(items.slice(i, i + CHUNK_SIZE))
    return result
}

// the attributes whose rows store the values the writes set
function storageAttributes(writes: PreferenceWrite[]): Set<string> {
    const names = new Set<string>()
    for (const write of writes) {
        for (const attribute of write.singles.keys()) {
            const storage = PREFERENCE_REFERENCES[attribute]?.storage
            if (REWRITE_DPID_ATTRIBUTES[storage]) {
                for (const name of Object.keys(REWRITE_DPID_ATTRIBUTES))
                    names.add(name)
            } else {
                names.add(storage ?? attribute)
            }
        }
        for (const attribute of write.lists.keys())
            names.add(IP_LIST_ATTRIBUTES[attribute] ?? attribute)
        for (const attribute of write.blobs.keys())
            names.add(attribute)
    }
    return names
}

function valueRow<V extends PreferenceValueRow>(values: new () => V, ownerColumn: string, row: NewRow): V {
    return Object.assign(new values(), {[ownerColumn]: row.storageId, attribute_id: row.attributeId, value: row.value})
}

// the IP groups of the IP lists the writes set, from their stored `_grp` rows
function ipGroupIds(writes: PreferenceWrite[], attributeIds: Map<string, number>, rows: Map<string, StoredRow[]>): number[] {
    const groupIds = new Set<number>()
    for (const write of writes) {
        for (const attribute of write.lists.keys()) {
            const groupAttribute = IP_LIST_ATTRIBUTES[attribute]
            if (!groupAttribute)
                continue
            for (const row of rows.get(rowKey(write.owner.storageId, attributeIds.get(groupAttribute))) ?? []) {
                if (isGroupId(row.value))
                    groupIds.add(+row.value)
            }
        }
    }
    return [...groupIds]
}

// the value of a `_grp` row is the group id
function isGroupId(value: string): boolean {
    return /^\d+$/.test(value)
}

function addRowDiff(plan: WritePlan, storageId: number, attributeId: number, diff: RowDiff): void {
    plan.deletedRows.push(...diff.deleted)
    plan.updatedRows.push(...diff.updated)
    plan.insertedRows.push(...diff.inserted.map(value => ({storageId, attributeId, value})))
}

/**
 * Adds the changes of one write to the plan
 * @param attributeIds ids of the stored attributes by name
 * @param rows the stored rows by rowKey()
 * @param ruleSets the rewrite rule sets the writes refer to, by id
 * @param entries the entries of the stored IP groups, by group id
 */
function planWrite(
    plan: WritePlan,
    write: PreferenceWrite,
    attributeIds: Map<string, number>,
    rows: Map<string, StoredRow[]>,
    ruleSets: Map<number, db.provisioning.VoipRewriteRuleSet>,
    entries: Map<number, StoredRow[]>,
): void {
    const storageId = write.owner.storageId
    const attributeId = (attribute: string): number => {
        const id = attributeIds.get(attribute)
        if (id === undefined)
            throw new Error(`preference attribute ${attribute} not found`)
        return id
    }
    const stored = (attribute: string): StoredRow[] => rows.get(rowKey(storageId, attributeId(attribute))) ?? []
    for (const [attribute, value] of write.singles) {
        const storage = PREFERENCE_REFERENCES[attribute]?.storage ?? attribute
        if (!REWRITE_DPID_ATTRIBUTES[storage]) {
            addRowDiff(plan, storageId, attributeId(storage), diffSingle(stored(storage), value))
            continue
        }
        // a rewrite rule set is stored as its six dpids
        for (const [dpidAttribute, column] of Object.entries(REWRITE_DPID_ATTRIBUTES)) {
            const dpid = value === null ? null : `${ruleSets.get(+value)[column]}`
            addRowDiff(plan, storageId, attributeId(dpidAttribute), diffSingle(stored(dpidAttribute), dpid))
        }
    }
    for (const [attribute, values] of write.lists) {
        const groupAttribute = IP_LIST_ATTRIBUTES[attribute]
        if (groupAttribute)
            planIpList(plan, storageId, attributeId(groupAttribute), stored(groupAttribute), entries, values)
        else
            addRowDiff(plan, storageId, attributeId(attribute), diffList(stored(attribute), values))
    }
    for (const [attribute, blob] of write.blobs) {
        const [kept, ...others] = stored(attribute)
        plan.deletedRows.push(...others.map(row => row.id))
        if (!blob) {
            if (kept)
                plan.deletedRows.push(kept.id)
        } else if (kept) {
            plan.keptBlobs.push({preferenceId: kept.id, blob})
        } else {
            plan.newBlobs.push({row: {storageId, attributeId: attributeId(attribute), value: '0'}, blob})
        }
    }
}

/**
 * The entries of all groups of an IP list are diffed as one list. New entries go into the group of the last kept
 * entry, else into the first group, else into a new group. A group left without entries is deleted with its `_grp`
 * row.
 * @param groupRows the `_grp` rows of the attribute
 */
function planIpList(
    plan: WritePlan,
    storageId: number,
    groupAttributeId: number,
    groupRows: StoredRow[],
    entries: Map<number, StoredRow[]>,
    values: string[],
): void {
    const groups = groupRows.filter(row => isGroupId(row.value)).map(row => ({row, groupId: +row.value}))
    const listed: StoredRow[] = []
    const groupOf = new Map<number, number>()
    for (const group of groups) {
        for (const entry of entries.get(group.groupId) ?? []) {
            listed.push(entry)
            groupOf.set(entry.id, group.groupId)
        }
    }
    const diff = diffList(listed, values)
    plan.deletedEntries.push(...diff.deleted)
    const deleted = new Set(diff.deleted)
    const kept = listed.filter(entry => !deleted.has(entry.id))
    const used = new Set(kept.map(entry => groupOf.get(entry.id)))
    if (diff.inserted.length) {
        const target = kept.length ? groupOf.get(kept[kept.length - 1].id) : groups[0]?.groupId
        if (target === undefined) {
            plan.newGroups.push({storageId, attributeId: groupAttributeId, entries: diff.inserted})
        } else {
            plan.insertedEntries.push(...diff.inserted.map(ipnet => ({groupId: target, ipnet})))
            used.add(target)
        }
    }
    for (const group of groups) {
        if (!used.has(group.groupId))
            plan.deletedRows.push(group.row.id)
    }
}

function toOwner(row: RawOwner): PreferenceOwner {
    const owner: PreferenceOwner = {
        id: +row.owner_id,
        storageId: +row.storage_id,
        resellerId: row.reseller_id == null ? null : +row.reseller_id,
    }
    if (row.profile_id !== undefined)
        owner.profileId = row.profile_id == null ? null : +row.profile_id
    return owner
}

// the attribute whose rows store the value of the preference
function storageAttribute(definition: internal.PreferenceDefinition): string {
    return PREFERENCE_REFERENCES[definition.attribute]?.storage ?? definition.attribute
}

function toBlob(row: RawBlob): internal.PreferenceBlob {
    const blob = new internal.PreferenceBlob()
    blob.contentType = row.content_type
    blob.size = row.size == null ? 0 : +row.size
    if (row.value !== undefined)
        blob.data = row.value ?? Buffer.alloc(0)
    return blob
}

// re-keys a map by storage id by the owner ids
function keyByOwnerId<T>(byStorageId: Map<number, T>, owners: PreferenceOwner[]): Map<number, T> {
    const result = new Map<number, T>()
    for (const owner of owners) {
        if (byStorageId.has(owner.storageId))
            result.set(owner.id, byStorageId.get(owner.storageId))
    }
    return result
}

/**
 * The preference values of the owners of one level. A level supplies its value table and the query of its owners
 * in scope. Owner ids are the ids of the API, the rows are keyed by the storage ids of the owners.
 */
export abstract class PreferenceMariadbRepository<V extends PreferenceValueRow>
    extends MariaDbRepository implements PreferenceRepository {
    abstract readonly valueMaxLength: number
    // the level's value table and its column of the storage id
    protected abstract readonly values: (new () => V) & typeof BaseEntity
    protected abstract readonly ownerColumn: string
    // null if the level has no blobs
    protected abstract readonly blobs: ((new () => PreferenceBlobRow) & typeof BaseEntity) | null
    // the columns of ownerQuery() holding the owner id and the storage id
    protected abstract readonly ownerIdColumn: string
    protected abstract readonly storageIdColumn: string
    protected abstract readonly search: new () => {_alias: Record<string, string | object>}
    // an SQL condition on the columns of the value table, only the rows it matches belong to the level
    protected readonly rowCondition?: string

    // selects owner_id, storage_id and reseller_id of the owners in scope, with the aliases of the search DTO
    protected abstract ownerQuery(scope: PreferenceScope): Promise<SelectQueryBuilder<BaseEntity>>

    async readOwners(scope: PreferenceScope, sr: ServiceRequest, condition?: PreferenceCondition): Promise<[PreferenceOwner[], number]> {
        const qb = await this.ownerQuery(scope)
        const searchDto = new this.search()
        configureQueryBuilder(qb, sr.query, new SearchLogic(sr, Object.keys(searchDto), undefined, searchDto._alias))
        if (condition)
            await this.addCondition(qb, condition)
        // one row per owner
        const {count} = await qb.clone().select('COUNT(*)', 'count').orderBy().limit().offset().getRawOne()
        addTiebreakerOrder(qb, [this.ownerIdColumn])
        const rows = await qb.getRawMany<RawOwner>()
        return [rows.map(toOwner), +count]
    }

    async readOwnersByIds(ids: number[], scope: PreferenceScope): Promise<PreferenceOwner[]> {
        if (!ids.length)
            return []
        const qb = await this.ownerQuery(scope)
        qb.andWhere(`${this.ownerIdColumn} IN (:...ids)`, {ids})
        qb.orderBy(this.ownerIdColumn)
        return (await qb.getRawMany<RawOwner>()).map(toOwner)
    }

    async readSingleValues(
        owners: PreferenceOwner[],
        definitions: internal.PreferenceDefinition[],
    ): Promise<Map<number, Map<string, string>>> {
        const values = new Map<number, Map<string, string>>()
        if (!owners.length || !definitions.length)
            return values
        const attributeByStorage = new Map(definitions.map(definition => [storageAttribute(definition), definition.attribute]))
        const rows = await this.readValueRows(owners.map(owner => owner.storageId), [...attributeByStorage.keys()])
        const ruleSetIds = await this.readRuleSetIds(rows)
        const byStorageId = new Map<number, Map<string, string>>()
        await forEachYield(rows, row => {
            const attribute = attributeByStorage.get(row.attribute)
            const value = row.attribute in REWRITE_DPID_ATTRIBUTES
                ? ruleSetIds.get(row.attribute)?.get(row.value)
                : row.value
            const ownerValues = byStorageId.get(+row.storage_id) ?? new Map<string, string>()
            // a list changed to a single value may have several rows: the lowest id wins
            if (value !== undefined && !ownerValues.has(attribute))
                ownerValues.set(attribute, value)
            byStorageId.set(+row.storage_id, ownerValues)
        })
        return keyByOwnerId(byStorageId, owners)
    }

    // the source of one list, by storage id. listSources() wraps it and counts all lists at once. A property
    // for the same reason as listSources. The entries of IP lists are voip_allowed_ip_groups rows.
    protected readonly listSource = (definition: internal.PreferenceDefinition): Omit<LazyFieldSource, 'count'> =>
        definition.attribute in IP_LIST_ATTRIBUTES
            ? sqlFieldSource({
                property: definition.attribute,
                rows: ids => this.ipNetRows(definition, ids),
                itemId: `grp.${this.ownerColumn}`,
                search: PreferenceIpNetSearchDto,
                toInternal: rows => rows.map(row => row.ipnet),
            })
            : sqlFieldSource({
                property: definition.attribute,
                rows: ids => this.listRows(definition, ids),
                itemId: `entry.${this.ownerColumn}`,
                search: PreferenceValueSearchDto,
                toInternal: rows => rows.map(row => row.value),
            })

    // a property, not a method: MariaDbRepository makes every method async, and the service needs the sources at once
    readonly listSources = (owners: PreferenceOwner[], definitions: internal.PreferenceDefinition[]): LazyFieldSources => {
        const storageIds = new Map(owners.map(owner => [owner.id, owner.storageId]))
        let counts: Promise<Map<string, Map<number, number>>> | undefined
        const sources: LazyFieldSources = {}
        for (const definition of definitions) {
            const source = this.listSource(definition)
            sources[definition.attribute] = {
                ...source,
                count: async (): Promise<Map<number, number>> => {
                    counts ??= this.countLists(owners, definitions)
                    return (await counts).get(definition.attribute) ?? new Map()
                },
                load: async (ids: number[]): Promise<Map<number, unknown[]>> =>
                    keyByOwnerId(await source.load(ids.map(id => storageIds.get(id))), owners),
                page: async (id: number, sr: ServiceRequest): Promise<[unknown[], number]> =>
                    await source.page(storageIds.get(id), sr),
            }
        }
        return sources
    }

    async readBlobs(
        owners: PreferenceOwner[],
        definitions: internal.PreferenceDefinition[],
    ): Promise<Map<number, Map<string, internal.PreferenceBlob>>> {
        const blobs = new Map<number, Map<string, internal.PreferenceBlob>>()
        if (!owners.length || !definitions.length)
            return blobs
        const rows = await (await this.blobRows(owners, definitions))
            .addSelect('LENGTH(blob.value)', 'size')
            .getRawMany<RawBlob>()
        const byStorageId = new Map<number, Map<string, internal.PreferenceBlob>>()
        await forEachYield(rows, row => {
            const ownerBlobs = byStorageId.get(+row.storage_id) ?? new Map<string, internal.PreferenceBlob>()
            if (!ownerBlobs.has(row.attribute))
                ownerBlobs.set(row.attribute, toBlob(row))
            byStorageId.set(+row.storage_id, ownerBlobs)
        })
        return keyByOwnerId(byStorageId, owners)
    }

    async readBlob(owner: PreferenceOwner, definition: internal.PreferenceDefinition): Promise<internal.PreferenceBlob | undefined> {
        const row = await (await this.blobRows([owner], [definition]))
            .addSelect(['LENGTH(blob.value) AS size', 'blob.value AS value'])
            .limit(1)
            .getRawOne<RawBlob>()
        return row ? toBlob(row) : undefined
    }

    async readReferences(target: PreferenceReference['target'], ids: number[]): Promise<PreferenceReferenceRow[]> {
        if (!ids.length)
            return []
        const qb = REFERENCE_TABLES[target].createQueryBuilder('target')
            .select(['target.id AS id', 'target.reseller_id AS reseller_id'])
            .where('target.id IN (:...ids)', {ids})
        if (target == 'sound_set')
            qb.addSelect(['target.contract_id AS contract_id', 'target.expose_to_customer AS expose_to_customer'])
        const rows = await qb.getRawMany<RawReference>()
        return rows.map(row => {
            const reference: PreferenceReferenceRow = {id: +row.id, resellerId: row.reseller_id == null ? null : +row.reseller_id}
            if (target == 'sound_set') {
                reference.contractId = row.contract_id == null ? null : +row.contract_id
                reference.exposeToCustomer = !!+row.expose_to_customer
            }
            return reference
        })
    }

    async write(writes: PreferenceWrite[]): Promise<void> {
        if (!writes.length)
            return
        const attributeIds = await this.attributeIds([...storageAttributes(writes)])
        const rows = await this.storedRows(writes, [...attributeIds.values()])
        const ruleSets = await this.readRuleSets(writes)
        const entries = await this.ipEntries(ipGroupIds(writes, attributeIds, rows))
        const plan: WritePlan = {
            deletedRows: [],
            updatedRows: [],
            insertedRows: [],
            deletedEntries: [],
            insertedEntries: [],
            newGroups: [],
            newBlobs: [],
            keptBlobs: [],
        }
        await forEachYield(writes, write => planWrite(plan, write, attributeIds, rows, ruleSets, entries))
        await this.createGroups(plan)
        for (const ids of chunks(plan.deletedRows))
            await this.values.delete(ids)
        for (const ids of chunks(plan.deletedEntries))
            await db.provisioning.VoipAllowedIpGroup.delete(ids)
        for (const updates of chunks(plan.updatedRows))
            await this.updateValues(updates)
        for (const inserts of chunks(plan.insertedRows))
            await this.values.insert(inserts.map(row => valueRow(this.values, this.ownerColumn, row)))
        for (const inserts of chunks(plan.insertedEntries))
            await db.provisioning.VoipAllowedIpGroup.insert(inserts.map(entry => ({group_id: entry.groupId, ipnet: entry.ipnet})))
        await this.writeBlobs(plan)
    }

    // the rows of the attributes `names`, in id order
    protected async readValueRows(storageIds: number[], names: string[]): Promise<RawValue[]> {
        const qb = this.values.createQueryBuilder('entry')
            .innerJoin(db.provisioning.VoipPreference, 'attribute', 'attribute.id = entry.attribute_id')
            .select([
                `entry.${this.ownerColumn} AS storage_id`,
                'attribute.attribute AS attribute',
                'entry.value AS value',
            ])
            .where(`entry.${this.ownerColumn} IN (:...storageIds)`, {storageIds})
            .andWhere('attribute.attribute IN (:...names)', {names})
            .orderBy('entry.id')
        if (this.rowCondition)
            qb.andWhere(this.rowCondition)
        return await qb.getRawMany<RawValue>()
    }

    private async blobRows(owners: PreferenceOwner[], definitions: internal.PreferenceDefinition[]): Promise<SelectQueryBuilder<V>> {
        if (!this.blobs)
            throw new Error('the preferences of this level have no blobs')
        const qb = this.values.createQueryBuilder<V>('entry')
            .innerJoin(db.provisioning.VoipPreference, 'attribute', 'attribute.id = entry.attribute_id')
            .innerJoin(this.blobs, 'blob', 'blob.preference_id = entry.id')
            .select([
                `entry.${this.ownerColumn} AS storage_id`,
                'attribute.attribute AS attribute',
                'blob.content_type AS content_type',
            ])
            .where(`entry.${this.ownerColumn} IN (:...storageIds)`, {storageIds: owners.map(owner => owner.storageId)})
            .andWhere('attribute.attribute IN (:...names)', {names: definitions.map(definition => definition.attribute)})
            .orderBy('entry.id')
        if (this.rowCondition)
            qb.andWhere(this.rowCondition)
        return Promise.resolve(qb)
    }

    private async attributeIds(names: string[]): Promise<Map<string, number>> {
        if (!names.length)
            return new Map()
        const rows = await db.provisioning.VoipPreference.find({select: {id: true, attribute: true}, where: {attribute: In(names)}})
        return new Map(rows.map(row => [row.attribute, row.id]))
    }

    // the rows of the attributes for the owners of the writes, in id order, by rowKey()
    private async storedRows(writes: PreferenceWrite[], attributeIds: number[]): Promise<Map<string, StoredRow[]>> {
        const rows: Map<string, StoredRow[]> = new Map()
        if (!attributeIds.length)
            return rows
        const qb = this.values.createQueryBuilder('entry')
            .select([
                `entry.${this.ownerColumn} AS storage_id`,
                'entry.attribute_id AS attribute_id',
                'entry.id AS id',
                'entry.value AS value',
            ])
            .where(`entry.${this.ownerColumn} IN (:...storageIds)`, {storageIds: writes.map(write => write.owner.storageId)})
            .andWhere('entry.attribute_id IN (:...attributeIds)', {attributeIds})
            .orderBy('entry.id')
        if (this.rowCondition)
            qb.andWhere(this.rowCondition)
        const raw = await qb.getRawMany<{storage_id: number, attribute_id: number, id: number, value: string}>()
        await forEachYield(raw, row => {
            const key = rowKey(+row.storage_id, +row.attribute_id)
            if (!rows.has(key))
                rows.set(key, [])
            rows.get(key).push({id: +row.id, value: row.value})
        })
        return rows
    }

    private async readRuleSets(writes: PreferenceWrite[]): Promise<Map<number, db.provisioning.VoipRewriteRuleSet>> {
        const ids = new Set<number>()
        for (const write of writes) {
            for (const [attribute, value] of write.singles) {
                if (value !== null && REWRITE_DPID_ATTRIBUTES[PREFERENCE_REFERENCES[attribute]?.storage])
                    ids.add(+value)
            }
        }
        if (!ids.size)
            return new Map()
        const sets = await db.provisioning.VoipRewriteRuleSet.findBy({id: In([...ids])})
        return new Map(sets.map(set => [set.id, set]))
    }

    // by group id, in id order
    private async ipEntries(groupIds: number[]): Promise<Map<number, StoredRow[]>> {
        const entries = new Map<number, StoredRow[]>()
        if (!groupIds.length)
            return entries
        const rows = await db.provisioning.VoipAllowedIpGroup.find({where: {group_id: In(groupIds)}, order: {id: 'ASC'}})
        await forEachYield(rows, row => {
            if (!entries.has(row.group_id))
                entries.set(row.group_id, [])
            entries.get(row.group_id).push({id: row.id, value: row.ipnet})
        })
        return entries
    }

    // new IP groups take their ids from voip_aig_sequence
    private async createGroups(plan: WritePlan): Promise<void> {
        for (const groups of chunks(plan.newGroups)) {
            const result = await db.provisioning.VoipAigSequence.insert(groups.map(() => ({})))
            groups.forEach((group, index) => {
                const groupId: number = result.identifiers[index].id
                plan.insertedRows.push({storageId: group.storageId, attributeId: group.attributeId, value: `${groupId}`})
                plan.insertedEntries.push(...group.entries.map(ipnet => ({groupId, ipnet})))
            })
        }
    }

    // different values in one statement: SET value = CASE id WHEN ... END
    private async updateValues(rows: StoredRow[]): Promise<void> {
        const parameters: Record<string, unknown> = {}
        const cases = rows.map((row, index) => {
            parameters[`id${index}`] = row.id
            parameters[`value${index}`] = row.value
            return `WHEN :id${index} THEN :value${index}`
        })
        await this.values.createQueryBuilder()
            .update()
            .set({value: () => `CASE id ${cases.join(' ')} END`} as QueryDeepPartialEntity<V>)
            .where('id IN (:...ids)', {ids: rows.map(row => row.id)})
            .setParameters(parameters)
            .execute()
    }

    // blobs are few and large: one statement per blob, new ones get their preference row (value 0) first
    private async writeBlobs(plan: WritePlan): Promise<void> {
        const blobs = [...plan.keptBlobs]
        for (const inserts of chunks(plan.newBlobs)) {
            const result = await this.values.insert(inserts.map(insert => valueRow(this.values, this.ownerColumn, insert.row)))
            inserts.forEach((insert, index) => blobs.push({preferenceId: result.identifiers[index].id, blob: insert.blob}))
        }
        for (const {preferenceId, blob} of blobs) {
            const values = {content_type: blob.contentType, value: blob.data}
            const result = await this.blobs.update<PreferenceBlobRow>({preference_id: preferenceId}, values)
            if (!result.affected)
                await this.blobs.insert<PreferenceBlobRow>({preference_id: preferenceId, ...values})
        }
    }

    private async listRows(definition: internal.PreferenceDefinition, storageIds: number[]): Promise<SelectQueryBuilder<V>> {
        const qb = this.values.createQueryBuilder<V>('entry')
            .where(`entry.${this.ownerColumn} IN (:...storageIds)`, {storageIds})
            .andWhere('entry.attribute_id = :attributeId', {attributeId: definition.id})
            .orderBy('entry.id')
        if (this.rowCondition)
            qb.andWhere(this.rowCondition)
        return Promise.resolve(qb)
    }

    // the entries of all groups of the attribute, ordered by group row, then entry
    private async ipNetRows(
        definition: internal.PreferenceDefinition,
        storageIds: number[],
    ): Promise<SelectQueryBuilder<db.provisioning.VoipAllowedIpGroup>> {
        const qb = db.provisioning.VoipAllowedIpGroup.createQueryBuilder('entry')
            .innerJoin(this.values, 'grp', 'grp.value = entry.group_id')
            .innerJoin(db.provisioning.VoipPreference, 'attribute', 'attribute.id = grp.attribute_id')
            .where(`grp.${this.ownerColumn} IN (:...storageIds)`, {storageIds})
            .andWhere('attribute.attribute = :groupAttribute', {groupAttribute: IP_LIST_ATTRIBUTES[definition.attribute]})
            .orderBy('grp.id')
            .addOrderBy('entry.id')
        if (this.rowCondition)
            qb.andWhere(this.rowCondition)
        return Promise.resolve(qb)
    }

    // the number of entries by attribute and owner id: one grouped count of the plain lists, one of the IP lists
    protected async countLists(
        owners: PreferenceOwner[],
        definitions: internal.PreferenceDefinition[],
    ): Promise<Map<string, Map<number, number>>> {
        const counts: Map<string, Map<number, number>> = new Map()
        if (!owners.length)
            return counts
        const storageIds = owners.map(owner => owner.storageId)
        const attributes = definitions.map(definition => definition.attribute)
        const plain = attributes.filter(attribute => !(attribute in IP_LIST_ATTRIBUTES))
        const ipLists = attributes.filter(attribute => attribute in IP_LIST_ATTRIBUTES)
        const rows: RawCount[] = []
        if (plain.length)
            rows.push(...await this.countPlainRows(storageIds, plain))
        if (ipLists.length) {
            const groupAttributes = new Map(ipLists.map(attribute => [IP_LIST_ATTRIBUTES[attribute], attribute]))
            const ipRows = await this.countIpRows(storageIds, [...groupAttributes.keys()])
            rows.push(...ipRows.map(row => ({...row, attribute: groupAttributes.get(row.attribute)})))
        }
        const ownerIds = new Map(owners.map(owner => [owner.storageId, owner.id]))
        await forEachYield(rows, row => {
            const attributeCounts = counts.get(row.attribute) ?? new Map<number, number>()
            attributeCounts.set(ownerIds.get(+row.storage_id), +row.count)
            counts.set(row.attribute, attributeCounts)
        })
        return counts
    }

    // the number of entries of the plain lists `names` per owner
    protected async countPlainRows(storageIds: number[], names: string[]): Promise<RawCount[]> {
        const qb = this.values.createQueryBuilder('entry')
            .innerJoin(db.provisioning.VoipPreference, 'attribute', 'attribute.id = entry.attribute_id')
            .select([`entry.${this.ownerColumn} AS storage_id`, 'attribute.attribute AS attribute', 'COUNT(*) AS count'])
            .where(`entry.${this.ownerColumn} IN (:...storageIds)`, {storageIds})
            .andWhere('attribute.attribute IN (:...names)', {names})
            .groupBy(`entry.${this.ownerColumn}`)
            .addGroupBy('attribute.attribute')
        if (this.rowCondition)
            qb.andWhere(this.rowCondition)
        return await qb.getRawMany<RawCount>()
    }

    // the number of entries of the IP lists per owner, by the attribute of their `_grp` rows
    protected async countIpRows(storageIds: number[], groupAttributes: string[]): Promise<RawCount[]> {
        const qb = db.provisioning.VoipAllowedIpGroup.createQueryBuilder('entry')
            .innerJoin(this.values, 'grp', 'grp.value = entry.group_id')
            .innerJoin(db.provisioning.VoipPreference, 'attribute', 'attribute.id = grp.attribute_id')
            .select([`grp.${this.ownerColumn} AS storage_id`, 'attribute.attribute AS attribute', 'COUNT(*) AS count'])
            .where(`grp.${this.ownerColumn} IN (:...storageIds)`, {storageIds})
            .andWhere('attribute.attribute IN (:...groupAttributes)', {groupAttributes})
            .groupBy(`grp.${this.ownerColumn}`)
            .addGroupBy('attribute.attribute')
        if (this.rowCondition)
            qb.andWhere(this.rowCondition)
        return await qb.getRawMany<RawCount>()
    }

    // the ids of the rewrite rule sets of the dpid rows among `rows`, by dpid attribute and dpid
    private async readRuleSetIds(rows: RawValue[]): Promise<Map<string, Map<string, string>>> {
        const result = new Map<string, Map<string, string>>()
        for (const [attribute, column] of Object.entries(REWRITE_DPID_ATTRIBUTES)) {
            const dpids = [...new Set(rows.filter(row => row.attribute == attribute).map(row => row.value))]
            if (!dpids.length)
                continue
            const sets = await db.provisioning.VoipRewriteRuleSet.createQueryBuilder('ruleSet')
                .select(['ruleSet.id AS id', `ruleSet.${column} AS dpid`])
                .where(`ruleSet.${column} IN (:...dpids)`, {dpids})
                .getRawMany<{id: number, dpid: number}>()
            result.set(attribute, new Map(sets.map(set => [`${set.dpid}`, `${set.id}`])))
        }
        return result
    }

    // owners with the attribute set, optionally to one of the values: EXISTS over the rows storing the attribute
    private async addCondition(qb: SelectQueryBuilder<BaseEntity>, condition: PreferenceCondition): Promise<void> {
        const attribute = condition.definition.attribute
        const reference = PREFERENCE_REFERENCES[attribute]
        const ruleSetColumn = REWRITE_DPID_ATTRIBUTES[reference?.storage]
        const groupAttribute = IP_LIST_ATTRIBUTES[attribute]
        qb.andWhere(outer => {
            const sub = outer.subQuery()
                .select('1')
                .from(this.values, 'conditionRow')
                .innerJoin(db.provisioning.VoipPreference, 'conditionAttribute', 'conditionAttribute.id = conditionRow.attribute_id')
                .where(`conditionRow.${this.ownerColumn} = ${this.storageIdColumn}`)
                .andWhere('conditionAttribute.attribute = :conditionAttribute')
            if (this.rowCondition)
                sub.andWhere(this.rowCondition)
            let valueColumn = 'conditionRow.value'
            if (ruleSetColumn) {
                const join = `conditionRuleSet.${ruleSetColumn} = conditionRow.value`
                sub.innerJoin(db.provisioning.VoipRewriteRuleSet, 'conditionRuleSet', join)
                valueColumn = 'conditionRuleSet.id'
            } else if (groupAttribute) {
                sub.innerJoin(db.provisioning.VoipAllowedIpGroup, 'conditionEntry', 'conditionEntry.group_id = conditionRow.value')
                valueColumn = 'conditionEntry.ipnet'
            }
            if (condition.exact.length || condition.like.length) {
                sub.andWhere(new Brackets(values => {
                    if (condition.exact.length)
                        values.orWhere(`${valueColumn} IN (:...conditionExact)`)
                    condition.like.forEach((_pattern, index) => values.orWhere(`${valueColumn} LIKE :conditionLike${index}`))
                }))
            }
            return `EXISTS ${sub.getQuery()}`
        }, {
            conditionAttribute: groupAttribute ?? storageAttribute(condition.definition),
            conditionExact: condition.exact,
            ...Object.fromEntries(condition.like.map((pattern, index) => [`conditionLike${index}`, pattern])),
        })
        return Promise.resolve()
    }
}

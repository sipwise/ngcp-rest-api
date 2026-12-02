import {Injectable} from '@nestjs/common'
import {BaseEntity, SelectQueryBuilder} from 'typeorm'

import {SubscriberEffectivePreferenceSearchDto} from '~/api/subscribers/effective-preferences/dto/effective-preference-search.dto'
import {SubscriberPreferenceMariadbRepository} from '~/api/subscribers/preferences/repositories/preference.mariadb.repository'
import {db, internal} from '~/entities'
import {IP_LIST_ATTRIBUTES} from '~/helpers/preference.helper'
import {addTiebreakerOrder, configureQueryBuilder} from '~/helpers/query-builder.helper'
import {SearchLogic} from '~/helpers/search-logic.helper'
import {forEachYield} from '~/helpers/yield.helper'
import {LazyFieldSource} from '~/interfaces/lazy-field-source.interface'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {PreferenceIpNetSearchDto, PreferenceValueSearchDto} from '~/preferences/dto/preference-value-search.dto'
import {RawCount, RawValue} from '~/preferences/repositories/preference.mariadb.repository'

// The rows of each attribute at the first level that has any: the subscriber, its profile, its domain. A raw
// subquery, the three levels are different tables.
const EFFECTIVE_ROWS = `(
    SELECT r.owner_id, r.attribute, r.value, r.id FROM (
        SELECT u.*, MIN(u.level) OVER (PARTITION BY u.owner_id, u.attribute) AS best FROM (
            SELECT p.subscriber_id AS owner_id, a.attribute, p.value, p.id, 1 AS level
              FROM provisioning.voip_usr_preferences p
              JOIN provisioning.voip_preferences a ON a.id = p.attribute_id
             WHERE p.subscriber_id IN (:...storageIds) AND a.attribute IN (:...names)
            UNION ALL
            SELECT s.id, a.attribute, p.value, p.id, 2
              FROM provisioning.voip_subscribers s
              JOIN provisioning.voip_prof_preferences p ON p.profile_id = s.profile_id
              JOIN provisioning.voip_preferences a ON a.id = p.attribute_id
             WHERE s.id IN (:...storageIds) AND a.attribute IN (:...names)
            UNION ALL
            SELECT s.id, a.attribute, p.value, p.id, 3
              FROM provisioning.voip_subscribers s
              JOIN provisioning.voip_dom_preferences p ON p.domain_id = s.domain_id
              JOIN provisioning.voip_preferences a ON a.id = p.attribute_id
             WHERE s.id IN (:...storageIds) AND a.attribute IN (:...names)
        ) u
    ) r WHERE r.level = r.best
)`

interface RawListRow {
    owner_id: number
    value: string
}

// the entries of IP lists are voip_allowed_ip_groups rows
function listSearch(definition: internal.PreferenceDefinition): new () => PreferenceValueSearchDto {
    return definition.attribute in IP_LIST_ATTRIBUTES ? PreferenceIpNetSearchDto : PreferenceValueSearchDto
}

/**
 * The preferences that apply to subscribers: per attribute the rows of the subscriber, else of its profile, else of
 * its domain. Blobs are the subscriber's own.
 */
@Injectable()
export class SubscriberEffectivePreferenceMariadbRepository extends SubscriberPreferenceMariadbRepository {
    protected readonly search = SubscriberEffectivePreferenceSearchDto

    // a property like listSource in the base class. The lists are read from the effective rows.
    protected readonly listSource = (definition: internal.PreferenceDefinition): Omit<LazyFieldSource, 'count'> => ({
        property: definition.attribute,
        search: listSearch(definition),
        load: async (storageIds: number[]): Promise<Map<number, unknown[]>> => await this.loadList(definition, storageIds),
        page: async (storageId: number, sr: ServiceRequest): Promise<[unknown[], number]> =>
            await this.pageList(definition, storageId, sr),
    })

    async write(): Promise<void> {
        return Promise.reject(new Error('effective preferences are read-only'))
    }

    protected async readValueRows(storageIds: number[], names: string[]): Promise<RawValue[]> {
        return await (await this.effectiveRows('effective', storageIds, names))
            .select(['effective.owner_id AS storage_id', 'effective.attribute AS attribute', 'effective.value AS value'])
            .orderBy('effective.id')
            .getRawMany<RawValue>()
    }

    protected async countPlainRows(storageIds: number[], names: string[]): Promise<RawCount[]> {
        return await (await this.effectiveRows('effective', storageIds, names))
            .select(['effective.owner_id AS storage_id', 'effective.attribute AS attribute', 'COUNT(*) AS count'])
            .groupBy('effective.owner_id')
            .addGroupBy('effective.attribute')
            .getRawMany<RawCount>()
    }

    protected async countIpRows(storageIds: number[], groupAttributes: string[]): Promise<RawCount[]> {
        return await (await this.ipEntryRows(storageIds, groupAttributes))
            .select(['grp.owner_id AS storage_id', 'grp.attribute AS attribute', 'COUNT(*) AS count'])
            .groupBy('grp.owner_id')
            .addGroupBy('grp.attribute')
            .getRawMany<RawCount>()
    }

    private async effectiveRows(alias: string, storageIds: number[], names: string[]): Promise<SelectQueryBuilder<BaseEntity>> {
        const qb = this.values.getRepository().manager.createQueryBuilder()
            .from<BaseEntity>(EFFECTIVE_ROWS, alias)
            .setParameters({storageIds, names})
        return Promise.resolve(qb)
    }

    // the entries of the groups of the effective `_grp` rows
    private async ipEntryRows(storageIds: number[], groupAttributes: string[]): Promise<SelectQueryBuilder<BaseEntity>> {
        const qb = db.provisioning.VoipAllowedIpGroup.createQueryBuilder('entry')
            .innerJoin(EFFECTIVE_ROWS, 'grp', 'grp.value = entry.group_id')
            .setParameters({storageIds, names: groupAttributes})
        return Promise.resolve(qb)
    }

    // the entries of a list as owner_id and value, in their default order
    private async effectiveListRows(
        definition: internal.PreferenceDefinition,
        storageIds: number[],
    ): Promise<SelectQueryBuilder<BaseEntity>> {
        const groupAttribute = IP_LIST_ATTRIBUTES[definition.attribute]
        if (groupAttribute) {
            return (await this.ipEntryRows(storageIds, [groupAttribute]))
                .select(['grp.owner_id AS owner_id', 'entry.ipnet AS value'])
                .orderBy('grp.id')
                .addOrderBy('entry.id')
        }
        return (await this.effectiveRows('entry', storageIds, [definition.attribute]))
            .select(['entry.owner_id AS owner_id', 'entry.value AS value'])
            .orderBy('entry.id')
    }

    private async loadList(definition: internal.PreferenceDefinition, storageIds: number[]): Promise<Map<number, unknown[]>> {
        const rows = await (await this.effectiveListRows(definition, storageIds)).getRawMany<RawListRow>()
        const lists = new Map<number, string[]>()
        await forEachYield(rows, row => {
            const storageId = +row.owner_id
            if (!lists.has(storageId))
                lists.set(storageId, [])
            lists.get(storageId).push(row.value)
        })
        return lists
    }

    private async pageList(
        definition: internal.PreferenceDefinition,
        storageId: number,
        sr: ServiceRequest,
    ): Promise<[unknown[], number]> {
        const qb = await this.effectiveListRows(definition, [storageId])
        const defaultOrder = Object.keys(qb.expressionMap.orderBys)
        qb.orderBy()
        const searchDto = new (listSearch(definition))()
        configureQueryBuilder(qb, sr.query, new SearchLogic(sr, Object.keys(searchDto), undefined, searchDto._alias))
        addTiebreakerOrder(qb, defaultOrder)
        // getManyAndCount() needs an entity, these rows have none
        const {count} = await qb.clone().select('COUNT(*)', 'count').orderBy().limit().offset().getRawOne<{count: string}>()
        const rows = await qb.getRawMany<RawListRow>()
        return [rows.map(row => row.value), +count]
    }
}

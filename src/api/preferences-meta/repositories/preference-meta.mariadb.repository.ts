import {Injectable} from '@nestjs/common'
import {Brackets, SelectQueryBuilder} from 'typeorm'

import {PreferenceMetaEnumValueSearchDto} from '~/api/preferences-meta/dto/preference-meta-enum-value-search.dto'
import {PreferenceMetaSearchDto} from '~/api/preferences-meta/dto/preference-meta-search.dto'
import {PreferenceMetaFilter, PreferenceMetaRepository} from '~/api/preferences-meta/interfaces/preference-meta.repository'
import {db, internal} from '~/entities'
import {PreferenceDataType} from '~/entities/internal/preference-definition.internal.entity'
import {PREFERENCE_READ_ONLY_PREFIX, PREFERENCE_REFERENCES, preferenceDefaultValue} from '~/helpers/preference.helper'
import {configureQueryBuilder, sqlFieldSource} from '~/helpers/query-builder.helper'
import {SearchLogic} from '~/helpers/search-logic.helper'
import {LazyFieldSource} from '~/interfaces/lazy-field-source.interface'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {LoggerService} from '~/logger/logger.service'
import {PREFERENCE_LEVEL_FLAGS, PREFERENCE_LEVEL_OWNER_KEYS, PreferenceLevel, PreferenceOwnerLevel} from '~/preferences/preference-level'
import {MariaDbRepository} from '~/repositories/mariadb.repository'

// peer_auth_* are read-only whatever the catalogue says
function toDefinition(row: db.provisioning.VoipPreference): internal.PreferenceDefinition {
    const definition = row.toInternal()
    definition.readOnly ||= definition.attribute.startsWith(PREFERENCE_READ_ONLY_PREFIX)
    definition.defaultValue = preferenceDefaultValue(definition)
    return definition
}

@Injectable()
export class PreferenceMetaMariadbRepository extends MariaDbRepository implements PreferenceMetaRepository {
    private readonly log = new LoggerService(PreferenceMetaMariadbRepository.name)
    // a property, not a method: MariaDbRepository makes every method async, and the services need the source at once
    readonly enumValueSource = (levels?: PreferenceLevel[]): LazyFieldSource => sqlFieldSource({
        property: 'enumValues',
        rows: ids => this.enumValuesQueryBuilder(ids, levels),
        itemId: 'enum.preference_id',
        search: PreferenceMetaEnumValueSearchDto,
        toInternal: rows => rows.map(row => row.toInternal()),
    })

    async readAll(filter: PreferenceMetaFilter, sr: ServiceRequest): Promise<[internal.PreferenceDefinition[], number]> {
        const qb = await this.createBaseQueryBuilder(filter)
        const searchDto = new PreferenceMetaSearchDto()
        configureQueryBuilder(qb, sr.query, new SearchLogic(sr, Object.keys(searchDto), undefined, searchDto._alias))
        qb.addOrderBy('preference.id', 'ASC')
        const [result, totalCount] = await qb.getManyAndCount()
        return [result.map(toDefinition), totalCount]
    }

    async readById(id: number, filter: PreferenceMetaFilter): Promise<internal.PreferenceDefinition | undefined> {
        const qb = await this.createBaseQueryBuilder(filter)
        qb.andWhere('preference.id = :id', {id})
        const row = await qb.getOne()
        return row ? toDefinition(row) : undefined
    }

    async readAllUnpaged(filter: PreferenceMetaFilter, level: PreferenceOwnerLevel): Promise<internal.PreferenceDefinition[]> {
        const qb = await this.createBaseQueryBuilder(filter)
        qb.orderBy('preference.id', 'ASC')
        const definitions: internal.PreferenceDefinition[] = []
        for (const row of await qb.getMany()) {
            if (row.internal == -1 && !PREFERENCE_REFERENCES[row.attribute]) {
                this.log.warn(`Preference ${row.attribute} is a reference of unknown storage, left out`)
                continue
            }
            if (row.data_type == PreferenceDataType.Blob && level == PreferenceLevel.Reseller) {
                this.log.warn(`Preference ${row.attribute} is a blob, reseller preferences have no blob table, left out`)
                continue
            }
            if (row.attribute == PREFERENCE_LEVEL_OWNER_KEYS[level]) {
                this.log.warn(`Preference ${row.attribute} has the name of the owner key, left out`)
                continue
            }
            definitions.push(toDefinition(row))
        }
        const enumIds = definitions
            .filter(definition => definition.dataType == PreferenceDataType.Enum)
            .map(definition => definition.id)
        if (!enumIds.length)
            return definitions
        const enumRows = await (await this.enumValuesQueryBuilder(enumIds, [level])).getMany()
        const byDefinition = new Map(definitions.map(definition => [definition.id, definition]))
        for (const row of enumRows) {
            const definition = byDefinition.get(row.preference_id)
            definition.enumValues = [...definition.enumValues ?? [], row.toInternal()]
        }
        return definitions
    }

    private async enumValuesQueryBuilder(
        preferenceIds: number[],
        levels: PreferenceLevel[] = Object.values(PreferenceLevel),
    ): Promise<SelectQueryBuilder<db.provisioning.VoipPreferenceEnum>> {
        const qb = db.provisioning.VoipPreferenceEnum.createQueryBuilder('enum')
            .where('enum.preference_id IN (:...preferenceIds)', {preferenceIds})
            .andWhere(new Brackets(where => {
                for (const level of levels)
                    where.orWhere(`enum.${PREFERENCE_LEVEL_FLAGS[level]} = 1`)
            }))
            .orderBy('enum.id', 'ASC')
        return Promise.resolve(qb)
    }

    private async createBaseQueryBuilder(filter: PreferenceMetaFilter): Promise<SelectQueryBuilder<db.provisioning.VoipPreference>> {
        const qb = db.provisioning.VoipPreference.createQueryBuilder('preference')
            .innerJoinAndSelect('preference.group', 'preferenceGroup')
            .where('preference.internal != 1')
            .andWhere('preference.dynamic = 0')
            .andWhere(new Brackets(where => {
                for (const level of filter.levels)
                    where.orWhere(`preference.${PREFERENCE_LEVEL_FLAGS[level]} = 1`)
            }))
        if (filter.exposedTo)
            qb.andWhere(`preference.expose_to_${filter.exposedTo} = 1`)
        return Promise.resolve(qb)
    }
}

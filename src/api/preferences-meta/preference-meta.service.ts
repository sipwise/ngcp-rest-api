import {ForbiddenException, Inject, Injectable, NotFoundException} from '@nestjs/common'
import {I18nService} from 'nestjs-i18n'

import {PreferenceMetaFilter} from './interfaces/preference-meta.repository'
import {PreferenceMetaMariadbRepository} from './repositories/preference-meta.mariadb.repository'

import {RbacRole} from '~/config/constants.config'
import {internal} from '~/entities'
import {applyLazyFields, readLazyField} from '~/helpers/lazy-field.helper'
import {LazyFieldSources} from '~/interfaces/lazy-field-source.interface'
import {ServiceRequest} from '~/interfaces/service-request.interface'
import {LoggerService} from '~/logger/logger.service'
import {PreferenceLevel, PreferenceOwnerLevel} from '~/preferences/preference-level'

@Injectable()
export class PreferenceMetaService {
    private readonly log = new LoggerService(PreferenceMetaService.name)
    readonly lazyFields: LazyFieldSources

    constructor(
        @Inject(I18nService) private readonly i18n: I18nService,
        @Inject(PreferenceMetaMariadbRepository) private readonly metaRepo: PreferenceMetaMariadbRepository,
    ) {
        this.lazyFields = {enum_values: metaRepo.enumValueSource()}
    }

    async readAll(sr: ServiceRequest): Promise<[internal.PreferenceDefinition[], number]> {
        this.log.debug({message: 'read all preference definitions', func: this.readAll.name, user: sr.user.username})
        const [definitions, totalCount] = await this.metaRepo.readAll(this.roleFilter(sr), sr)
        // the enum values of the requested levels only: the source of the page, lazy loads don't read the query
        const levels = sr.query.level?.toString().split(',').map(level => level.trim() as PreferenceLevel)
        await applyLazyFields(definitions, {enum_values: this.metaRepo.enumValueSource(levels)}, sr)
        return [definitions, totalCount]
    }

    async read(id: number, sr: ServiceRequest): Promise<internal.PreferenceDefinition> {
        this.log.debug({message: 'read preference definition by id', func: this.read.name, user: sr.user.username})
        const definition = await this.readBareById(id, this.roleFilter(sr))
        await applyLazyFields([definition], this.lazyFields, sr)
        return definition
    }

    async readField(
        id: number,
        field: string,
        sr: ServiceRequest,
        toResponse: (definition: internal.PreferenceDefinition) => object,
    ): Promise<[unknown[], number]> {
        const definition = await this.readBareById(id, this.roleFilter(sr))
        return await readLazyField(definition, field, this.lazyFields, sr, toResponse)
    }

    /**
     * The attributes of the level's preferences: every definition of the level the caller sees, unpaged,
     * with the enum values of the level
     */
    async readLevelDefinitions(level: PreferenceOwnerLevel, sr: ServiceRequest): Promise<internal.PreferenceDefinition[]> {
        return await this.metaRepo.readAllUnpaged(this.roleFilter(sr, level), level)
    }

    private async readBareById(id: number, filter: PreferenceMetaFilter): Promise<internal.PreferenceDefinition> {
        const definition = await this.metaRepo.readById(id, filter)
        if (!definition)
            throw new NotFoundException(this.i18n.t('errors.ENTRY_NOT_FOUND'))
        return definition
    }

    // the levels whose preferences the role may read, narrowed to `level` for the preferences of the owners
    private roleFilter(sr: ServiceRequest, level?: PreferenceOwnerLevel): PreferenceMetaFilter {
        let filter: PreferenceMetaFilter
        switch (sr.user.role) {
            case RbacRole.system:
            case RbacRole.admin:
                filter = {levels: Object.values(PreferenceLevel)}
                break
            case RbacRole.reseller:
                filter = {levels: Object.values(PreferenceLevel).filter(level => level != PreferenceLevel.PeeringServer)}
                break
            case RbacRole.ccareadmin:
            case RbacRole.ccare:
                filter = {levels: [PreferenceLevel.Subscriber, PreferenceLevel.Customer]}
                break
            case RbacRole.subscriberadmin:
                filter = {levels: [PreferenceLevel.Subscriber, PreferenceLevel.Customer], exposedTo: 'customer'}
                break
            case RbacRole.subscriber:
                filter = {levels: [PreferenceLevel.Subscriber], exposedTo: 'subscriber'}
                break
            default:
                throw new ForbiddenException(this.i18n.t('errors.PERMISSION_DENIED'))
        }
        if (!level)
            return filter
        if (!filter.levels.includes(level))
            throw new ForbiddenException(this.i18n.t('errors.PERMISSION_DENIED'))
        return {...filter, levels: [level]}
    }
}

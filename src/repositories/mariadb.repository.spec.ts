import {NotFoundException} from '@nestjs/common'
import {EntityNotFoundError} from 'typeorm'

import {MariaDbRepository} from './mariadb.repository'

let baseCalls = 0

abstract class BaseRepository extends MariaDbRepository {
    async readMissing(): Promise<void> {
        baseCalls++
        return Promise.reject(new EntityNotFoundError('Thing', {id: 1}))
    }
}

class ThingRepository extends BaseRepository {
    async readOwn(): Promise<number> {
        return Promise.resolve(1)
    }
}

describe('MariaDbRepository', () => {
    beforeEach(() => {
        baseCalls = 0
    })

    it('maps the errors of inherited methods', async () => {
        const repo = new ThingRepository()
        await expect(repo.readMissing()).rejects.toBeInstanceOf(NotFoundException)
        expect(await repo.readOwn()).toEqual(1)
    })

    it('wraps the methods once for all instances', async () => {
        new ThingRepository()
        const wrapped = [ThingRepository.prototype.readOwn, BaseRepository.prototype.readMissing]
        const repo = new ThingRepository()
        expect([ThingRepository.prototype.readOwn, BaseRepository.prototype.readMissing]).toEqual(wrapped)
        await expect(repo.readMissing()).rejects.toBeInstanceOf(NotFoundException)
        expect(baseCalls).toEqual(1)
    })
})

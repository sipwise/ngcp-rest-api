import {Inject, Module, OnApplicationShutdown} from '@nestjs/common'
import {DataSource} from 'typeorm'

import {databaseProviders} from './database.providers'

@Module({
    providers: [...databaseProviders],
    exports: [...databaseProviders],
})
export class DatabaseModule implements OnApplicationShutdown {
    constructor(
        @Inject('DB') private readonly db: DataSource,
    ) {}

    // runs after the schedules have stopped, so DbStateSchedule cannot initialise the connection again
    async onApplicationShutdown(): Promise<void> {
        if (this.db.isInitialized)
            await this.db.destroy()
    }
}

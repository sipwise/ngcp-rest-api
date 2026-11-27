import {Inject, Module, OnApplicationShutdown} from '@nestjs/common'
import {Redis} from 'ioredis'

import {redisProviders} from './redis.providers'

@Module({
    providers: [...redisProviders],
    exports: [...redisProviders],
})
export class RedisModule implements OnApplicationShutdown {
    constructor(
        @Inject('Redis') private readonly redis: Redis,
        @Inject('RedisPubSub') private readonly redisPubSub: Redis,
    ) {}

    // runs after the schedules have stopped, so RedisStateSchedule cannot connect the clients again.
    // The clients are not created in unit tests.
    onApplicationShutdown(): void {
        this.redis?.disconnect()
        this.redisPubSub?.disconnect()
    }
}

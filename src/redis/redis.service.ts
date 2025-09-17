// src/redis/redis.service.ts
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { createClient, RedisClientType } from 'redis';

@Injectable()
export class RedisService implements OnModuleDestroy {
    private readonly redis: RedisClientType;

    constructor() {
        this.redis = createClient({
            socket: {
                host: 'redis-16070.c232.us-east-1-2.ec2.redns.redis-cloud.com',
                port: 16070
            },
            username: 'default',
            password: 'Iiy5gn67VxMNUOhZTH9Hl8DyFqYHxsUN'
        });

        this.redis.connect();
    }

    async onModuleDestroy() {
        await this.redis.quit();
    }

    getClient(): RedisClientType {
        return this.redis;
    }
}

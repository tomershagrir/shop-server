// src/store/store.service.ts
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RedisService } from '../redis/redis.service';
import { StoreSettings } from '../entity/StoreSettings';

@Injectable()
export class StoreService {
    constructor(
        @InjectRepository(StoreSettings)
        private readonly storeSettingsRepository: Repository<StoreSettings>,
        private readonly redisService: RedisService,
    ) {}

    async getStoreInfo(): Promise<{ title: string; [key: string]: any }> {
        const cachedTitle = await this.redisService.getClient().get('store:title');
        
        if (cachedTitle) {
            return { title: cachedTitle };
        }

        const storeTitleSetting = await this.storeSettingsRepository.findOne({
            where: { key: 'store_title' }
        });

        const title = storeTitleSetting?.value || 'My Shop';
        
        // Cache for 1 hour
        await this.redisService.getClient().setEx('store:title', 3600, title);
        
        return { title };
    }
}
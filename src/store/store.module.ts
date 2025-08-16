import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StoreController } from './store.controller';
import { StoreService } from './store.service';
import { StoreSettings } from '../entity/StoreSettings';
import { RedisModule } from '../redis/redis.module';

@Module({
    imports: [
        TypeOrmModule.forFeature([StoreSettings]),
        RedisModule
    ],
    controllers: [StoreController],
    providers: [StoreService],
    exports: [StoreService]
})
export class StoreModule {}
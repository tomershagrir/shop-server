// src/catalog/catalog.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MulterModule } from '@nestjs/platform-express';
import { Product } from '../entity/Product';
import { RedisModule } from '../redis/redis.module';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { AiAnalyzerService } from './services/ai-analyzer.service';
import { FileProcessorService } from './services/file-processor.service';

@Module({
    imports: [
        TypeOrmModule.forFeature([Product]),
        MulterModule.register({
            limits: {
                fileSize: 10 * 1024 * 1024, // 10MB
                files: 1,
            },
        }),
        RedisModule
    ],
    controllers: [CatalogController],
    providers: [
        CatalogService,
        FileProcessorService,
        AiAnalyzerService,
    ],
    exports: [CatalogService]
})
export class CatalogModule {}
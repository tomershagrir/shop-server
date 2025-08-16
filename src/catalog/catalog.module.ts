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
import { RedisService } from 'src/redis/redis.service';
import { MongooseModule } from '@nestjs/mongoose';
import { CatalogAnalysis, CatalogAnalysisSchema } from 'src/schemas/catalog-analysis.schema';
import { 
    AnalyzeCatalogResponseDto, 
    ProductFromCatalog 
} from './dto/analyze-catalog-response.dto';

@Module({
    imports: [
        TypeOrmModule.forFeature([Product]),
        MongooseModule.forFeature([{ name: CatalogAnalysis.name, schema: CatalogAnalysisSchema }]),
        MulterModule.register({
            limits: {
                fileSize: 10 * 1024 * 1024, // 10MB
                files: 1,
            },
        }),
        RedisModule
    ],
    controllers: [
        CatalogController,
      ],
      providers: [
        AiAnalyzerService,
        CatalogService,
        CatalogService,
        FileProcessorService,
        AiAnalyzerService,
        RedisService
    ],
    exports: [CatalogService, AiAnalyzerService]
})
export class CatalogModule {}
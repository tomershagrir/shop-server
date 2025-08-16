// src/catalog/catalog.service.ts
import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Product } from '../entity/Product';
import { RedisService } from '../redis/redis.service';
import { FileProcessorService } from './services/file-processor.service';
import { AiAnalyzerService } from './services/ai-analyzer.service';
import { 
    AnalyzeCatalogResponseDto, 
    ProductFromCatalog 
} from './dto/analyze-catalog-response.dto';
import { UploadCatalogDto } from './dto/upload-catalog.dto';

@Injectable()
export class CatalogService {
    constructor(
        @InjectRepository(Product)
        private readonly productRepository: Repository<Product>,
        private readonly redisService: RedisService,
        private readonly fileProcessorService: FileProcessorService,
        private readonly aiAnalyzerService: AiAnalyzerService,
    ) {}

    async uploadAndAnalyzeCatalog(
        file: Express.Multer.File,
        uploadDto: UploadCatalogDto
    ): Promise<AnalyzeCatalogResponseDto> {
        const startTime = Date.now();

        try {
            // Validate file
            this.validateFile(file);

            // Process file content
            const processedData = await this.fileProcessorService.processFile(
                file.buffer,
                file.originalname,
                file.mimetype
            );

            // Analyze with AI
            let analyzedProducts: ProductFromCatalog[];
            try {
                analyzedProducts = await this.aiAnalyzerService.analyzeCatalogContent(
                    processedData.content,
                    processedData.type
                );
            } catch (aiError) {
                console.warn('AI analysis failed, using fallback:', aiError.message);
                analyzedProducts = await this.aiAnalyzerService.analyzeWithFallback(
                    processedData.content,
                    processedData.type
                );
            }

            const processingTime = Date.now() - startTime;

            return {
                success: true,
                message: `נמצאו ${analyzedProducts.length} מוצרים בקטלוג`,
                totalProductsFound: analyzedProducts.length,
                productsAnalyzed: analyzedProducts,
                errors: [],
                processingTime,
                fileInfo: {
                    filename: file.originalname,
                    size: file.size,
                    type: file.mimetype
                }
            };

        } catch (error) {
            const processingTime = Date.now() - startTime;
            
            return {
                success: false,
                message: `שגיאה בעיבוד הקטלוג: ${error.message}`,
                totalProductsFound: 0,
                productsAnalyzed: [],
                errors: [error.message],
                processingTime,
                fileInfo: {
                    filename: file.originalname,
                    size: file.size,
                    type: file.mimetype
                }
            };
        }
    }

    async createProductsFromAnalysis(
        products: ProductFromCatalog[],
        options: { overwriteExisting?: boolean; skipDuplicates?: boolean } = {}
    ): Promise<{ created: number; skipped: number; errors: string[] }> {
        const results = {
            created: 0,
            skipped: 0,
            errors: []
        };

        for (const productData of products) {
            try {
                // Check if product already exists
                const existingProduct = await this.productRepository.findOne({
                    where: { name: productData.name }
                });

                if (existingProduct) {
                    if (options.skipDuplicates) {
                        results.skipped++;
                        continue;
                    } else if (options.overwriteExisting) {
                        // Update existing product
                        await this.productRepository.update(existingProduct.id, {
                            description: productData.description,
                            price: productData.price,
                            stock: productData.stock || existingProduct.stock,
                            imageUrl: productData.imageUrl || existingProduct.imageUrl
                        });
                        results.created++;
                    } else {
                        results.skipped++;
                    }
                } else {
                    // Create new product
                    const newProduct = this.productRepository.create({
                        name: productData.name,
                        description: productData.description,
                        price: productData.price,
                        stock: productData.stock || 10,
                        imageUrl: productData.imageUrl || null
                    });

                    await this.productRepository.save(newProduct);
                    results.created++;
                }

            } catch (error) {
                results.errors.push(`שגיאה ביצירת מוצר "${productData.name}": ${error.message}`);
            }
        }

        // Clear cache after bulk operations
        await this.clearProductCache();

        return results;
    }

    async uploadAndCreateProducts(
        file: Express.Multer.File,
        uploadDto: UploadCatalogDto
    ): Promise<{
        analysis: AnalyzeCatalogResponseDto;
        creation: { created: number; skipped: number; errors: string[] };
    }> {
        // First analyze the file
        const analysis = await this.uploadAndAnalyzeCatalog(file, uploadDto);

        if (!analysis.success || analysis.productsAnalyzed.length === 0) {
            return {
                analysis,
                creation: { created: 0, skipped: 0, errors: ['לא נמצאו מוצרים לייצור'] }
            };
        }

        // Filter products with good confidence scores
        const highConfidenceProducts = analysis.productsAnalyzed.filter(
            product => product.confidence >= 0.5
        );

        if (highConfidenceProducts.length === 0) {
            return {
                analysis,
                creation: { created: 0, skipped: 0, errors: ['לא נמצאו מוצרים עם רמת בטחון מספקת'] }
            };
        }

        // Create products
        const creation = await this.createProductsFromAnalysis(highConfidenceProducts, {
            overwriteExisting: uploadDto.overwriteExisting === "true",
            skipDuplicates: uploadDto.skipDuplicates === "true"
        });

        return { analysis, creation };
    }

    private validateFile(file: Express.Multer.File): void {
        if (!file) {
            throw new BadRequestException('לא הועלה קובץ');
        }

        if (!this.fileProcessorService.validateFileSize(file.size)) {
            throw new BadRequestException('גודל הקובץ חורג מהמותר (מקסימום 10MB)');
        }

        if (!this.fileProcessorService.validateFileType(file.originalname, file.mimetype)) {
            throw new BadRequestException('סוג קובץ לא נתמך. יש להעלות קובץ Excel, CSV או Word');
        }
    }

    private async clearProductCache(): Promise<void> {
        await this.redisService.getClient().del('products:all');
    }

    // Get supported file types for frontend
    getSupportedFileTypes(): string[] {
        return [
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // .xlsx
            'application/vnd.ms-excel', // .xls
            'text/csv', // .csv
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // .docx
            'application/msword', // .doc
            'text/plain' // .txt
        ];
    }

    // Get file upload limits
    getUploadLimits(): { maxSizeMB: number; supportedTypes: string[] } {
        return {
            maxSizeMB: 10,
            supportedTypes: ['xlsx', 'xls', 'csv', 'docx', 'doc', 'txt']
        };
    }
}
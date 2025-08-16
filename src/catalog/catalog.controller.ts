// src/catalog/catalog.controller.ts
import {
    Controller,
    Post,
    Get,
    UseInterceptors,
    UploadedFile,
    Body,
    BadRequestException,
    ParseFilePipe,
    MaxFileSizeValidator,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiOperation, ApiResponse, ApiConsumes } from '@nestjs/swagger';
import { CatalogService } from './catalog.service';
import { UploadCatalogDto } from './dto/upload-catalog.dto';

@ApiTags('catalog')
@Controller('admin/catalog')
export class CatalogController {
    constructor(private readonly catalogService: CatalogService) {}

    @Get('upload-info')
    @ApiOperation({ summary: 'Get file upload information and limits' })
    @ApiResponse({ status: 200, description: 'Upload information retrieved successfully' })
    getUploadInfo() {
        return {
            limits: this.catalogService.getUploadLimits(),
            supportedTypes: this.catalogService.getSupportedFileTypes(),
            instructions: {
                he: [
                    'העלה קובץ קטלוג במפורמט Excel, CSV או Word',
                    'גודל מקסימלי: 10MB',
                    'הקובץ יעבור ניתוח באמצעות בינה מלאכותית',
                    'המערכת תחלץ אוטומטית פרטי מוצרים',
                    'ניתן לבחור להחליף מוצרים קיימים או לדלג עליהם'
                ],
                en: [
                    'Upload catalog file in Excel, CSV or Word format',
                    'Maximum size: 10MB',
                    'File will be analyzed using AI',
                    'System will automatically extract product details',
                    'Choose to overwrite existing products or skip them'
                ]
            }
        };
    }

    @Post('analyze')
    @UseInterceptors(FileInterceptor('file'))
    @ApiConsumes('multipart/form-data')
    @ApiOperation({ summary: 'Analyze catalog file without creating products' })
    @ApiResponse({ status: 200, description: 'File analyzed successfully' })
    @ApiResponse({ status: 400, description: 'Invalid file or analysis failed' })
    async analyzeCatalog(
        @UploadedFile(
            new ParseFilePipe({
                validators: [
                    new MaxFileSizeValidator({ maxSize: 10 * 1024 * 1024 }), // 10MB
                ],
                fileIsRequired: true,
            }),
        )
        file: Express.Multer.File,
        @Body() uploadDto: UploadCatalogDto
    ) {
        if (!file) {
            throw new BadRequestException('קובץ נדרש');
        }

        // Validate file type manually since FileTypeValidator is problematic
        const allowedExtensions = ['xlsx', 'xls', 'csv', 'docx', 'doc', 'txt'];
        const fileExtension = file.originalname.split('.').pop()?.toLowerCase();
        
        if (!fileExtension || !allowedExtensions.includes(fileExtension)) {
            throw new BadRequestException(`סוג קובץ לא נתמך. קבצים נתמכים: ${allowedExtensions.join(', ')}`);
        }

        return this.catalogService.uploadAndAnalyzeCatalog(file, uploadDto);
    }

    @Post('upload')
    @UseInterceptors(FileInterceptor('file'))
    @ApiConsumes('multipart/form-data')
    @ApiOperation({ summary: 'Upload and process catalog file to create products' })
    @ApiResponse({ status: 200, description: 'Catalog processed and products created successfully' })
    @ApiResponse({ status: 400, description: 'Invalid file or processing failed' })
    async uploadCatalog(
        @UploadedFile(
            new ParseFilePipe({
                validators: [
                    new MaxFileSizeValidator({ maxSize: 10 * 1024 * 1024 }), // 10MB
                ],
                fileIsRequired: true,
            }),
        )
        file: Express.Multer.File,
        @Body() uploadDto: UploadCatalogDto
    ) {
        if (!file) {
            throw new BadRequestException('קובץ נדרש');
        }

        // Validate file type manually
        const allowedExtensions = ['xlsx', 'xls', 'csv', 'docx', 'doc', 'txt'];
        const fileExtension = file.originalname.split('.').pop()?.toLowerCase();
        
        if (!fileExtension || !allowedExtensions.includes(fileExtension)) {
            throw new BadRequestException(`סוג קובץ לא נתמך. קבצים נתמכים: ${allowedExtensions.join(', ')}`);
        }

        const result = await this.catalogService.uploadAndCreateProducts(file, uploadDto);
        
        return {
            success: result.analysis.success,
            message: `נוצרו ${result.creation.created} מוצרים, דולג על ${result.creation.skipped}`,
            analysis: result.analysis,
            creation: result.creation,
            summary: {
                totalAnalyzed: result.analysis.totalProductsFound,
                created: result.creation.created,
                skipped: result.creation.skipped,
                errors: [...result.analysis.errors, ...result.creation.errors]
            }
        };
    }

    @Post('create-from-analysis')
    @ApiOperation({ summary: 'Create products from previous analysis results' })
    @ApiResponse({ status: 200, description: 'Products created successfully' })
    @ApiResponse({ status: 400, description: 'Invalid product data' })
    async createProductsFromAnalysis(
        @Body() body: {
            products: any[];
            overwriteExisting?: boolean;
            skipDuplicates?: boolean;
        }
    ) {
        if (!body.products || !Array.isArray(body.products)) {
            throw new BadRequestException('נתוני מוצרים נדרשים');
        }

        const result = await this.catalogService.createProductsFromAnalysis(
            body.products,
            {
                overwriteExisting: body.overwriteExisting,
                skipDuplicates: body.skipDuplicates
            }
        );

        return {
            success: true,
            message: `נוצרו ${result.created} מוצרים, דולג על ${result.skipped}`,
            ...result
        };
    }
}
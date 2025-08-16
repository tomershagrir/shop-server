// src/admin/admin.controller.ts
import { 
    Controller, 
    Get, 
    Post, 
    Put, 
    Delete, 
    Body, 
    Param, 
    ParseIntPipe,
    HttpStatus,
    HttpCode
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { AdminService } from './admin.service';
import { AdminCreateProductDto } from './dto/admin-create-product.dto';
import { AdminUpdateProductDto } from './dto/admin-update-product.dto';
import { UpdateStoreTitleDto } from './dto/update-store-title.dto';

@ApiTags('admin')
@Controller('admin')
export class AdminController {
    constructor(private readonly adminService: AdminService) {}

    // Dashboard
    @Get('dashboard')
    @ApiOperation({ summary: 'Get admin dashboard statistics' })
    @ApiResponse({ status: 200, description: 'Dashboard data retrieved successfully' })
    async getDashboard() {
        return this.adminService.getDashboardStats();
    }

    // Product Management
    @Get('products')
    @ApiOperation({ summary: 'Get all products for admin view' })
    @ApiResponse({ status: 200, description: 'Products retrieved successfully' })
    async getAllProducts() {
        return this.adminService.getAllProducts();
    }

    @Get('products/:id')
    @ApiOperation({ summary: 'Get a specific product by ID' })
    @ApiResponse({ status: 200, description: 'Product retrieved successfully' })
    @ApiResponse({ status: 404, description: 'Product not found' })
    async getProduct(@Param('id', ParseIntPipe) id: number) {
        return this.adminService.getProductById(id);
    }

    @Post('products')
    @ApiOperation({ summary: 'Create a new product' })
    @ApiResponse({ status: 201, description: 'Product created successfully' })
    @ApiResponse({ status: 400, description: 'Invalid product data' })
    async createProduct(@Body() createProductDto: AdminCreateProductDto) {
        return this.adminService.createProduct(createProductDto);
    }

    @Put('products/:id')
    @ApiOperation({ summary: 'Update an existing product' })
    @ApiResponse({ status: 200, description: 'Product updated successfully' })
    @ApiResponse({ status: 404, description: 'Product not found' })
    @ApiResponse({ status: 400, description: 'Invalid product data' })
    async updateProduct(
        @Param('id', ParseIntPipe) id: number,
        @Body() updateProductDto: AdminUpdateProductDto
    ) {
        return this.adminService.updateProduct(id, updateProductDto);
    }

    @Delete('products/:id')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Delete a product' })
    @ApiResponse({ status: 204, description: 'Product deleted successfully' })
    @ApiResponse({ status: 404, description: 'Product not found' })
    async deleteProduct(@Param('id', ParseIntPipe) id: number) {
        await this.adminService.deleteProduct(id);
    }

    // Store Settings Management
    @Get('store/title')
    @ApiOperation({ summary: 'Get current store title' })
    @ApiResponse({ status: 200, description: 'Store title retrieved successfully' })
    async getStoreTitle() {
        const title = await this.adminService.getStoreTitle();
        return { title };
    }

    @Put('store/title')
    @ApiOperation({ summary: 'Update store title' })
    @ApiResponse({ status: 200, description: 'Store title updated successfully' })
    @ApiResponse({ status: 400, description: 'Invalid title data' })
    async updateStoreTitle(@Body() updateStoreTitleDto: UpdateStoreTitleDto) {
        const title = await this.adminService.updateStoreTitle(updateStoreTitleDto);
        return { title, message: 'Store title updated successfully' };
    }

    @Get('store/settings')
    @ApiOperation({ summary: 'Get all store settings' })
    @ApiResponse({ status: 200, description: 'Store settings retrieved successfully' })
    async getAllStoreSettings() {
        return this.adminService.getAllStoreSettings();
    }
}
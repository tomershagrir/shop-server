import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RedisService } from '../redis/redis.service';
import { Product } from '../entity/Product';
import { StoreSettings } from '../entity/StoreSettings';
import { AdminCreateProductDto } from './dto/admin-create-product.dto';
import { AdminUpdateProductDto } from './dto/admin-update-product.dto';
import { UpdateStoreTitleDto } from './dto/update-store-title.dto';

@Injectable()
export class AdminService {
    constructor(
        @InjectRepository(Product)
        private readonly productRepository: Repository<Product>,
        @InjectRepository(StoreSettings)
        private readonly storeSettingsRepository: Repository<StoreSettings>,
        private readonly redisService: RedisService,
    ) {}

    // Product Management
    async getAllProducts(): Promise<Product[]> {
        return await this.productRepository.find({
            order: { createdAt: 'DESC' }
        });
    }

    async getProductById(id: number): Promise<Product> {
        const product = await this.productRepository.findOne({ where: { id } });
        if (!product) {
            throw new NotFoundException('Product not found');
        }
        return product;
    }

    async createProduct(createProductDto: AdminCreateProductDto): Promise<Product> {
        const product = this.productRepository.create(createProductDto);
        const savedProduct = await this.productRepository.save(product);

        // Clear product cache
        await this.clearProductCache();
        
        return savedProduct;
    }

    async updateProduct(id: number, updateProductDto: AdminUpdateProductDto): Promise<Product> {
        const product = await this.getProductById(id);
        
        Object.assign(product, updateProductDto);
        const updatedProduct = await this.productRepository.save(product);

        // Clear product cache
        await this.clearProductCache();
        await this.redisService.getClient().del(`product:${id}`);
        
        return updatedProduct;
    }

    async deleteProduct(id: number): Promise<void> {
        const product = await this.getProductById(id);
        await this.productRepository.remove(product);

        // Clear product cache
        await this.clearProductCache();
        await this.redisService.getClient().del(`product:${id}`);
    }

    // Store Settings Management
    async getStoreTitle(): Promise<string> {
        const cachedTitle = await this.redisService.getClient().get('store:title');
        if (cachedTitle) {
            return cachedTitle;
        }

        const storeTitleSetting = await this.storeSettingsRepository.findOne({
            where: { key: 'store_title' }
        });

        const title = storeTitleSetting?.value || 'My Shop';
        
        // Cache for 1 hour
        await this.redisService.getClient().setex('store:title', 3600, title);
        
        return title;
    }

    async updateStoreTitle(updateStoreTitleDto: UpdateStoreTitleDto): Promise<string> {
        let storeTitleSetting = await this.storeSettingsRepository.findOne({
            where: { key: 'store_title' }
        });

        if (storeTitleSetting) {
            storeTitleSetting.value = updateStoreTitleDto.title;
        } else {
            storeTitleSetting = this.storeSettingsRepository.create({
                key: 'store_title',
                value: updateStoreTitleDto.title,
                description: 'The title of the store displayed to customers'
            });
        }

        await this.storeSettingsRepository.save(storeTitleSetting);
        
        // Update cache
        await this.redisService.getClient().setex('store:title', 3600, updateStoreTitleDto.title);
        
        return updateStoreTitleDto.title;
    }

    async getAllStoreSettings(): Promise<StoreSettings[]> {
        return await this.storeSettingsRepository.find({
            order: { key: 'ASC' }
        });
    }

    // Helper method to clear product cache
    private async clearProductCache(): Promise<void> {
        await this.redisService.getClient().del('products:all');
    }

    // // Analytics/Dashboard data
    async getDashboardStats(): Promise<any> {
        const [totalProducts, lowStockProducts] = await Promise.all([
            this.productRepository.count(),
            this.productRepository.count({ where: { stock: 5 } }) // Products with 5 or less stock
        ]);

        return {
            totalProducts,
            lowStockProducts,
            storeTitle: await this.getStoreTitle()
        };
    }
}
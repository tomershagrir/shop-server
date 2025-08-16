// src/catalog/services/ai-analyzer.service.ts
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRedis } from '@nestjs-modules/ioredis';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import Redis from 'ioredis';
import * as crypto from 'crypto';
import { ProductFromCatalog } from '../dto/analyze-catalog-response.dto';
import { CatalogAnalysis, CatalogAnalysisDocument } from '../../schemas/catalog-analysis.schema';
import { RedisService } from '../../redis/redis.service';


@Injectable()
export class AiAnalyzerService {
    private readonly openaiApiKey: string;
    private readonly openaiApiUrl = 'https://api.openai.com/v1/chat/completions';
    
    // Cache TTL settings
    private readonly REDIS_TTL = 24 * 60 * 60; // 24 hours for Redis
    private readonly MONGO_TTL = 3650 * 24 * 60 * 60; // 7 days for MongoDB

    constructor(
        private configService: ConfigService,
        private readonly redis: RedisService,
        @InjectModel(CatalogAnalysis.name) 
        private catalogAnalysisModel: Model<CatalogAnalysisDocument>,
    ) {
        this.openaiApiKey = this.configService.get<string>('OPENAI_API_KEY');
    }

    async analyzeCatalogContent(content: string, fileType: string): Promise<ProductFromCatalog[]> {
        if (!this.openaiApiKey) {
            throw new Error('OpenAI API key is not configured');
        }

        try {
            // Generate cache key based on content hash and file type
            const cacheKey = this.generateCacheKey(content, fileType);
            
            // Try Redis cache first (fastest)
            const cachedResult = await this.getFromRedisCache(cacheKey);
            if (cachedResult) {
                console.log('Cache hit: Redis');
                return cachedResult;
            }

            // Try MongoDB cache (slower but persistent)
            const mongoResult = await this.getFromMongoCache(cacheKey);
            if (mongoResult) {
                console.log('Cache hit: MongoDB');
                // Store back in Redis for faster future access
                await this.storeInRedisCache(cacheKey, mongoResult);
                return mongoResult;
            }

            console.log('Cache miss: Calling OpenAI API');
            
            // No cache hit - analyze with AI
            const prompt = this.buildAnalysisPrompt(content, fileType);
            const response = await this.callOpenAI(prompt);
            const products = this.parseAIResponse(response);
            
            // Find image URLs for products that don't have them
            const productsWithImages = await this.enrichProductsWithImages(products);
            
            // Store results in both caches
            await Promise.all([
                this.storeInRedisCache(cacheKey, productsWithImages),
                this.storeInMongoCache(cacheKey, productsWithImages, content, fileType)
            ]);
            
            return productsWithImages;
        } catch (error) {
            console.error('AI Analysis Error:', error);
            throw new Error(`Failed to analyze catalog: ${error.message}`);
        }
    }

    private generateCacheKey(content: string, fileType: string): string {
        // Create a hash of the content for consistent caching
        const hash = crypto.createHash('sha256')
            .update(content + fileType)
            .digest('hex');
        return `catalog_analysis:${hash}`;
    }

    private async getFromRedisCache(cacheKey: string): Promise<ProductFromCatalog[] | null> {
        try {
            const cached = await this.redis.getClient().get(cacheKey);
            if (cached) {
                return JSON.parse(cached);
            }
            return null;
        } catch (error) {
            console.warn('Redis cache read error:', error.message);
            return null;
        }
    }

    private async storeInRedisCache(cacheKey: string, products: ProductFromCatalog[]): Promise<void> {
        try {
            await this.redis.getClient().setex(cacheKey, this.REDIS_TTL, JSON.stringify(products));
        } catch (error) {
            console.warn('Redis cache write error:', error.message);
        }
    }

    private async getFromMongoCache(cacheKey: string): Promise<ProductFromCatalog[] | null> {
        try {
            const result = await this.catalogAnalysisModel.findOne({
                cacheKey,
                createdAt: { $gte: new Date(Date.now() - this.MONGO_TTL * 1000) }
            }).exec();

            return result ? result.products : null;
        } catch (error) {
            console.warn('MongoDB cache read error:', error.message);
            return null;
        }
    }

    private async storeInMongoCache(
        cacheKey: string,
        products: ProductFromCatalog[],
        originalContent: string,
        fileType: string
    ): Promise<void> {
        try {
            await this.catalogAnalysisModel.findOneAndUpdate(
                { cacheKey },
                {
                    cacheKey,
                    products,
                    fileType,
                    contentHash: crypto.createHash('md5').update(originalContent).digest('hex'),
                    contentSize: originalContent.length,
                    createdAt: new Date(),
                },
                { upsert: true, new: true }
            );
        } catch (error) {
            console.warn('MongoDB cache write error:', error.message);
        }
    }

    // Enhanced image enrichment with caching
    private async enrichProductsWithImages(products: ProductFromCatalog[]): Promise<ProductFromCatalog[]> {
        const productsNeedingImages = products.filter(p => !p.imageUrl || p.imageUrl.trim() === '');
        
        if (productsNeedingImages.length === 0) {
            return products;
        }

        // Create cache key for image search
        const imageSearchKey = this.generateImageSearchCacheKey(productsNeedingImages);
        
        try {
            // Try to get image URLs from cache
            let imageUrls = await this.getImageUrlsFromCache(imageSearchKey);
            
            if (!imageUrls || imageUrls.length === 0) {
                // Cache miss - call AI for image search
                imageUrls = await this.findProductImageUrls(productsNeedingImages);
                
                // Cache the image search results
                await this.cacheImageUrls(imageSearchKey, imageUrls);
            } else {
                console.log('Image URLs cache hit');
            }
            
            // Map the image URLs back to the products
            const enrichedProducts = products.map(product => {
                if (!product.imageUrl || product.imageUrl.trim() === '') {
                    const foundImage = imageUrls.find(img => img.productName === product.name);
                    if (foundImage && foundImage.imageUrl) {
                        return {
                            ...product,
                            imageUrl: foundImage.imageUrl,
                            confidence: Math.min(product.confidence + 0.1, 1.0)
                        };
                    }
                }
                return product;
            });

            return enrichedProducts;
        } catch (error) {
            console.warn('Failed to find product images:', error.message);
            return products;
        }
    }

    private generateImageSearchCacheKey(products: ProductFromCatalog[]): string {
        const productNames = products.map(p => p.name).sort().join('|');
        const hash = crypto.createHash('md5').update(productNames).digest('hex');
        return `image_search:${hash}`;
    }

    private async getImageUrlsFromCache(cacheKey: string): Promise<Array<{productName: string, imageUrl: string}> | null> {
        try {
            const cached = await this.redis.getClient().get(cacheKey);
            return cached ? JSON.parse(cached) : null;
        } catch (error) {
            console.warn('Image URLs cache read error:', error.message);
            return null;
        }
    }

    private async cacheImageUrls(cacheKey: string, imageUrls: Array<{productName: string, imageUrl: string}>): Promise<void> {
        try {
            // Cache image URLs for longer since they're more stable
            await this.redis.getClient().setex(cacheKey, this.REDIS_TTL * 3, JSON.stringify(imageUrls));
        } catch (error) {
            console.warn('Image URLs cache write error:', error.message);
        }
    }

    // Cache invalidation methods
    async invalidateCache(pattern?: string): Promise<number> {
        try {
            const searchPattern = pattern || 'catalog_analysis:*';
            const keys = await this.redis.getClient().keys(searchPattern);
            
            if (keys.length > 0) {
                return await this.redis.getClient().del(...keys);
            }
            return 0;
        } catch (error) {
            console.warn('Cache invalidation error:', error.message);
            return 0;
        }
    }

    async invalidateImageCache(): Promise<number> {
        return this.invalidateCache('image_search:*');
    }

    async invalidateMongoCache(olderThanDays: number = 7): Promise<number> {
        try {
            const cutoffDate = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
            const result = await this.catalogAnalysisModel.deleteMany({
                createdAt: { $lt: cutoffDate }
            });
            return result.deletedCount;
        } catch (error) {
            console.warn('MongoDB cache cleanup error:', error.message);
            return 0;
        }
    }

    // Cache statistics
    async getCacheStats(): Promise<{
        redisConnected: boolean;
        mongoConnected: boolean;
        redisCacheSize: number;
        mongoCacheSize: number;
    }> {
        const stats = {
            redisConnected: false,
            mongoConnected: false,
            redisCacheSize: 0,
            mongoCacheSize: 0,
        };

        try {
            // Check Redis connection and get cache size
            await this.redis.getClient().ping();
            stats.redisConnected = true;
            const keys = await this.redis.getClient().keys('catalog_analysis:*');
            stats.redisCacheSize = keys.length;
        } catch (error) {
            console.warn('Redis stats error:', error.message);
        }

        try {
            // Check MongoDB connection and get cache size
            stats.mongoCacheSize = await this.catalogAnalysisModel.countDocuments();
            stats.mongoConnected = true;
        } catch (error) {
            console.warn('MongoDB stats error:', error.message);
        }

        return stats;
    }

    // Rest of your existing methods remain the same...
    private async findProductImageUrls(products: ProductFromCatalog[]): Promise<Array<{productName: string, imageUrl: string}>> {
        const prompt = this.buildImageSearchPrompt(products);
        
        try {
            const response = await this.callOpenAI(prompt);
            return this.parseImageSearchResponse(response);
        } catch (error) {
            console.warn('Failed to get image URLs from AI:', error.message);
            return [];
        }
    }

    private buildImageSearchPrompt(products: ProductFromCatalog[]): string {
        const productList = products.map(p => `- ${p.name}: ${p.description || 'לא זמין תיאור'}`).join('\n');
        
        return `
You are an expert at finding product images online. For each product listed below, suggest a realistic, publicly available image URL that would be appropriate for an e-commerce store.

INSTRUCTIONS:
1. For each product, find a suitable image URL from common image hosting services
2. Prefer URLs from: unsplash.com, pixabay.com, pexels.com, or similar free image services
3. Use search-friendly URLs (e.g., https://images.unsplash.com/photo-[id]?w=400&h=400)
4. Make sure URLs are realistic and follow actual URL patterns from these services
5. If you can't find a good match, use a placeholder service URL
6. Focus on product photography style images
7. Return ONLY valid JSON array, no additional text

PRODUCT LIST:
${productList}

REQUIRED JSON FORMAT:
[
  {
    "productName": "Product Name Exactly As Listed",
    "imageUrl": "https://images.unsplash.com/photo-1234567890123?w=400&h=400",
    "source": "unsplash"
  }
]

Return only the JSON array:`;
    }

    private parseImageSearchResponse(response: string): Array<{productName: string, imageUrl: string}> {
        try {
            let cleanResponse = response.trim();
            
            // Remove any markdown code block formatting
            cleanResponse = cleanResponse.replace(/```json\n?/g, '').replace(/```\n?/g, '');
            
            // Try to parse as JSON
            let parsed;
            try {
                parsed = JSON.parse(cleanResponse).products;
            } catch (e) {
                // If direct parsing fails, try to extract JSON from the response
                const jsonMatch = cleanResponse.match(/\[[\s\S]*\]/);
                if (jsonMatch) {
                    parsed = JSON.parse(jsonMatch[0]).products;
                } else {
                    throw new Error('No valid JSON found in image search response');
                }
            }

            // Ensure we have an array
            if (!Array.isArray(parsed)) {
                console.warn('Image search response is not an array');
                return [];
            }

            // Validate and clean each image result
            return parsed.map((item: any) => {
                if (item.productName && item.imageUrl && this.isValidImageUrl(item.imageUrl)) {
                    return {
                        productName: item.productName,
                        imageUrl: item.imageUrl
                    };
                }
                return null;
            }).filter(item => item !== null);

        } catch (error) {
            console.error('Failed to parse image search response:', error);
            console.error('Raw response:', response);
            return [];
        }
    }

    private isValidImageUrl(url: string): boolean {
        try {
            const urlObj = new URL(url);
            
            // Check if it's a valid HTTP/HTTPS URL
            if (!['http:', 'https:'].includes(urlObj.protocol)) {
                return false;
            }

            // Check if it looks like an image URL
            const imageDomains = [
                'images.unsplash.com',
                'cdn.pixabay.com',
                'images.pexels.com',
                'picsum.photos',
                'via.placeholder.com',
                'placehold.co',
                'source.unsplash.com'
            ];

            const isFromImageService = imageDomains.some(domain => urlObj.hostname.includes(domain));
            const hasImageExtension = /\.(jpg|jpeg|png|webp|gif)$/i.test(urlObj.pathname);
            
            return isFromImageService || hasImageExtension;
        } catch {
            return false;
        }
    }

    private buildAnalysisPrompt(content: string, fileType: string): string {
        return `
You are an expert product catalog analyzer. Your task is to extract product information from the following ${fileType} catalog content and return it as a valid JSON array.

INSTRUCTIONS:
1. Extract ALL products found in the content
2. For each product, extract: name, description, price, stock (if available), category (if available)
3. Convert prices to numbers (remove currency symbols)
4. If stock is not mentioned, set it to 10 as default
5. Assign a confidence score (0-1) based on how complete the product information is
6. If description is missing, create a brief one based on the product name
7. Handle Hebrew and English text appropriately
8. Do NOT include imageUrl field initially - images will be found separately
9. Return ONLY valid JSON array, no additional text

REQUIRED JSON FORMAT:
[
  {
    "name": "Product Name",
    "description": "Product description",
    "price": 99.99,
    "stock": 10,
    "category": "Category Name",
    "sku": "SKU if available",
    "confidence": 0.95
  }
]

CATALOG CONTENT:
${content.substring(0, 8000)} ${content.length > 8000 ? '...[truncated]' : ''}

Return only the JSON array:`;
    }

    private async callOpenAI(prompt: string): Promise<string> {
        const response = await fetch(this.openaiApiUrl, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${this.openaiApiKey}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                model: 'gpt-4o-mini',
                messages: [
                    {
                        role: 'system',
                        content: 'You are a product catalog analyzer that extracts product information and finds appropriate image URLs. Always return valid JSON only.'
                    },
                    {
                        role: 'user',
                        content: prompt
                    }
                ],
                max_tokens: 4000,
                temperature: 0.1,
                response_format: { type: "json_object" }
            }),
        });

        if (!response.ok) {
            const error = await response.json();
            throw new Error(`OpenAI API error: ${error.error?.message || response.statusText}`);
        }

        const data = await response.json();
        return data.choices[0]?.message?.content || '';
    }

    private parseAIResponse(response: string): ProductFromCatalog[] {
        try {
            let cleanResponse = response.trim();
            
            cleanResponse = cleanResponse.replace(/```json\n?/g, '').replace(/```\n?/g, '');
            
            let parsed;
            try {
                parsed = JSON.parse(cleanResponse);
            } catch (e) {
                const jsonMatch = cleanResponse.match(/\[[\s\S]*\]/);
                if (jsonMatch) {
                    parsed = JSON.parse(jsonMatch[0]);
                } else {
                    throw new Error('No valid JSON found in AI response');
                }
            }

            if (!Array.isArray(parsed)) {
                if (parsed.products && Array.isArray(parsed.products)) {
                    parsed = parsed.products;
                } else {
                    throw new Error('AI response is not an array of products');
                }
            }

            return parsed.map((product: any, index: number) => {
                return this.validateAndCleanProduct(product, index);
            }).filter(product => product !== null);

        } catch (error) {
            console.error('Failed to parse AI response:', error);
            console.error('Raw response:', response);
            throw new Error(`Failed to parse AI analysis results: ${error.message}`);
        }
    }

    private validateAndCleanProduct(product: any, index: number): ProductFromCatalog | null {
        try {
            if (!product.name || typeof product.name !== 'string') {
                console.warn(`Product ${index}: Invalid or missing name`);
                return null;
            }

            if (!product.price || isNaN(parseFloat(product.price))) {
                console.warn(`Product ${index}: Invalid or missing price`);
                return null;
            }

            const cleanProduct: ProductFromCatalog = {
                name: product.name.trim().substring(0, 255),
                description: (product.description || `תיאור עבור ${product.name}`).trim().substring(0, 1000),
                price: parseFloat(product.price),
                stock: product.stock ? parseInt(product.stock) : 10,
                category: product.category?.trim().substring(0, 100),
                sku: product.sku?.trim().substring(0, 50),
                confidence: Math.min(Math.max(parseFloat(product.confidence) || 0.5, 0), 1)
            };

            if (cleanProduct.price < 0) {
                cleanProduct.price = 0;
            }

            if (cleanProduct.stock < 0) {
                cleanProduct.stock = 0;
            }

            return cleanProduct;

        } catch (error) {
            console.warn(`Product ${index}: Validation failed:`, error);
            return null;
        }
    }

    async analyzeWithFallback(content: string, fileType: string): Promise<ProductFromCatalog[]> {
        console.log('Using fallback analysis method');
        
        const products: ProductFromCatalog[] = [];
        const lines = content.split('\n');

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            if (!line) continue;

            const priceMatch = line.match(/(\d+(?:\.\d{2})?)\s*(?:₪|שקל|ILS|NIS|\$)/);
            if (priceMatch) {
                const price = parseFloat(priceMatch[1]);
                const nameMatch = line.split(/[-,|]/)[0]?.trim();
                
                if (nameMatch && nameMatch.length > 2) {
                    products.push({
                        name: nameMatch,
                        description: `תיאור עבור ${nameMatch}`,
                        price: price,
                        stock: 10,
                        confidence: 0.6,
                        imageUrl: `https://via.placeholder.com/400x400/cccccc/666666?text=${encodeURIComponent(nameMatch)}`
                    });
                }
            }
        }

        return products;
    }
}
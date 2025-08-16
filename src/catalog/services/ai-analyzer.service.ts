// src/catalog/services/ai-analyzer.service.ts
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ProductFromCatalog } from '../dto/analyze-catalog-response.dto';

@Injectable()
export class AiAnalyzerService {
    private readonly openaiApiKey: string;
    private readonly openaiApiUrl = 'https://api.openai.com/v1/chat/completions';

    constructor(private configService: ConfigService) {
        this.openaiApiKey = this.configService.get<string>('OPENAI_API_KEY');
    }

    async analyzeCatalogContent(content: string, fileType: string): Promise<ProductFromCatalog[]> {
        if (!this.openaiApiKey) {
            throw new Error('OpenAI API key is not configured');
        }

        try {
            const prompt = this.buildAnalysisPrompt(content, fileType);
            const response = await this.callOpenAI(prompt);
            const products = this.parseAIResponse(response);
            
            // Find image URLs for products that don't have them
            const productsWithImages = await this.enrichProductsWithImages(products);
            
            return productsWithImages;
        } catch (error) {
            console.error('AI Analysis Error:', error);
            throw new Error(`Failed to analyze catalog: ${error.message}`);
        }
    }

    private async enrichProductsWithImages(products: ProductFromCatalog[]): Promise<ProductFromCatalog[]> {
        const productsNeedingImages = products.filter(p => !p.imageUrl || p.imageUrl.trim() === '');
        
        if (productsNeedingImages.length === 0) {
            return products;
        }

        try {
            const imageUrls = await this.findProductImageUrls(productsNeedingImages);
            
            // Map the image URLs back to the products
            const enrichedProducts = products.map(product => {
                if (!product.imageUrl || product.imageUrl.trim() === '') {
                    const foundImage = imageUrls.find(img => img.productName === product.name);
                    if (foundImage && foundImage.imageUrl) {
                        return {
                            ...product,
                            imageUrl: foundImage.imageUrl,
                            confidence: Math.min(product.confidence + 0.1, 1.0) // Boost confidence slightly
                        };
                    }
                }
                return product;
            });

            return enrichedProducts;
        } catch (error) {
            console.warn('Failed to find product images:', error.message);
            return products; // Return original products if image search fails
        }
    }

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
                model: 'gpt-4o-mini', // More cost-effective model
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
                temperature: 0.1, // Low temperature for consistent output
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
            // Clean the response to ensure it's valid JSON
            let cleanResponse = response.trim();
            
            // Remove any markdown code block formatting
            cleanResponse = cleanResponse.replace(/```json\n?/g, '').replace(/```\n?/g, '');
            
            // Try to parse as JSON
            let parsed;
            try {
                parsed = JSON.parse(cleanResponse);
            } catch (e) {
                // If direct parsing fails, try to extract JSON from the response
                const jsonMatch = cleanResponse.match(/\[[\s\S]*\]/);
                if (jsonMatch) {
                    parsed = JSON.parse(jsonMatch[0]);
                } else {
                    throw new Error('No valid JSON found in AI response');
                }
            }

            // Ensure we have an array
            if (!Array.isArray(parsed)) {
                if (parsed.products && Array.isArray(parsed.products)) {
                    parsed = parsed.products;
                } else {
                    throw new Error('AI response is not an array of products');
                }
            }

            // Validate and clean each product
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
            // Validate required fields
            if (!product.name || typeof product.name !== 'string') {
                console.warn(`Product ${index}: Invalid or missing name`);
                return null;
            }

            if (!product.price || isNaN(parseFloat(product.price))) {
                console.warn(`Product ${index}: Invalid or missing price`);
                return null;
            }

            // Clean and validate the product
            const cleanProduct: ProductFromCatalog = {
                name: product.name.trim().substring(0, 255), // Limit name length
                description: (product.description || `תיאור עבור ${product.name}`).trim().substring(0, 1000),
                price: parseFloat(product.price),
                stock: product.stock ? parseInt(product.stock) : 10,
                category: product.category?.trim().substring(0, 100),
                sku: product.sku?.trim().substring(0, 50),
                confidence: Math.min(Math.max(parseFloat(product.confidence) || 0.5, 0), 1)
            };

            // Additional validations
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

    // Fallback method for when OpenAI is not available
    async analyzeWithFallback(content: string, fileType: string): Promise<ProductFromCatalog[]> {
        console.log('Using fallback analysis method');
        
        // Simple regex-based analysis for common patterns
        const products: ProductFromCatalog[] = [];
        const lines = content.split('\n');

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i].trim();
            if (!line) continue;

            // Look for patterns like "Product Name - Price" or "Name,Description,Price"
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
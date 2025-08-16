export interface ProductFromCatalog {
    name: string;
    description: string;
    price: number;
    stock?: number;
    imageUrl?: string;
    category?: string;
    sku?: string;
    confidence: number; // AI confidence score
}

export interface AnalyzeCatalogResponseDto {
    success: boolean;
    message: string;
    totalProductsFound: number;
    productsAnalyzed: ProductFromCatalog[];
    errors: string[];
    processingTime: number;
    fileInfo: {
        filename: string;
        size: number;
        type: string;
    };
}
// src/catalog/schemas/catalog-analysis.schema.ts
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';
import { ProductFromCatalog } from '../catalog/dto/analyze-catalog-response.dto';

export type CatalogAnalysisDocument = CatalogAnalysis & Document;

@Schema({
  timestamps: true,
  collection: 'catalog_analyses'
})
export class CatalogAnalysis {
  @Prop({ required: true, unique: true, index: true })
  cacheKey: string;

  @Prop({ required: true, type: Array })
  products: ProductFromCatalog[];

  @Prop({ required: true })
  fileType: string;

  @Prop({ required: true })
  contentHash: string;

  @Prop({ required: true })
  contentSize: number;

  @Prop({ default: Date.now, expires: 604800 }) // 7 days TTL
  createdAt: Date;

  @Prop({ default: Date.now })
  updatedAt: Date;

  @Prop({ default: 0 })
  accessCount: number;

  @Prop({ default: Date.now })
  lastAccessed: Date;
}

export const CatalogAnalysisSchema = SchemaFactory.createForClass(CatalogAnalysis);

// Indexes for better performance
CatalogAnalysisSchema.index({ cacheKey: 1 });
CatalogAnalysisSchema.index({ createdAt: 1 });
CatalogAnalysisSchema.index({ contentHash: 1 });
CatalogAnalysisSchema.index({ fileType: 1 });

// Middleware to update access tracking
CatalogAnalysisSchema.pre('findOne', function() {
  this.updateOne({}, { 
    $inc: { accessCount: 1 }, 
    $set: { lastAccessed: new Date() } 
  });
});

CatalogAnalysisSchema.pre('findOneAndUpdate', function() {
  this.updateOne({}, { 
    $inc: { accessCount: 1 }, 
    $set: { lastAccessed: new Date() } 
  });
});
// src/app.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProductsModule } from './products/products.module';
import { CartModule } from './cart/cart.module';
import { OrdersModule } from './orders/orders.module';
import { AdminModule } from './admin/admin.module';
import { StoreModule } from './store/store.module';
import { CatalogModule } from './catalog/catalog.module';
import { RedisModule } from './redis/redis.module';
import { Product } from './entity/Product';
import { CartItem } from './entity/Cart';
import { Order } from './entity/Order';
import { StoreSettings } from './entity/StoreSettings';
import { MongooseModule } from '@nestjs/mongoose';

@Module({
    imports: [
        ConfigModule.forRoot({
            isGlobal: true,
        }),
        MongooseModule.forRootAsync({
            imports: [ConfigModule],
            useFactory: async (configService: ConfigService) => ({
              uri: configService.get<string>('MONGODB_URI') || 'mongodb://localhost:27017/catalog_db',
              useNewUrlParser: true,
              useUnifiedTopology: true,
            }),
            inject: [ConfigService],
          }),
        TypeOrmModule.forRoot({
            type: 'postgres',
            host: process.env.DB_HOST || 'localhost',
            port: parseInt(process.env.DB_PORT) || 5432,
            username: process.env.DB_USERNAME || 'postgres',
            password: process.env.DB_PASSWORD || 'your_password',
            database: process.env.DB_DATABASE || 'shop_db',
            entities: [Product, CartItem, Order, StoreSettings],
            synchronize: true,
        }),
        RedisModule.forRoot({
            host: process.env.REDIS_HOST || 'localhost',
            port: parseInt(process.env.REDIS_PORT) || 6380,
            password: process.env.REDIS_PASSWORD || '',
        }),
        ProductsModule,
        CartModule,
        OrdersModule,
        AdminModule,
        StoreModule,
        CatalogModule,
    ],
  
})
export class AppModule {}
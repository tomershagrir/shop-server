// src/store/store.controller.ts
import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { StoreService } from './store.service';

@ApiTags('store')
@Controller('store')
export class StoreController {
    constructor(private readonly storeService: StoreService) {}

    @Get('info')
    @ApiOperation({ summary: 'Get public store information' })
    @ApiResponse({ status: 200, description: 'Store information retrieved successfully' })
    async getStoreInfo() {
        return this.storeService.getStoreInfo();
    }
}
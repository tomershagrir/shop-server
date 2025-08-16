import { IsString, IsNumber, IsUrl, IsOptional, IsNotEmpty, Min } from 'class-validator';

export class AdminCreateProductDto {
    @IsString()
    @IsNotEmpty()
    name: string;

    @IsString()
    @IsNotEmpty()
    description: string;

    @IsNumber()
    @Min(0)
    price: number;

    @IsNumber()
    @Min(0)
    stock: number;

    @IsUrl()
    @IsOptional()
    imageUrl?: string;
}
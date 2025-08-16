import { IsString, IsOptional, IsBoolean } from 'class-validator';

export class UploadCatalogDto {
    @IsString()
    @IsOptional()
    description?: string;

    @IsString()
    @IsOptional()
    overwriteExisting?: string = "false";

    @IsString()
    @IsOptional()
    skipDuplicates?: string = "true";
}
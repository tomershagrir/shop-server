import { IsString, IsNotEmpty, Length } from 'class-validator';

export class UpdateStoreTitleDto {
    @IsString()
    @IsNotEmpty()
    @Length(1, 100)
    title: string;
}

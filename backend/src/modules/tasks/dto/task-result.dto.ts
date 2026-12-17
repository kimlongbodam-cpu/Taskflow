import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from "class-validator";

export class ResultLinkDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  label?: string;

  @IsString()
  @MaxLength(2000)
  @Matches(/^https?:\/\/\S+$/i, { message: "Link phải bắt đầu bằng http:// hoặc https://" })
  url!: string;
}

export class ResultMetricDto {
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  value!: number;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  unit?: string;
}

/** Used for both create and update: every field is optional. */
export class TaskResultDto {
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  note?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ResultLinkDto)
  links?: ResultLinkDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ResultMetricDto)
  metrics?: ResultMetricDto[];
}

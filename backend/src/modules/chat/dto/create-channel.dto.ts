import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from "class-validator";

export class CreateChannelDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  /** Other members (creator is always included). */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(50)
  @IsUUID("4", { each: true })
  memberIds?: string[];
}

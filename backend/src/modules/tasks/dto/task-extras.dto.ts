import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";

export class CreateChecklistItemDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;
}

export class UpdateChecklistItemDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsBoolean()
  isDone?: boolean;
}

export class CreateLabelDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  name!: string;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/)
  color?: string;
}

export class SetTaskLabelsDto {
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  @IsUUID("4", { each: true })
  labelIds!: string[];
}

export class CreateCommentDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  body!: string;
}

export class AddLinkAttachmentDto {
  @IsString()
  @MaxLength(2000)
  @Matches(/^https?:\/\/\S+$/i, { message: "Link phải bắt đầu bằng http:// hoặc https://" })
  url!: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  label?: string;
}

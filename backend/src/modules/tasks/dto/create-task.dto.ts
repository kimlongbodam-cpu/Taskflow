import { TaskPriority } from "@prisma/client";
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateIf,
} from "class-validator";

export class CreateTaskDto {
  @IsString()
  @MinLength(2)
  @MaxLength(240)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  description?: string;

  @IsOptional()
  @IsEnum(TaskPriority)
  priority?: TaskPriority;

  @IsOptional()
  @IsDateString()
  dueAt?: string;

  @IsOptional()
  @IsUUID()
  projectId?: string;

  /**
   * Omit to auto-pick by deadline (nearest unfinished milestone due on/after
   * the task, else the task's week milestone). Pass null for no milestone.
   */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  milestoneId?: string | null;

  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsUUID("4", { each: true })
  assigneeIds!: string[];
}

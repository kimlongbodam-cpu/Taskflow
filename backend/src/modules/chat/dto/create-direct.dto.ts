import { IsUUID } from "class-validator";

export class CreateDirectDto {
  /** The other user to open a 1-1 chat with. */
  @IsUUID("4")
  userId!: string;
}

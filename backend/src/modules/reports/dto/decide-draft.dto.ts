import { IsIn, IsUUID } from "class-validator";

export class DecideDraftDto {
  @IsUUID("4")
  draftId!: string;

  @IsIn(["approved", "rejected"])
  decision!: "approved" | "rejected";
}

import { MembershipStatus, OrganizationRole } from "@prisma/client";
import { IsEnum, IsOptional } from "class-validator";

export class UpdateMemberDto {
  @IsOptional()
  @IsEnum(OrganizationRole)
  role?: OrganizationRole;

  @IsOptional()
  @IsEnum(MembershipStatus)
  status?: MembershipStatus;
}

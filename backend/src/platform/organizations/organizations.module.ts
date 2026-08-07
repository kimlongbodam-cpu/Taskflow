import { Module } from "@nestjs/common";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { AuthModule } from "@/platform/auth/auth.module";
import { OrganizationsController } from "./organizations.controller";

@Module({
  imports: [AuthModule],
  controllers: [OrganizationsController],
  providers: [OrganizationContextGuard, RolesGuard],
})
export class OrganizationsModule {}


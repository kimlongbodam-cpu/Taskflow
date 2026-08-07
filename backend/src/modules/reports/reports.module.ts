import { Module } from "@nestjs/common";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { AuthModule } from "@/platform/auth/auth.module";
import { ReportsController } from "./reports.controller";
import { ReportsService } from "./reports.service";

@Module({
  imports: [AuthModule],
  controllers: [ReportsController],
  providers: [ReportsService, OrganizationContextGuard, RolesGuard],
  exports: [ReportsService],
})
export class ReportsModule {}

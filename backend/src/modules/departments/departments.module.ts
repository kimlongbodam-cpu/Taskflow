import { Module } from "@nestjs/common";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { AuthModule } from "@/platform/auth/auth.module";
import { DepartmentsController } from "./departments.controller";
import { DepartmentsService } from "./departments.service";

@Module({
  imports: [AuthModule],
  controllers: [DepartmentsController],
  providers: [DepartmentsService, OrganizationContextGuard, RolesGuard],
  exports: [DepartmentsService],
})
export class DepartmentsModule {}

import { Module } from "@nestjs/common";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { AuthModule } from "@/platform/auth/auth.module";
import { ProjectsController } from "./projects.controller";
import { ProjectsService } from "./projects.service";

@Module({
  imports: [AuthModule],
  controllers: [ProjectsController],
  providers: [ProjectsService, OrganizationContextGuard, RolesGuard],
  exports: [ProjectsService],
})
export class ProjectsModule {}

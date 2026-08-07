import { Module } from "@nestjs/common";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { AuthModule } from "@/platform/auth/auth.module";
import { AiCenterController } from "./ai-center.controller";
import { AiCenterService } from "./ai-center.service";

@Module({
  imports: [AuthModule],
  controllers: [AiCenterController],
  providers: [AiCenterService, OrganizationContextGuard, RolesGuard],
  exports: [AiCenterService],
})
export class AiModule {}

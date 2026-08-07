import { Module } from "@nestjs/common";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { AuthModule } from "@/platform/auth/auth.module";
import { MembersController } from "./members.controller";
import { MembersService } from "./members.service";

@Module({
  imports: [AuthModule],
  controllers: [MembersController],
  providers: [MembersService, OrganizationContextGuard, RolesGuard],
  exports: [MembersService],
})
export class MembersModule {}

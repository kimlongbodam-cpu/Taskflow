import { Module } from "@nestjs/common";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { AuthModule } from "@/platform/auth/auth.module";
import { RemindersController } from "./reminders.controller";
import { RemindersService } from "./reminders.service";

@Module({
  imports: [AuthModule],
  controllers: [RemindersController],
  providers: [RemindersService, OrganizationContextGuard, RolesGuard],
  exports: [RemindersService],
})
export class RemindersModule {}

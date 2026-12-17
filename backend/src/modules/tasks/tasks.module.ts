import { Module } from "@nestjs/common";
import { OrganizationContextGuard } from "@/common/guards/organization-context.guard";
import { RolesGuard } from "@/common/guards/roles.guard";
import { NotificationsModule } from "@/modules/notifications/notifications.module";
import { RemindersModule } from "@/modules/reminders/reminders.module";
import { AuthModule } from "@/platform/auth/auth.module";
import { TaskExtrasService } from "./task-extras.service";
import { TaskResultsController } from "./task-results.controller";
import { TaskResultsService } from "./task-results.service";
import { TasksController } from "./tasks.controller";
import { TasksService } from "./tasks.service";

@Module({
  imports: [AuthModule, RemindersModule, NotificationsModule],
  controllers: [TasksController, TaskResultsController],
  providers: [
    TasksService,
    TaskExtrasService,
    TaskResultsService,
    OrganizationContextGuard,
    RolesGuard,
  ],
})
export class TasksModule {}

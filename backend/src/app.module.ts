import { MiddlewareConsumer, Module, NestModule } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { RequestIdMiddleware } from "./common/middleware/request-id.middleware";
import { AiModule } from "./modules/ai/ai.module";
import { ChatModule } from "./modules/chat/chat.module";
import { DepartmentsModule } from "./modules/departments/departments.module";
import { MembersModule } from "./modules/members/members.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { ProjectsModule } from "./modules/projects/projects.module";
import { RemindersModule } from "./modules/reminders/reminders.module";
import { ReportsModule } from "./modules/reports/reports.module";
import { TasksModule } from "./modules/tasks/tasks.module";
import { PlatformModule } from "./platform/platform.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
    }),
    PlatformModule,
    TasksModule,
    ProjectsModule,
    ChatModule,
    RemindersModule,
    NotificationsModule,
    DepartmentsModule,
    MembersModule,
    ReportsModule,
    AiModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware).forRoutes("*");
  }
}

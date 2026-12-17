import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { AuthService } from "@/platform/auth/auth.service";
import { TasksService } from "@/modules/tasks/tasks.service";
import { ProjectsService } from "@/modules/projects/projects.service";
import { ChatService } from "@/modules/chat/chat.service";
import { RemindersService } from "@/modules/reminders/reminders.service";
import { NotificationsService } from "@/modules/notifications/notifications.service";
import { DepartmentsService } from "@/modules/departments/departments.service";
import { MembersService } from "@/modules/members/members.service";
import { ReportsService } from "@/modules/reports/reports.service";
import { AiCenterService } from "@/modules/ai/ai-center.service";
import { TaskResultsService } from "@/modules/tasks/task-results.service";
import { WorkerTaskExtrasService } from "./attachments";
import { WorkerRealtimeService } from "./realtime";
import type { Db } from "./db";
import type { Env } from "./types";

/** Hand-wired equivalent of the Nest module graph. Construction is cheap, so build per request. */
export function buildServices(db: Db, env: Env, waitUntil: (p: Promise<unknown>) => void) {
  const prisma = db as never;
  const realtime = new WorkerRealtimeService(env.REALTIME, waitUntil) as never;
  const config = new ConfigService(env as unknown as Record<string, unknown>);
  const reminders = new RemindersService(prisma, realtime);
  const notifications = new NotificationsService(prisma, realtime);
  const extras = new WorkerTaskExtrasService(prisma, env.FILES);
  return {
    auth: new AuthService(prisma, new JwtService() as never, config as never),
    tasks: new TasksService(prisma, reminders, notifications, realtime),
    extras,
    results: new TaskResultsService(prisma, extras as never),
    projects: new ProjectsService(prisma),
    chat: new ChatService(prisma, realtime),
    reminders,
    notifications,
    departments: new DepartmentsService(prisma),
    members: new MembersService(prisma),
    reports: new ReportsService(prisma),
    ai: new AiCenterService(prisma),
  };
}

export type Services = ReturnType<typeof buildServices>;

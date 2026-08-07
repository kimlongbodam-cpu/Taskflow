import { Module } from "@nestjs/common";
import { AuthModule } from "./auth/auth.module";
import { DatabaseModule } from "./database/database.module";
import { HealthModule } from "./health/health.module";
import { OrganizationsModule } from "./organizations/organizations.module";
import { RealtimeModule } from "./realtime/realtime.module";

/**
 * Platform kernel: identity, tenant, health, database, realtime.
 * Feature modules (tasks, projects, chat, …) live under src/modules.
 */
@Module({
  imports: [
    DatabaseModule,
    HealthModule,
    AuthModule,
    OrganizationsModule,
    RealtimeModule,
  ],
  exports: [
    DatabaseModule,
    AuthModule,
    OrganizationsModule,
    RealtimeModule,
  ],
})
export class PlatformModule {}

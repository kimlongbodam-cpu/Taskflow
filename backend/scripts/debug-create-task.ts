import {
  PrismaClient,
  TaskPriority,
  TaskSource,
} from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const org = await prisma.organization.findFirst();
  if (!org) throw new Error("no org");
  const member = await prisma.organizationMember.findFirst({
    where: { organizationId: org.id, status: "ACTIVE" },
  });
  if (!member) throw new Error("no member");
  console.log("org", org.id, "user", member.userId);

  try {
    const task = await prisma.task.create({
      data: {
        organizationId: org.id,
        creatorId: member.userId,
        title: "Direct prisma test",
        priority: TaskPriority.P2,
        dueAt: new Date("2026-08-10T10:00:00.000Z"),
        source: TaskSource.MANUAL,
        assignees: {
          create: [
            {
              organization: { connect: { id: org.id } },
              user: { connect: { id: member.userId } },
              assigner: { connect: { id: member.userId } },
            },
          ],
        },
      },
      include: {
        assignees: {
          select: {
            assignedAt: true,
            user: {
              select: { id: true, name: true, email: true, avatar: true },
            },
          },
        },
        project: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
        checklist: { orderBy: { position: "asc" } },
        creator: { select: { id: true, name: true } },
      },
    });
    console.log("OK task", task.id);

    // also try full transaction like service
    const responseJson = JSON.parse(JSON.stringify(task));
    await prisma.$transaction([
      prisma.auditLog.create({
        data: {
          organizationId: org.id,
          actorType: "USER",
          actorId: member.userId,
          actionType: "task.created",
          entityType: "task",
          entityId: task.id,
          payload: { after: responseJson },
        },
      }),
      prisma.outboxEvent.create({
        data: {
          organizationId: org.id,
          eventType: "task.created",
          aggregateType: "task",
          aggregateId: task.id,
          payload: responseJson,
        },
      }),
      prisma.idempotencyKey.create({
        data: {
          organizationId: org.id,
          userId: member.userId,
          key: `debug-${Date.now()}`,
          route: "POST:/tasks",
          requestHash: "debug",
          responseStatus: 201,
          responseBody: responseJson,
          expiresAt: new Date(Date.now() + 86400000),
        },
      }),
    ]);
    console.log("OK transaction side effects");
  } catch (error) {
    console.error("ERR name", (error as Error).name);
    console.error("ERR message", (error as Error).message);
    console.error("ERR full", error);
  } finally {
    await prisma.$disconnect();
  }
}

void main();

import {
  ChannelType,
  MembershipStatus,
  MessageAuthorType,
  OrganizationRole,
  PrismaClient,
  TaskPriority,
  TaskStatus,
} from "@prisma/client";
import * as bcrypt from "bcrypt";

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash("TeamFlow@123", 12);

  const [minh, lan, bao, ha] = await Promise.all([
    prisma.user.upsert({
      where: { email: "minh@teamflow.local" },
      update: {},
      create: {
        email: "minh@teamflow.local",
        name: "Minh Nguyễn",
        passwordHash,
      },
    }),
    prisma.user.upsert({
      where: { email: "lan@teamflow.local" },
      update: {},
      create: {
        email: "lan@teamflow.local",
        name: "Lan Anh",
        passwordHash,
      },
    }),
    prisma.user.upsert({
      where: { email: "bao@teamflow.local" },
      update: {},
      create: {
        email: "bao@teamflow.local",
        name: "Quốc Bảo",
        passwordHash,
      },
    }),
    prisma.user.upsert({
      where: { email: "ha@teamflow.local" },
      update: {},
      create: {
        email: "ha@teamflow.local",
        name: "Thu Hà",
        passwordHash,
      },
    }),
  ]);

  const organization = await prisma.organization.upsert({
    where: { slug: "teamflow-viet-nam" },
    update: {},
    create: {
      name: "TeamFlow Việt Nam",
      slug: "teamflow-viet-nam",
    },
  });

  await Promise.all([
    prisma.organizationMember.upsert({
      where: {
        organizationId_userId: {
          organizationId: organization.id,
          userId: minh.id,
        },
      },
      update: { role: OrganizationRole.ADMIN, status: MembershipStatus.ACTIVE },
      create: {
        organizationId: organization.id,
        userId: minh.id,
        role: OrganizationRole.ADMIN,
        status: MembershipStatus.ACTIVE,
        joinedAt: new Date(),
      },
    }),
    prisma.organizationMember.upsert({
      where: {
        organizationId_userId: {
          organizationId: organization.id,
          userId: lan.id,
        },
      },
      update: { role: OrganizationRole.MEMBER, status: MembershipStatus.ACTIVE },
      create: {
        organizationId: organization.id,
        userId: lan.id,
        role: OrganizationRole.MEMBER,
        status: MembershipStatus.ACTIVE,
        joinedAt: new Date(),
      },
    }),
    prisma.organizationMember.upsert({
      where: {
        organizationId_userId: {
          organizationId: organization.id,
          userId: bao.id,
        },
      },
      update: { role: OrganizationRole.MANAGER, status: MembershipStatus.ACTIVE },
      create: {
        organizationId: organization.id,
        userId: bao.id,
        role: OrganizationRole.MANAGER,
        status: MembershipStatus.ACTIVE,
        joinedAt: new Date(),
      },
    }),
    prisma.organizationMember.upsert({
      where: {
        organizationId_userId: {
          organizationId: organization.id,
          userId: ha.id,
        },
      },
      update: { role: OrganizationRole.MANAGER, status: MembershipStatus.ACTIVE },
      create: {
        organizationId: organization.id,
        userId: ha.id,
        role: OrganizationRole.MANAGER,
        status: MembershipStatus.ACTIVE,
        joinedAt: new Date(),
      },
    }),
  ]);

  const sales = await prisma.department.upsert({
    where: {
      organizationId_name: {
        organizationId: organization.id,
        name: "Kinh doanh",
      },
    },
    update: { managerId: minh.id },
    create: {
      organizationId: organization.id,
      name: "Kinh doanh",
      managerId: minh.id,
    },
  });

  await prisma.department.upsert({
    where: {
      organizationId_name: {
        organizationId: organization.id,
        name: "Kỹ thuật",
      },
    },
    update: { managerId: bao.id },
    create: {
      organizationId: organization.id,
      name: "Kỹ thuật",
      managerId: bao.id,
    },
  });

  await prisma.department.upsert({
    where: {
      organizationId_name: {
        organizationId: organization.id,
        name: "Nhân sự",
      },
    },
    update: { managerId: ha.id },
    create: {
      organizationId: organization.id,
      name: "Nhân sự",
      managerId: ha.id,
    },
  });

  const existingTask = await prisma.task.findFirst({
    where: {
      organizationId: organization.id,
      title: "Chốt hợp đồng khách Minh Phát",
      deletedAt: null,
    },
  });

  let project = await prisma.project.findFirst({
    where: {
      organizationId: organization.id,
      name: "Website bán hàng Tân Phú",
      deletedAt: null,
    },
  });
  if (!project) {
    project = await prisma.project.create({
      data: {
        organizationId: organization.id,
        departmentId: sales.id,
        ownerId: minh.id,
        name: "Website bán hàng Tân Phú",
        description: "Website thương mại điện tử cho Tân Phú",
        status: "ACTIVE",
        health: "RISK",
        progress: 68,
        startAt: new Date("2026-06-01T00:00:00.000Z"),
        dueAt: new Date("2026-08-28T17:00:00.000Z"),
      },
    });
  }

  const milestoneTitles = [
    { title: "Khảo sát", dueAt: "2026-06-20", done: true, position: 0 },
    { title: "Thiết kế UI", dueAt: "2026-07-15", done: true, position: 1 },
    { title: "Phát triển", dueAt: "2026-08-20", done: false, position: 2 },
    { title: "Kiểm thử", dueAt: "2026-08-26", done: false, position: 3 },
    { title: "Go-live", dueAt: "2026-08-28", done: false, position: 4 },
  ] as const;

  for (const item of milestoneTitles) {
    const existing = await prisma.milestone.findFirst({
      where: {
        organizationId: organization.id,
        projectId: project.id,
        title: item.title,
      },
    });
    if (!existing) {
      await prisma.milestone.create({
        data: {
          organizationId: organization.id,
          projectId: project.id,
          title: item.title,
          dueAt: new Date(`${item.dueAt}T17:00:00.000Z`),
          doneAt: item.done ? new Date(`${item.dueAt}T17:00:00.000Z`) : null,
          position: item.position,
        },
      });
    }
  }

  if (!existingTask) {
    await prisma.task.create({
      data: {
        organizationId: organization.id,
        departmentId: sales.id,
        projectId: project.id,
        creatorId: minh.id,
        title: "Chốt hợp đồng khách Minh Phát",
        description: "Hoàn thiện điều khoản và gửi hợp đồng ký.",
        status: TaskStatus.DOING,
        priority: TaskPriority.P1,
        progress: 80,
        dueAt: new Date("2026-08-04T10:00:00.000Z"),
        assignees: {
          create: {
            organization: { connect: { id: organization.id } },
            user: { connect: { id: lan.id } },
            assigner: { connect: { id: minh.id } },
          },
        },
      },
    });
  }

  const channelDefs = [
    { name: "phòng-kinh-doanh", type: ChannelType.DEPARTMENT },
    { name: "phòng-kỹ-thuật", type: ChannelType.DEPARTMENT },
    { name: "phòng-nhân-sự", type: ChannelType.DEPARTMENT },
    { name: "toàn-công-ty", type: ChannelType.CUSTOM },
  ] as const;

  const users = [minh, lan, bao, ha];
  const channels = [];
  for (const def of channelDefs) {
    let channel = await prisma.channel.findFirst({
      where: {
        organizationId: organization.id,
        name: def.name,
        type: def.type,
      },
    });
    if (!channel) {
      channel = await prisma.channel.create({
        data: {
          organizationId: organization.id,
          name: def.name,
          type: def.type,
          departmentId: def.name === "phòng-kinh-doanh" ? sales.id : null,
        },
      });
    }
    channels.push(channel);

    for (const user of users) {
      await prisma.channelMember.upsert({
        where: {
          organizationId_channelId_userId: {
            organizationId: organization.id,
            channelId: channel.id,
            userId: user.id,
          },
        },
        update: {},
        create: {
          organizationId: organization.id,
          channelId: channel.id,
          userId: user.id,
        },
      });
    }
  }

  const salesChannel = channels.find((c) => c.name === "phòng-kinh-doanh");
  if (salesChannel) {
    const existingMsg = await prisma.message.findFirst({
      where: {
        organizationId: organization.id,
        channelId: salesChannel.id,
        body: { contains: "hợp đồng Minh Phát" },
      },
    });
    if (!existingMsg) {
      await prisma.message.create({
        data: {
          organizationId: organization.id,
          channelId: salesChannel.id,
          authorType: MessageAuthorType.USER,
          authorId: lan.id,
          body: "Minh ơi, mình cần chốt hợp đồng Minh Phát trước 17h hôm nay.",
        },
      });
      await prisma.message.create({
        data: {
          organizationId: organization.id,
          channelId: salesChannel.id,
          authorType: MessageAuthorType.USER,
          authorId: minh.id,
          body: "Ok Lan, mình follow. Ai cần hỗ trợ thêm cứ tag.",
        },
      });
      await prisma.message.create({
        data: {
          organizationId: organization.id,
          channelId: salesChannel.id,
          authorType: MessageAuthorType.USER,
          authorId: bao.id,
          body: "Demo app kho v2 sẵn sàng review khi nào cần.",
        },
      });
    }
  }

  console.log({
    organizationId: organization.id,
    projectId: project.id,
    channels: channels.map((c) => c.name),
    adminEmail: minh.email,
    password: "TeamFlow@123",
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

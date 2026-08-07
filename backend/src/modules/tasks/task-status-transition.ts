import { BadRequestException } from "@nestjs/common";
import { TaskStatus } from "@prisma/client";

const allowedTransitions: Record<TaskStatus, readonly TaskStatus[]> = {
  NEW: [TaskStatus.DOING, TaskStatus.PAUSED],
  DOING: [TaskStatus.REVIEW, TaskStatus.PAUSED],
  REVIEW: [TaskStatus.DOING, TaskStatus.DONE],
  DONE: [],
  PAUSED: [TaskStatus.NEW, TaskStatus.DOING],
};

export function assertTaskStatusTransition(
  current: TaskStatus,
  next: TaskStatus,
) {
  if (current === next) return;
  if (!allowedTransitions[current].includes(next)) {
    throw new BadRequestException({
      code: "INVALID_TASK_STATUS_TRANSITION",
      message: `Không thể chuyển task từ ${current} sang ${next}`,
      details: {
        current,
        next,
        allowed: allowedTransitions[current],
      },
    });
  }
}

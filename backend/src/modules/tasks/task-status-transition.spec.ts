import { BadRequestException } from "@nestjs/common";
import { TaskStatus } from "@prisma/client";
import { assertTaskStatusTransition } from "./task-status-transition";

describe("assertTaskStatusTransition", () => {
  it.each([
    [TaskStatus.NEW, TaskStatus.DOING],
    [TaskStatus.DOING, TaskStatus.REVIEW],
    [TaskStatus.REVIEW, TaskStatus.DONE],
    [TaskStatus.PAUSED, TaskStatus.DOING],
  ])("allows %s -> %s", (current, next) => {
    expect(() => assertTaskStatusTransition(current, next)).not.toThrow();
  });

  it.each([
    [TaskStatus.NEW, TaskStatus.DONE],
    [TaskStatus.DOING, TaskStatus.DONE],
    [TaskStatus.DONE, TaskStatus.DOING],
  ])("rejects %s -> %s", (current, next) => {
    expect(() => assertTaskStatusTransition(current, next)).toThrow(
      BadRequestException,
    );
  });
});

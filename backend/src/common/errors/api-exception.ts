import { HttpException, HttpStatus } from "@nestjs/common";
import type { ErrorCode } from "./error-codes";
import { ErrorCodeHttpStatus } from "./error-codes";

export type ApiExceptionBody = {
  code: ErrorCode | string;
  message: string;
  details?: unknown;
};

/**
 * Throw domain errors with a stable `code` for clients and DEBUG.md.
 *
 * @example
 * throw new ApiException(ErrorCodes.TASK_NOT_FOUND, "Task không tồn tại");
 * throw new ApiException(ErrorCodes.VALIDATION_ERROR, "…", { fields: […] }, 400);
 */
export class ApiException extends HttpException {
  readonly code: string;

  constructor(
    code: ErrorCode | string,
    message: string,
    details?: unknown,
    status?: HttpStatus | number,
  ) {
    const resolvedStatus =
      status ??
      ErrorCodeHttpStatus[code as ErrorCode] ??
      HttpStatus.BAD_REQUEST;
    const body: ApiExceptionBody = {
      code,
      message,
      ...(details === undefined ? {} : { details }),
    };
    super(body, resolvedStatus);
    this.code = code;
  }
}

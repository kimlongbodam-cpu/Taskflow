import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { ErrorCodes } from "../errors/error-codes";

const STATUS_DEFAULT_CODE: Partial<Record<number, string>> = {
  [HttpStatus.BAD_REQUEST]: ErrorCodes.VALIDATION_ERROR,
  [HttpStatus.UNAUTHORIZED]: ErrorCodes.UNAUTHENTICATED,
  [HttpStatus.FORBIDDEN]: ErrorCodes.FORBIDDEN,
  [HttpStatus.NOT_FOUND]: ErrorCodes.RESOURCE_NOT_FOUND,
  [HttpStatus.CONFLICT]: ErrorCodes.CONFLICT,
  [HttpStatus.TOO_MANY_REQUESTS]: "RATE_LIMITED",
};

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger("ApiException");

  catch(exception: unknown, host: ArgumentsHost) {
    const context = host.switchToHttp();
    const request = context.getRequest<Request>();
    const response = context.getResponse<Response>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    const exceptionResponse =
      exception instanceof HttpException ? exception.getResponse() : null;

    let code: string = ErrorCodes.INTERNAL_ERROR;
    let message = "Đã xảy ra lỗi nội bộ";
    let details: unknown;

    if (typeof exceptionResponse === "string") {
      message = exceptionResponse;
      code = STATUS_DEFAULT_CODE[status] ?? code;
    } else if (exceptionResponse && typeof exceptionResponse === "object") {
      const body = exceptionResponse as Record<string, unknown>;
      code =
        typeof body.code === "string"
          ? body.code
          : (STATUS_DEFAULT_CODE[status] ?? code);
      message =
        typeof body.message === "string"
          ? body.message
          : Array.isArray(body.message)
            ? body.message.join("; ")
            : message;
      // class-validator puts field errors in message array; also accept details
      details =
        body.details ??
        (Array.isArray(body.message) ? { validation: body.message } : undefined);
    }

    const requestId = request.requestId ?? "no-request-id";
    const method = request.method ?? "?";
    const path = request.originalUrl ?? request.url ?? "?";
    const userId = request.user?.id ?? "-";
    const orgId =
      request.organization?.id ??
      request.header("X-Organization-Id") ??
      "-";

    const logLine = `${method} ${path} status=${status} code=${code} requestId=${requestId} user=${userId} org=${orgId} msg=${message}`;

    if (status >= 500) {
      this.logger.error(
        logLine,
        exception instanceof Error ? exception.stack : String(exception),
      );
    } else if (status >= 400) {
      this.logger.warn(logLine);
    }

    // Always echo request id for clients that only read headers
    response.setHeader("X-Request-Id", requestId);

    response.status(status).json({
      error: {
        code,
        message,
        ...(details === undefined ? {} : { details }),
      },
      meta: {
        requestId,
      },
    });
  }
}

// Minimal stand-in for the parts of @nestjs/common the backend services use.
// The Worker never boots Nest; services are constructed by hand in src/services.ts.

export enum HttpStatus {
  OK = 200,
  CREATED = 201,
  NO_CONTENT = 204,
  BAD_REQUEST = 400,
  UNAUTHORIZED = 401,
  PAYMENT_REQUIRED = 402,
  FORBIDDEN = 403,
  NOT_FOUND = 404,
  METHOD_NOT_ALLOWED = 405,
  CONFLICT = 409,
  GONE = 410,
  PAYLOAD_TOO_LARGE = 413,
  UNPROCESSABLE_ENTITY = 422,
  TOO_MANY_REQUESTS = 429,
  INTERNAL_SERVER_ERROR = 500,
  SERVICE_UNAVAILABLE = 503,
}

export class HttpException extends Error {
  constructor(
    private readonly response: string | Record<string, unknown>,
    private readonly status: number,
  ) {
    super(typeof response === "string" ? response : String((response as { message?: unknown }).message ?? "Http Exception"));
  }
  getStatus() {
    return this.status;
  }
  getResponse() {
    return this.response;
  }
}

function make(status: number, error: string) {
  return class extends HttpException {
    constructor(body?: string | Record<string, unknown>) {
      super(
        body === undefined
          ? { statusCode: status, message: error }
          : typeof body === "string"
            ? { statusCode: status, message: body, error }
            : body,
        status,
      );
    }
  };
}

export const BadRequestException = make(400, "Bad Request");
export const UnauthorizedException = make(401, "Unauthorized");
export const ForbiddenException = make(403, "Forbidden");
export const NotFoundException = make(404, "Not Found");
export const ConflictException = make(409, "Conflict");
export const UnprocessableEntityException = make(422, "Unprocessable Entity");
export const InternalServerErrorException = make(500, "Internal Server Error");

export const Injectable = (): ClassDecorator => () => undefined;

export class Logger {
  constructor(private readonly context = "App") {}
  log(...args: unknown[]) {
    console.log(`[${this.context}]`, ...args);
  }
  debug(..._args: unknown[]) {}
  verbose(..._args: unknown[]) {}
  warn(...args: unknown[]) {
    console.warn(`[${this.context}]`, ...args);
  }
  error(...args: unknown[]) {
    console.error(`[${this.context}]`, ...args);
  }
}

export interface OnModuleInit {
  onModuleInit(): unknown;
}
export interface OnModuleDestroy {
  onModuleDestroy(): unknown;
}

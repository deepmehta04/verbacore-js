import type {
  ApiErrorBody,
  ErrorCode,
  ErrorDetail,
  RateLimitInfo,
  ResponseMetadata,
} from './types.js';

const ERROR_CODES: ReadonlySet<string> = new Set<ErrorCode>([
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'RATE_LIMITED',
  'AI_PROVIDER_NOT_CONFIGURED',
  'AI_PROVIDER_ERROR',
  'AI_PROVIDER_TIMEOUT',
  'AI_PROVIDER_RATE_LIMIT',
  'CONCURRENCY_LIMIT_EXCEEDED',
  'SERVICE_UNAVAILABLE',
  'INPUT_TOO_LARGE',
  'INTERNAL_ERROR',
]);

const STATUS_MESSAGES: Readonly<Record<number, string>> = {
  400: 'VerbaCore request validation failed (HTTP 400)',
  401: 'VerbaCore authentication failed (HTTP 401)',
  403: 'VerbaCore request was forbidden (HTTP 403)',
  404: 'VerbaCore endpoint not found (HTTP 404)',
  413: 'VerbaCore request or input is too large (HTTP 413)',
  429: 'VerbaCore rate limit exceeded (HTTP 429)',
  502: 'VerbaCore AI provider error (HTTP 502)',
  503: 'VerbaCore service unavailable (HTTP 503)',
  504: 'VerbaCore request timed out (HTTP 504)',
};

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && ERROR_CODES.has(value);
}

export interface VerbaCoreErrorOptions {
  message: string;
  statusCode?: number;
  code?: ErrorCode;
  details?: ErrorDetail[];
  requestId?: string;
  rateLimit?: RateLimitInfo;
  retryAfter?: number;
  cause?: unknown;
}

interface ErrorInput {
  message: string;
  statusCode?: number | undefined;
  code?: ErrorCode | undefined;
  details?: ErrorDetail[] | undefined;
  requestId?: string | undefined;
  rateLimit?: RateLimitInfo | undefined;
  retryAfter?: number | undefined;
  cause?: unknown;
}

function buildErrorOptions(input: ErrorInput): VerbaCoreErrorOptions {
  const options: VerbaCoreErrorOptions = { message: input.message };
  if (input.statusCode !== undefined) options.statusCode = input.statusCode;
  if (input.code !== undefined) options.code = input.code;
  if (input.details !== undefined) options.details = input.details;
  if (input.requestId !== undefined) options.requestId = input.requestId;
  if (input.rateLimit !== undefined) options.rateLimit = input.rateLimit;
  if (input.retryAfter !== undefined) options.retryAfter = input.retryAfter;
  if (input.cause !== undefined) options.cause = input.cause;
  return options;
}

export class VerbaCoreError extends Error {
  public override readonly name: string = 'VerbaCoreError';
  public readonly statusCode: number | undefined;
  public readonly code: ErrorCode | undefined;
  public readonly details: ErrorDetail[] | undefined;
  public readonly requestId: string | undefined;
  public readonly rateLimit: RateLimitInfo | undefined;
  public readonly retryAfter: number | undefined;

  constructor(options: VerbaCoreErrorOptions) {
    super(options.message, options.cause === undefined ? undefined : { cause: options.cause });
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.details = options.details;
    this.requestId = options.requestId;
    this.rateLimit = options.rateLimit;
    this.retryAfter = options.retryAfter;
  }

  static fromApiError(
    body: ApiErrorBody,
    statusCode?: number,
    metadata?: ResponseMetadata,
  ): VerbaCoreError {
    const { code, message, details, requestId } = body.error;
    const options = buildErrorOptions({
      message,
      code: isErrorCode(code) ? code : undefined,
      details,
      requestId: requestId ?? metadata?.requestId,
      statusCode,
      rateLimit: metadata?.rateLimit,
      retryAfter: metadata?.retryAfter,
    });

    switch (options.code) {
      case 'UNAUTHORIZED':
      case 'FORBIDDEN':
        return new VerbaCoreAuthenticationError(options);
      case 'VALIDATION_ERROR':
      case 'INPUT_TOO_LARGE':
        return new VerbaCoreValidationError(options);
      case 'RATE_LIMITED':
      case 'AI_PROVIDER_RATE_LIMIT':
        return new VerbaCoreRateLimitError(options);
      case 'AI_PROVIDER_TIMEOUT':
        return new VerbaCoreTimeoutError(options);
      case 'AI_PROVIDER_NOT_CONFIGURED':
      case 'CONCURRENCY_LIMIT_EXCEEDED':
      case 'SERVICE_UNAVAILABLE':
        return new VerbaCoreServiceUnavailableError(options);
      default:
        return new VerbaCoreError(options);
    }
  }
}

export function createHttpError(statusCode: number, metadata?: ResponseMetadata): VerbaCoreError {
  const options = buildErrorOptions({
    message: STATUS_MESSAGES[statusCode] ?? `VerbaCore request failed (HTTP ${String(statusCode)})`,
    statusCode,
    requestId: metadata?.requestId,
    rateLimit: metadata?.rateLimit,
    retryAfter: metadata?.retryAfter,
  });

  switch (statusCode) {
    case 400:
    case 413:
      return new VerbaCoreValidationError(options);
    case 401:
    case 403:
      return new VerbaCoreAuthenticationError(options);
    case 429:
      return new VerbaCoreRateLimitError(options);
    case 503:
      return new VerbaCoreServiceUnavailableError(options);
    case 504:
      return new VerbaCoreTimeoutError(options);
    default:
      return new VerbaCoreError(options);
  }
}

export function createResponseError(
  message: string,
  statusCode: number,
  metadata?: ResponseMetadata,
): VerbaCoreError {
  return new VerbaCoreError(
    buildErrorOptions({
      message,
      statusCode,
      requestId: metadata?.requestId,
      rateLimit: metadata?.rateLimit,
      retryAfter: metadata?.retryAfter,
    }),
  );
}

export class VerbaCoreAuthenticationError extends VerbaCoreError {
  public override readonly name = 'VerbaCoreAuthenticationError';
}

export class VerbaCoreValidationError extends VerbaCoreError {
  public override readonly name = 'VerbaCoreValidationError';
}

export class VerbaCoreRateLimitError extends VerbaCoreError {
  public override readonly name = 'VerbaCoreRateLimitError';
}

export class VerbaCoreTimeoutError extends VerbaCoreError {
  public override readonly name = 'VerbaCoreTimeoutError';
}

export class VerbaCoreServiceUnavailableError extends VerbaCoreError {
  public override readonly name = 'VerbaCoreServiceUnavailableError';
}

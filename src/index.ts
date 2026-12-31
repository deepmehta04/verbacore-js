export { VerbaCore, DEFAULT_BASE_URL, DEFAULT_TIMEOUT_MS } from './client.js';
export {
  VerbaCoreError,
  VerbaCoreAuthenticationError,
  VerbaCoreValidationError,
  VerbaCoreRateLimitError,
  VerbaCoreTimeoutError,
  VerbaCoreServiceUnavailableError,
} from './errors.js';
export type { VerbaCoreErrorOptions } from './errors.js';
export type {
  ApiErrorBody,
  ClientOptions,
  ErrorCode,
  ErrorDetail,
  QaRequest,
  QaResponse,
  RateLimitInfo,
  RequestOptions,
  ResponseMetadata,
  SummarizeRequest,
  SummarizeResponse,
  SummarizeStyle,
  TranslateRequest,
  TranslateResponse,
  TransportResponse,
} from './types.js';

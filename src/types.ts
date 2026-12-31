export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'AI_PROVIDER_NOT_CONFIGURED'
  | 'AI_PROVIDER_ERROR'
  | 'AI_PROVIDER_TIMEOUT'
  | 'AI_PROVIDER_RATE_LIMIT'
  | 'CONCURRENCY_LIMIT_EXCEEDED'
  | 'SERVICE_UNAVAILABLE'
  | 'INPUT_TOO_LARGE'
  | 'INTERNAL_ERROR';

export interface ErrorDetail {
  path: string;
  message: string;
}

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: ErrorDetail[];
    requestId?: string;
  };
}

export interface ClientOptions {
  apiKey: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
}

export interface RequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface RateLimitInfo {
  limit?: number;
  remaining?: number;
  reset?: number;
}

export interface ResponseMetadata {
  status: number;
  requestId?: string;
  rateLimit?: RateLimitInfo;
  retryAfter?: number;
}

export interface TransportResponse<T> {
  data: T;
  meta: ResponseMetadata;
}

export type SummarizeStyle = 'concise' | 'detailed' | 'bullet_points';

export interface SummarizeRequest {
  text: string;
  maxLength?: number;
  style?: SummarizeStyle;
  language?: string;
}

export interface SummarizeResponse {
  summary: string;
  originalLength: number;
  summaryLength: number;
  provider: string;
  model: string;
}

export interface TranslateRequest {
  text: string;
  sourceLanguage?: string;
  targetLanguage: string;
}

export interface TranslateResponse {
  translatedText: string;
  sourceLanguage: string;
  targetLanguage: string;
  provider: string;
  model: string;
}

export interface QaRequest {
  context: string;
  question: string;
  maxAnswerLength?: number;
}

export interface QaResponse {
  answer: string;
  isAnswerable: boolean;
  supportingQuotes: string[];
  provider: string;
  model: string;
}

import {
  createHttpError,
  createResponseError,
  isErrorCode,
  VerbaCoreError,
  VerbaCoreTimeoutError,
} from './errors.js';
import type { ApiErrorBody, ErrorDetail, RateLimitInfo, ResponseMetadata } from './types.js';
import type {
  ClientOptions,
  QaRequest,
  QaResponse,
  RequestOptions,
  SummarizeRequest,
  SummarizeResponse,
  TranslateRequest,
  TranslateResponse,
  TransportResponse,
} from './types.js';

export const DEFAULT_BASE_URL = 'https://verbacore.onrender.com';
export const DEFAULT_TIMEOUT_MS = 70_000;

function normalizeBaseUrl(value: string): string {
  const trimmed = value.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new TypeError('`baseUrl` must be a valid http or https URL');
  }
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.username !== '' ||
    url.password !== '' ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    throw new TypeError('`baseUrl` must be a valid http or https URL without credentials or query');
  }
  return trimmed.replace(/\/+$/, '');
}

function validateApiKey(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError('`apiKey` must be a non-empty string');
  }
  return value;
}

function validateTimeoutMs(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value <= 0
  ) {
    throw new TypeError('`timeoutMs` must be a positive integer (milliseconds)');
  }
  return value;
}

function resolveFetch(fetchImpl: typeof globalThis.fetch | undefined): typeof globalThis.fetch {
  const resolved = fetchImpl ?? globalThis.fetch;
  if (typeof resolved !== 'function') {
    throw new TypeError(
      'A fetch implementation is required (provide `fetch` or use Node.js >= 20)',
    );
  }
  return resolved;
}

interface ResolvedClientConfig {
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  fetchImpl: typeof globalThis.fetch;
}

function buildRequestUrl(baseUrl: string, path: string): string {
  if (
    typeof path !== 'string' ||
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.includes('?') ||
    path.includes('#') ||
    path.includes('\\')
  ) {
    throw new TypeError('`path` must be a relative URL path without query or fragment');
  }

  const base = new URL(baseUrl);
  const prefix = base.pathname.replace(/\/+$/, '');
  const url = new URL(`${base.origin}${prefix}${path}`);
  if (url.origin !== base.origin || url.pathname !== `${prefix}${path}`) {
    throw new TypeError('Invalid request path');
  }
  return url.toString();
}

function serializeRequestBody(body: unknown): string {
  if (body === undefined) {
    throw new TypeError('Request body is required');
  }
  try {
    return JSON.stringify(body);
  } catch {
    throw new TypeError('Request body is not JSON-serializable');
  }
}

function parseNonNegativeInteger(value: string | null): number | undefined {
  if (value === null) return undefined;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

function parseRetryAfter(value: string | null): number | undefined {
  if (value === null) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    return parseNonNegativeInteger(trimmed);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isNaN(dateMs)) return undefined;
  return Math.max(0, Math.ceil((dateMs - Date.now()) / 1000));
}

function parseRateLimitHeaders(headers: Headers): RateLimitInfo | undefined {
  const limit = parseNonNegativeInteger(headers.get('ratelimit-limit'));
  const remaining = parseNonNegativeInteger(headers.get('ratelimit-remaining'));
  const reset = parseNonNegativeInteger(headers.get('ratelimit-reset'));
  if (limit === undefined && remaining === undefined && reset === undefined) {
    return undefined;
  }
  const info: RateLimitInfo = {};
  if (limit !== undefined) info.limit = limit;
  if (remaining !== undefined) info.remaining = remaining;
  if (reset !== undefined) info.reset = reset;
  return info;
}

function extractResponseMetadata(response: Response): ResponseMetadata {
  const headers = response.headers;
  const requestId = headers.get('x-request-id')?.trim();
  const rateLimit = parseRateLimitHeaders(headers);
  const retryAfter = parseRetryAfter(headers.get('retry-after'));

  const metadata: ResponseMetadata = { status: response.status };
  if (requestId !== undefined && requestId !== '') metadata.requestId = requestId;
  if (rateLimit !== undefined) metadata.rateLimit = rateLimit;
  if (retryAfter !== undefined) metadata.retryAfter = retryAfter;
  return metadata;
}

function parseApiErrorBody(value: unknown): ApiErrorBody | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const root = value as Record<string, unknown>;
  const error = root.error;
  if (typeof error !== 'object' || error === null) return undefined;
  const record = error as Record<string, unknown>;
  const { code, message, details, requestId } = record;
  if (!isErrorCode(code) || typeof message !== 'string' || message.length === 0) {
    return undefined;
  }

  const body: ApiErrorBody = { error: { code, message } };

  if (Array.isArray(details)) {
    const parsedDetails: ErrorDetail[] = [];
    for (const entry of details) {
      if (typeof entry !== 'object' || entry === null) continue;
      const detail = entry as Record<string, unknown>;
      if (typeof detail.path === 'string' && typeof detail.message === 'string') {
        parsedDetails.push({ path: detail.path, message: detail.message });
      }
    }
    if (parsedDetails.length > 0) body.error.details = parsedDetails;
  }

  if (typeof requestId === 'string' && requestId.trim() !== '') {
    body.error.requestId = requestId.trim();
  }
  return body;
}

function errorFromResponse(
  status: number,
  text: string,
  metadata: ResponseMetadata,
): VerbaCoreError {
  let parsed: unknown;
  try {
    parsed = text.trim() === '' ? undefined : (JSON.parse(text) as unknown);
  } catch {
    return createHttpError(status, metadata);
  }

  const body = parseApiErrorBody(parsed);
  if (body === undefined) {
    return createHttpError(status, metadata);
  }
  return VerbaCoreError.fromApiError(body, status, metadata);
}

function malformedResponseError(status: number, metadata: ResponseMetadata): VerbaCoreError {
  return createResponseError('Malformed JSON response from VerbaCore', status, metadata);
}

function toCallerCancellation(reason: unknown): Error {
  if (reason instanceof Error) return reason;
  return new DOMException('This operation was aborted', 'AbortError');
}

function timeoutError(timeoutMs: number): VerbaCoreTimeoutError {
  return new VerbaCoreTimeoutError({
    message: `VerbaCore request timed out after ${String(timeoutMs)} ms`,
  });
}

export class VerbaCore {
  readonly #config: ResolvedClientConfig;

  constructor(options: ClientOptions) {
    const input: unknown = options;
    if (input === null || typeof input !== 'object') {
      throw new TypeError('Client options must be an object');
    }

    const config = input as {
      apiKey?: unknown;
      baseUrl?: unknown;
      timeoutMs?: unknown;
      fetch?: unknown;
    };

    const apiKey = validateApiKey(config.apiKey);

    const baseUrl = config.baseUrl === undefined ? DEFAULT_BASE_URL : config.baseUrl;
    if (typeof baseUrl !== 'string') {
      throw new TypeError('`baseUrl` must be a string');
    }
    const timeoutMs = validateTimeoutMs(config.timeoutMs ?? DEFAULT_TIMEOUT_MS);

    if (config.fetch !== undefined && typeof config.fetch !== 'function') {
      throw new TypeError('`fetch` must be a function');
    }
    const fetchImpl = resolveFetch(config.fetch as typeof globalThis.fetch | undefined);

    this.#config = { apiKey, baseUrl: normalizeBaseUrl(baseUrl), timeoutMs, fetchImpl };
  }

  get baseUrl(): string {
    return this.#config.baseUrl;
  }

  get timeoutMs(): number {
    return this.#config.timeoutMs;
  }

  async summarize(input: SummarizeRequest, options?: RequestOptions): Promise<SummarizeResponse> {
    return (await this.requestJson<SummarizeResponse>('/api/v1/summarize', input, options)).data;
  }

  async translate(input: TranslateRequest, options?: RequestOptions): Promise<TranslateResponse> {
    return (await this.requestJson<TranslateResponse>('/api/v1/translate', input, options)).data;
  }

  async qa(input: QaRequest, options?: RequestOptions): Promise<QaResponse> {
    return (await this.requestJson<QaResponse>('/api/v1/qa', input, options)).data;
  }

  protected async requestJson<T>(
    path: string,
    body: unknown,
    options?: RequestOptions,
  ): Promise<TransportResponse<T>> {
    const requestUrl = buildRequestUrl(this.#config.baseUrl, path);
    const serializedBody = serializeRequestBody(body);
    const timeoutMs =
      options?.timeoutMs === undefined
        ? this.#config.timeoutMs
        : validateTimeoutMs(options.timeoutMs);
    const callerSignal = options?.signal;

    if (callerSignal?.aborted) {
      throw toCallerCancellation(callerSignal.reason);
    }

    const timeoutController = new AbortController();
    const state = { timedOut: false };
    let timer: ReturnType<typeof setTimeout> | undefined;

    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        state.timedOut = true;
        timeoutController.abort();
        reject(timeoutError(timeoutMs));
      }, timeoutMs);
    });
    void timeoutPromise.catch(() => undefined);

    const onCallerAbort = () => {
      const reason: unknown = callerSignal?.reason;
      timeoutController.abort(reason);
    };
    callerSignal?.addEventListener('abort', onCallerAbort, { once: true });

    try {
      const fetchPromise = Promise.resolve().then(() =>
        this.#config.fetchImpl(requestUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.#config.apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: serializedBody,
          signal: timeoutController.signal,
        }),
      );
      void fetchPromise.catch(() => undefined);

      let response: Response;
      try {
        response = await Promise.race([fetchPromise, timeoutPromise]);
      } catch {
        if (callerSignal?.aborted) throw toCallerCancellation(callerSignal.reason);
        if (state.timedOut) throw timeoutError(timeoutMs);
        throw new VerbaCoreError({ message: 'Network request failed' });
      }

      let text: string;
      try {
        text = await Promise.race([response.text(), timeoutPromise]);
      } catch {
        if (callerSignal?.aborted) throw toCallerCancellation(callerSignal.reason);
        if (state.timedOut) throw timeoutError(timeoutMs);
        throw new VerbaCoreError({ message: 'Network response read failed' });
      }

      const metadata = extractResponseMetadata(response);
      if (!response.ok) {
        throw errorFromResponse(response.status, text, metadata);
      }

      let data: unknown;
      try {
        if (text.trim().length === 0) throw new SyntaxError('Empty response body');
        data = JSON.parse(text) as unknown;
      } catch {
        throw malformedResponseError(response.status, metadata);
      }

      return { data: data as T, meta: metadata };
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    }
  }
}

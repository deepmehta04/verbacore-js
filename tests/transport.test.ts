import { describe, expect, it, vi } from 'vitest';

import {
  VerbaCore,
  VerbaCoreAuthenticationError,
  VerbaCoreError,
  VerbaCoreRateLimitError,
  VerbaCoreServiceUnavailableError,
  VerbaCoreTimeoutError,
  VerbaCoreValidationError,
} from '../src/index.js';
import type { RequestOptions, TransportResponse } from '../src/index.js';

const API_KEY = 'vb_live_test_secret_key_1234567890';

class TestClient extends VerbaCore {
  send<T>(path: string, body: unknown, options?: RequestOptions): Promise<TransportResponse<T>> {
    return this.requestJson<T>(path, body, options);
  }
}

interface FetchCall {
  url: string;
  init: RequestInit | undefined;
}

function makeFetch(respond: (init: RequestInit | undefined) => Response | Promise<Response>) {
  const calls: FetchCall[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    return respond(init);
  };
  return { fetchImpl, calls };
}

function headersOf(init: RequestInit | undefined): Record<string, string> {
  if (init?.headers === undefined) return {};
  return init.headers as Record<string, string>;
}

function jsonResponse(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function textResponse(
  text: string,
  status: number,
  headers: Record<string, string> = {},
): Response {
  return new Response(text, { status, headers });
}

function errorResponse(
  code: string,
  message: string,
  status: number,
  headers: Record<string, string> = {},
  extra: Record<string, unknown> = {},
): Response {
  return jsonResponse({ error: { code, message, ...extra } }, status, headers);
}

function expectNoKey(value: unknown): void {
  const parts: string[] = [];
  if (value instanceof Error) {
    parts.push(value.name, value.message);
    const cause = (value as Error & { cause?: unknown }).cause;
    if (cause !== undefined) {
      parts.push(
        cause instanceof Error ? `${cause.name}: ${cause.message}` : JSON.stringify(cause),
      );
    }
  }
  parts.push(JSON.stringify(value));
  expect(parts.join(' ')).not.toContain(API_KEY);
}

describe('HTTP request construction', () => {
  it('injects the bearer key and JSON headers and serializes the body', async () => {
    const { fetchImpl, calls } = makeFetch(() =>
      jsonResponse({ ok: true }, 200, { 'X-Request-Id': 'req-ok' }),
    );
    const client = new TestClient({
      apiKey: API_KEY,
      baseUrl: 'https://example.test/api/',
      fetch: fetchImpl,
    });

    const result = await client.send<{ ok: boolean }>('/v1/summarize', {
      text: 'héllo',
      nested: { count: 2 },
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://example.test/api/v1/summarize');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(headersOf(calls[0]?.init)).toEqual({
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    });
    expect(calls[0]?.init?.body).toBe('{"text":"héllo","nested":{"count":2}}');
    expect(result.data).toEqual({ ok: true });
    expect(result.meta).toEqual({ status: 200, requestId: 'req-ok' });
  });

  it('rejects unsafe paths and unserializable bodies before calling fetch', async () => {
    const { fetchImpl, calls } = makeFetch(() => jsonResponse({}));
    const client = new TestClient({ apiKey: API_KEY, fetch: fetchImpl });

    await expect(client.send('https://evil.test/steal', {})).rejects.toThrow(/path/);
    await expect(client.send('/../escape', {})).rejects.toThrow(/path/);
    await expect(client.send('/v1/x?secret=1', {})).rejects.toThrow(/path/);
    await expect(client.send('/v1/x', undefined)).rejects.toThrow(/body/);

    const circular: Record<string, unknown> = {};
    circular.self = circular;
    await expect(client.send('/v1/x', circular)).rejects.toThrow(/JSON-serializable/);
    expect(calls).toHaveLength(0);
  });

  it('rejects invalid per-request timeout overrides before calling fetch', async () => {
    const { fetchImpl, calls } = makeFetch(() => jsonResponse({}));
    const client = new TestClient({ apiKey: API_KEY, fetch: fetchImpl });

    await expect(client.send('/v1/x', {}, { timeoutMs: 0 })).rejects.toThrow(/timeoutMs/);
    expect(calls).toHaveLength(0);
  });
});

describe('successful response handling', () => {
  it('parses JSON and extracts X-Request-Id and rate-limit metadata', async () => {
    const { fetchImpl } = makeFetch(() =>
      jsonResponse({ answer: 'yes' }, 200, {
        'X-Request-Id': 'req-200',
        'RateLimit-Limit': '60',
        'RateLimit-Remaining': '59',
        'RateLimit-Reset': '1800000000',
      }),
    );
    const client = new TestClient({ apiKey: API_KEY, fetch: fetchImpl });

    const result = await client.send<{ answer: string }>('/v1/x', {});
    expect(result.data).toEqual({ answer: 'yes' });
    expect(result.meta).toEqual({
      status: 200,
      requestId: 'req-200',
      rateLimit: { limit: 60, remaining: 59, reset: 1800000000 },
    });
  });

  it('rejects malformed or non-JSON success responses without echoing the body', async () => {
    const secretBody = `<html>error with ${API_KEY}</html>`;
    const { fetchImpl } = makeFetch(() =>
      textResponse(secretBody, 200, { 'X-Request-Id': 'req-html' }),
    );
    const client = new TestClient({ apiKey: API_KEY, fetch: fetchImpl });

    await expect(client.send('/v1/x', {})).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreError);
      const e = err as VerbaCoreError;
      expect(e.statusCode).toBe(200);
      expect(e.requestId).toBe('req-html');
      expect(e.message).toMatch(/Malformed JSON/);
      expectNoKey(e);
      return true;
    });

    const emptyFetch = makeFetch(() => textResponse('', 200));
    const emptyClient = new TestClient({ apiKey: API_KEY, fetch: emptyFetch.fetchImpl });
    await expect(emptyClient.send('/v1/x', {})).rejects.toThrow(/Malformed JSON/);
  });
});

describe('frozen error code and HTTP status mapping', () => {
  it('maps 400 VALIDATION_ERROR with details and request ID', async () => {
    const { fetchImpl } = makeFetch(() =>
      errorResponse(
        'VALIDATION_ERROR',
        'Request validation failed',
        400,
        {},
        {
          details: [{ path: 'text', message: 'must not be empty' }],
          requestId: 'body-req-400',
        },
      ),
    );
    const client = new TestClient({ apiKey: API_KEY, fetch: fetchImpl });

    await expect(client.send('/v1/x', {})).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreValidationError);
      const e = err as VerbaCoreValidationError;
      expect(e.code).toBe('VALIDATION_ERROR');
      expect(e.statusCode).toBe(400);
      expect(e.message).toBe('Request validation failed');
      expect(e.details).toEqual([{ path: 'text', message: 'must not be empty' }]);
      expect(e.requestId).toBe('body-req-400');
      return true;
    });
  });

  it('maps 401 UNAUTHORIZED without leaking the API key', async () => {
    const { fetchImpl } = makeFetch(() =>
      errorResponse('UNAUTHORIZED', 'Invalid API key', 401, { 'X-Request-Id': 'req-401' }),
    );
    const client = new TestClient({ apiKey: API_KEY, fetch: fetchImpl });

    await expect(client.send('/v1/x', {})).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreAuthenticationError);
      const e = err as VerbaCoreAuthenticationError;
      expect(e.code).toBe('UNAUTHORIZED');
      expect(e.statusCode).toBe(401);
      expect(e.requestId).toBe('req-401');
      expectNoKey(e);
      return true;
    });
  });

  it('maps 413 INPUT_TOO_LARGE to the validation error class', async () => {
    const { fetchImpl } = makeFetch(() =>
      errorResponse('INPUT_TOO_LARGE', 'Request body is too large', 413),
    );
    const client = new TestClient({ apiKey: API_KEY, fetch: fetchImpl });

    await expect(client.send('/v1/x', {})).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreValidationError);
      const e = err as VerbaCoreValidationError;
      expect(e.code).toBe('INPUT_TOO_LARGE');
      expect(e.statusCode).toBe(413);
      return true;
    });
  });

  it('maps 429 RATE_LIMITED with rate-limit metadata and Retry-After seconds', async () => {
    const { fetchImpl, calls } = makeFetch(() =>
      errorResponse('RATE_LIMITED', 'Rate limit exceeded', 429, {
        'X-Request-Id': 'req-429',
        'RateLimit-Limit': '60',
        'RateLimit-Remaining': '0',
        'RateLimit-Reset': '1800000123',
        'Retry-After': '42',
      }),
    );
    const client = new TestClient({ apiKey: API_KEY, fetch: fetchImpl });

    await expect(client.send('/v1/x', {})).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreRateLimitError);
      const e = err as VerbaCoreRateLimitError;
      expect(e.code).toBe('RATE_LIMITED');
      expect(e.statusCode).toBe(429);
      expect(e.requestId).toBe('req-429');
      expect(e.rateLimit).toEqual({ limit: 60, remaining: 0, reset: 1800000123 });
      expect(e.retryAfter).toBe(42);
      return true;
    });
    expect(calls).toHaveLength(1);
  });

  it('maps 429 AI_PROVIDER_RATE_LIMIT without inventing Retry-After', async () => {
    const { fetchImpl } = makeFetch(() =>
      errorResponse('AI_PROVIDER_RATE_LIMIT', 'AI provider rate limit exceeded', 429, {
        'X-Request-Id': 'req-ai-429',
      }),
    );
    const client = new TestClient({ apiKey: API_KEY, fetch: fetchImpl });

    await expect(client.send('/v1/x', {})).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreRateLimitError);
      const e = err as VerbaCoreRateLimitError;
      expect(e.code).toBe('AI_PROVIDER_RATE_LIMIT');
      expect(e.retryAfter).toBeUndefined();
      expect(e.rateLimit).toBeUndefined();
      return true;
    });
  });

  it('maps 502 AI_PROVIDER_ERROR to the base typed error', async () => {
    const { fetchImpl } = makeFetch(() =>
      errorResponse('AI_PROVIDER_ERROR', 'AI provider is currently unavailable', 502, {
        'X-Request-Id': 'req-502',
      }),
    );
    const client = new TestClient({ apiKey: API_KEY, fetch: fetchImpl });

    await expect(client.send('/v1/x', {})).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreError);
      expect(err).not.toBeInstanceOf(VerbaCoreServiceUnavailableError);
      const e = err as VerbaCoreError;
      expect(e.code).toBe('AI_PROVIDER_ERROR');
      expect(e.statusCode).toBe(502);
      expect(e.message).toBe('AI provider is currently unavailable');
      expect(e.requestId).toBe('req-502');
      return true;
    });
  });

  it('maps 503 SERVICE_UNAVAILABLE and CONCURRENCY_LIMIT_EXCEEDED', async () => {
    const serviceFetch = makeFetch(() =>
      errorResponse('SERVICE_UNAVAILABLE', 'Service is shutting down', 503),
    );
    const serviceClient = new TestClient({ apiKey: API_KEY, fetch: serviceFetch.fetchImpl });
    await expect(serviceClient.send('/v1/x', {})).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreServiceUnavailableError);
      expect((err as VerbaCoreServiceUnavailableError).code).toBe('SERVICE_UNAVAILABLE');
      return true;
    });

    const busyFetch = makeFetch(() =>
      errorResponse('CONCURRENCY_LIMIT_EXCEEDED', 'Server is busy', 503, {
        'Retry-After': '1',
        'X-Request-Id': 'req-busy',
      }),
    );
    const busyClient = new TestClient({ apiKey: API_KEY, fetch: busyFetch.fetchImpl });
    await expect(busyClient.send('/v1/x', {})).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreServiceUnavailableError);
      const e = err as VerbaCoreServiceUnavailableError;
      expect(e.code).toBe('CONCURRENCY_LIMIT_EXCEEDED');
      expect(e.retryAfter).toBe(1);
      expect(e.requestId).toBe('req-busy');
      return true;
    });
  });

  it('maps 504 AI_PROVIDER_TIMEOUT to the timeout error class', async () => {
    const { fetchImpl } = makeFetch(() =>
      errorResponse('AI_PROVIDER_TIMEOUT', 'AI provider request timed out', 504),
    );
    const client = new TestClient({ apiKey: API_KEY, fetch: fetchImpl });

    await expect(client.send('/v1/x', {})).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreTimeoutError);
      const e = err as VerbaCoreTimeoutError;
      expect(e.code).toBe('AI_PROVIDER_TIMEOUT');
      expect(e.statusCode).toBe(504);
      return true;
    });
  });

  it('falls back to HTTP status without inventing unsupported server codes', async () => {
    const unknownCode = makeFetch(() =>
      errorResponse('MADE_UP_CODE', 'unexpected', 400, { 'X-Request-Id': 'req-unknown' }),
    );
    const unknownClient = new TestClient({ apiKey: API_KEY, fetch: unknownCode.fetchImpl });
    await expect(unknownClient.send('/v1/x', {})).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreValidationError);
      const e = err as VerbaCoreValidationError;
      expect(e.code).toBeUndefined();
      expect(e.statusCode).toBe(400);
      expect(e.requestId).toBe('req-unknown');
      return true;
    });

    const nonJsonError = makeFetch(() =>
      textResponse('<html>gateway error</html>', 502, { 'X-Request-Id': 'req-html-502' }),
    );
    const nonJsonClient = new TestClient({ apiKey: API_KEY, fetch: nonJsonError.fetchImpl });
    await expect(nonJsonClient.send('/v1/x', {})).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreError);
      const e = err as VerbaCoreError;
      expect(e.code).toBeUndefined();
      expect(e.statusCode).toBe(502);
      expect(e.requestId).toBe('req-html-502');
      expectNoKey(e);
      return true;
    });

    const emptyError = makeFetch(() => textResponse('', 429, { 'Retry-After': '7' }));
    const emptyClient = new TestClient({ apiKey: API_KEY, fetch: emptyError.fetchImpl });
    await expect(emptyClient.send('/v1/x', {})).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreRateLimitError);
      const e = err as VerbaCoreRateLimitError;
      expect(e.code).toBeUndefined();
      expect(e.retryAfter).toBe(7);
      return true;
    });
  });
});

describe('metadata parsing', () => {
  it('parses Retry-After HTTP-date values into seconds', async () => {
    const retryDate = new Date(Date.now() + 5000).toUTCString();
    const { fetchImpl } = makeFetch(() =>
      errorResponse('RATE_LIMITED', 'slow down', 429, { 'Retry-After': retryDate }),
    );
    const client = new TestClient({ apiKey: API_KEY, fetch: fetchImpl });

    await expect(client.send('/v1/x', {})).rejects.toSatisfy((err: unknown) => {
      const e = err as VerbaCoreRateLimitError;
      expect(e.retryAfter).toBeGreaterThanOrEqual(3);
      expect(e.retryAfter).toBeLessThanOrEqual(6);
      return true;
    });
  });

  it('ignores invalid rate-limit and Retry-After headers safely', async () => {
    const { fetchImpl } = makeFetch(() =>
      jsonResponse({}, 200, {
        'RateLimit-Limit': 'abc',
        'RateLimit-Remaining': '-1',
        'RateLimit-Reset': 'soon',
        'Retry-After': 'nonsense',
      }),
    );
    const client = new TestClient({ apiKey: API_KEY, fetch: fetchImpl });

    const result = await client.send<Record<string, unknown>>('/v1/x', {});
    expect(result.meta.rateLimit).toBeUndefined();
    expect(result.meta.retryAfter).toBeUndefined();
  });
});

describe('timeout, cancellation, network failures and no retries', () => {
  it('enforces per-request timeout override without automatic retries', async () => {
    const { fetchImpl, calls } = makeFetch(
      (init) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );
    const client = new TestClient({ apiKey: API_KEY, fetch: fetchImpl, timeoutMs: 1000 });

    await expect(client.send('/v1/x', {}, { timeoutMs: 20 })).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreTimeoutError);
      expect((err as VerbaCoreTimeoutError).message).toMatch(/timed out after 20 ms/);
      expect((err as VerbaCoreTimeoutError).code).toBeUndefined();
      return true;
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.init?.signal?.aborted).toBe(true);
  });

  it('distinguishes caller cancellation before and during a request', async () => {
    const early = new AbortController();
    const earlyReason = new Error('caller aborted early');
    early.abort(earlyReason);
    const earlyFetch = makeFetch(() => jsonResponse({}));
    const earlyClient = new TestClient({ apiKey: API_KEY, fetch: earlyFetch.fetchImpl });

    await expect(earlyClient.send('/v1/x', {}, { signal: early.signal })).rejects.toBe(earlyReason);
    expect(earlyFetch.calls).toHaveLength(0);

    const caller = new AbortController();
    const reason = new Error('caller cancelled in flight');
    const inFlightFetch = makeFetch(
      (init) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );
    const inFlightClient = new TestClient({ apiKey: API_KEY, fetch: inFlightFetch.fetchImpl });
    const pending = inFlightClient.send('/v1/x', {}, { signal: caller.signal });
    await Promise.resolve();
    caller.abort(reason);

    await expect(pending).rejects.toBe(reason);
    expect(inFlightFetch.calls).toHaveLength(1);
  });

  it('cleans up abort listeners after a completed request', async () => {
    const caller = new AbortController();
    const removeSpy = vi.spyOn(caller.signal, 'removeEventListener');
    const { fetchImpl } = makeFetch(() =>
      jsonResponse({ ok: true }, 200, { 'X-Request-Id': 'req-cleanup' }),
    );
    const client = new TestClient({ apiKey: API_KEY, fetch: fetchImpl, timeoutMs: 500 });

    const result = await client.send<{ ok: boolean }>('/v1/x', {}, { signal: caller.signal });
    expect(result.meta.requestId).toBe('req-cleanup');
    expect(removeSpy).toHaveBeenCalledWith('abort', expect.any(Function));
    caller.abort(new Error('late abort'));
    expect(result.data.ok).toBe(true);
  });

  it('handles network failures safely without leaking credentials or retrying', async () => {
    const { fetchImpl, calls } = makeFetch(() =>
      Promise.reject(new Error(`Connection failed with Authorization: Bearer ${API_KEY}`)),
    );
    const client = new TestClient({ apiKey: API_KEY, fetch: fetchImpl });

    await expect(client.send('/v1/x', {})).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreError);
      const e = err as VerbaCoreError;
      expect(e.message).toBe('Network request failed');
      expect(e.code).toBeUndefined();
      expect(e.statusCode).toBeUndefined();
      expectNoKey(e);
      return true;
    });
    expect(calls).toHaveLength(1);
  });
});

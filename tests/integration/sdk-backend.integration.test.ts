import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  VerbaCore,
  VerbaCoreAuthenticationError,
  VerbaCoreRateLimitError,
  VerbaCoreTimeoutError,
  VerbaCoreValidationError,
} from '../../src/index.js';

const VALID_KEY = 'vb_test_valid_key_12345678901234567890';
const RATE_KEY = 'vb_test_rate_key_12345678901234567890';

interface CallCounts {
  summarize: number;
  translate: number;
  qa: number;
}

interface BackendState {
  calls: CallCounts;
  rateRemaining: number;
}

function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk: Buffer) => {
      data += chunk.toString('utf8');
    });
    req.on('end', () => {
      try {
        resolve(data.length === 0 ? {} : (JSON.parse(data) as unknown));
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload).toString(),
    ...headers,
  });
  res.end(payload);
}

function unauthorized(res: http.ServerResponse, requestId: string): void {
  sendJson(
    res,
    401,
    { error: { code: 'UNAUTHORIZED', message: 'Invalid API key', requestId } },
    { 'x-request-id': requestId },
  );
}

function validation(
  res: http.ServerResponse,
  requestId: string,
  details: { path: string; message: string }[],
): void {
  sendJson(
    res,
    400,
    {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details,
        requestId,
      },
    },
    { 'x-request-id': requestId },
  );
}

async function startContractBackend(initialRateRemaining = 2): Promise<{
  baseUrl: string;
  state: BackendState;
  close: () => Promise<void>;
}> {
  const state: BackendState = {
    calls: { summarize: 0, translate: 0, qa: 0 },
    rateRemaining: initialRateRemaining,
  };

  const server = http.createServer((req, res) => {
    void (async () => {
      const requestId = `req_${String(state.calls.summarize + state.calls.translate + state.calls.qa + 1)}`;
      const auth = req.headers.authorization;

      if (req.method !== 'POST') {
        sendJson(
          res,
          404,
          { error: { code: 'NOT_FOUND', message: 'Route not found', requestId } },
          { 'x-request-id': requestId },
        );
        return;
      }

      if (auth !== `Bearer ${VALID_KEY}` && auth !== `Bearer ${RATE_KEY}`) {
        unauthorized(res, requestId);
        return;
      }

      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch {
        sendJson(
          res,
          400,
          {
            error: { code: 'VALIDATION_ERROR', message: 'Malformed JSON request body', requestId },
          },
          { 'x-request-id': requestId },
        );
        return;
      }

      const b = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};

      if (auth === `Bearer ${RATE_KEY}`) {
        const limit = 2;
        if (state.rateRemaining <= 0) {
          sendJson(
            res,
            429,
            { error: { code: 'RATE_LIMITED', message: 'Rate limit exceeded', requestId } },
            {
              'x-request-id': requestId,
              'ratelimit-limit': String(limit),
              'ratelimit-remaining': '0',
              'ratelimit-reset': '1893456000',
              'retry-after': '30',
            },
          );
          return;
        }
        state.rateRemaining -= 1;
        res.setHeader('ratelimit-limit', String(limit));
        res.setHeader('ratelimit-remaining', String(state.rateRemaining));
        res.setHeader('ratelimit-reset', '1893456000');
      }

      if (req.url === '/api/v1/summarize') {
        state.calls.summarize += 1;
        if (typeof b.text !== 'string' || b.text.length === 0) {
          validation(res, requestId, [{ path: 'text', message: 'Required' }]);
          return;
        }
        if (b.text === '__SLOW__') {
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
        sendJson(
          res,
          200,
          {
            summary: `summary:${b.text}`,
            originalLength: b.text.length,
            summaryLength: `summary:${b.text}`.length,
            provider: 'test-provider',
            model: 'test-model',
          },
          { 'x-request-id': requestId },
        );
        return;
      }

      if (req.url === '/api/v1/translate') {
        if (typeof b.text !== 'string' || typeof b.targetLanguage !== 'string') {
          const details = [] as { path: string; message: string }[];
          if (typeof b.text !== 'string') details.push({ path: 'text', message: 'Required' });
          if (typeof b.targetLanguage !== 'string') {
            details.push({ path: 'targetLanguage', message: 'Required' });
          }
          validation(res, requestId, details);
          return;
        }
        state.calls.translate += 1;
        sendJson(
          res,
          200,
          {
            translatedText: `es:${b.text}`,
            sourceLanguage: typeof b.sourceLanguage === 'string' ? b.sourceLanguage : 'en',
            targetLanguage: b.targetLanguage,
            provider: 'test-provider',
            model: 'test-model',
          },
          { 'x-request-id': requestId },
        );
        return;
      }

      if (req.url === '/api/v1/qa') {
        state.calls.qa += 1;
        if (typeof b.context !== 'string' || typeof b.question !== 'string') {
          const details = [] as { path: string; message: string }[];
          if (typeof b.context !== 'string') details.push({ path: 'context', message: 'Required' });
          if (typeof b.question !== 'string')
            details.push({ path: 'question', message: 'Required' });
          validation(res, requestId, details);
          return;
        }
        sendJson(
          res,
          200,
          {
            answer: '42',
            isAnswerable: true,
            supportingQuotes: ['forty-two'],
            provider: 'test-provider',
            model: 'test-model',
          },
          { 'x-request-id': requestId },
        );
        return;
      }

      sendJson(
        res,
        404,
        { error: { code: 'NOT_FOUND', message: 'Route not found', requestId } },
        { 'x-request-id': requestId },
      );
    })().catch((_err: unknown) => {
      if (!res.headersSent) {
        sendJson(res, 500, { error: { code: 'INTERNAL_ERROR', message: 'Test server error' } }, {});
      } else {
        res.end();
      }
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${String(address.port)}`,
    state,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      }),
  };
}

describe('SDK integration against isolated local HTTP backend (deterministic contract server)', () => {
  let backend: Awaited<ReturnType<typeof startContractBackend>>;
  let client: VerbaCore;

  beforeAll(async () => {
    backend = await startContractBackend();
    client = new VerbaCore({ apiKey: VALID_KEY, baseUrl: backend.baseUrl, timeoutMs: 5000 });
  });

  beforeEach(() => {
    backend.state.calls = { summarize: 0, translate: 0, qa: 0 };
    backend.state.rateRemaining = 2;
  });

  afterAll(async () => {
    await backend.close();
  });

  it('summarize() returns the frozen success shape', async () => {
    const result = await client.summarize({ text: 'hello world', style: 'concise' });
    expect(result).toEqual({
      summary: 'summary:hello world',
      originalLength: 11,
      summaryLength: 'summary:hello world'.length,
      provider: 'test-provider',
      model: 'test-model',
    });
    expect(backend.state.calls.summarize).toBe(1);
  });

  it('translate() returns the frozen success shape', async () => {
    const result = await client.translate({
      text: 'hello',
      sourceLanguage: 'en',
      targetLanguage: 'es',
    });
    expect(result).toEqual({
      translatedText: 'es:hello',
      sourceLanguage: 'en',
      targetLanguage: 'es',
      provider: 'test-provider',
      model: 'test-model',
    });
    expect(backend.state.calls.translate).toBe(1);
  });

  it('qa() returns the frozen success shape', async () => {
    const result = await client.qa({
      context: 'The answer is forty-two.',
      question: 'What is the answer?',
    });
    expect(result).toEqual({
      answer: '42',
      isAnswerable: true,
      supportingQuotes: ['forty-two'],
      provider: 'test-provider',
      model: 'test-model',
    });
    expect(backend.state.calls.qa).toBe(1);
  });

  it('sends Bearer auth and surfaces invalid API key as typed auth error', async () => {
    const bad = new VerbaCore({
      apiKey: 'vb_test_wrong_key_12345678901234567890',
      baseUrl: backend.baseUrl,
    });
    await expect(bad.summarize({ text: 'hello' })).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreAuthenticationError);
      const e = err as VerbaCoreAuthenticationError;
      expect(e.statusCode).toBe(401);
      expect(e.code).toBe('UNAUTHORIZED');
      expect(e.requestId).toMatch(/^req_/);
      return true;
    });
    expect(backend.state.calls.summarize).toBe(0);
  });

  it('surfaces invalid input as typed validation error with details and request id', async () => {
    await expect(client.translate({ text: 'hello' } as never)).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreValidationError);
      const e = err as VerbaCoreValidationError;
      expect(e.statusCode).toBe(400);
      expect(e.code).toBe('VALIDATION_ERROR');
      expect(e.details?.some((d) => d.path === 'targetLanguage')).toBe(true);
      expect(e.requestId).toMatch(/^req_/);
      return true;
    });
    expect(backend.state.calls.translate).toBe(0);
  });

  it('exposes rate-limit metadata and request-id propagation on typed errors', async () => {
    const limited = new VerbaCore({ apiKey: RATE_KEY, baseUrl: backend.baseUrl });
    await limited.summarize({ text: 'one' });
    await limited.summarize({ text: 'two' });
    await expect(limited.summarize({ text: 'three' })).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(VerbaCoreRateLimitError);
      const e = err as VerbaCoreRateLimitError;
      expect(e.statusCode).toBe(429);
      expect(e.code).toBe('RATE_LIMITED');
      expect(e.requestId).toMatch(/^req_/);
      expect(e.retryAfter).toBe(30);
      expect(e.rateLimit).toEqual({ limit: 2, remaining: 0, reset: 1893456000 });
      return true;
    });
    expect(backend.state.calls.summarize).toBe(2);
  });

  it('supports timeout and caller cancellation without automatic retries', async () => {
    const slow = new VerbaCore({ apiKey: VALID_KEY, baseUrl: backend.baseUrl, timeoutMs: 50 });
    await expect(slow.summarize({ text: '__SLOW__' })).rejects.toBeInstanceOf(
      VerbaCoreTimeoutError,
    );
    expect(backend.state.calls.summarize).toBe(1);

    const controller = new AbortController();
    const reason = new Error('caller cancelled');
    const pending = client.summarize({ text: '__SLOW__' }, { signal: controller.signal });
    setTimeout(() => {
      controller.abort(reason);
    }, 20);
    await expect(pending).rejects.toBe(reason);
    expect(backend.state.calls.summarize).toBe(2);
  });
});

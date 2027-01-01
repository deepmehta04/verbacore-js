import { VerbaCore } from '../dist/index.js';

function required(name) {
  const value = process.env[name];
  if (!value || value.trim().length === 0) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value.trim();
}

const baseUrl = process.env.VERBACORE_BASE_URL?.trim() || 'https://verbacore.onrender.com';
const apiKey = required('VERBACORE_API_KEY');

const client = new VerbaCore({ apiKey, baseUrl, timeoutMs: 70_000 });

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const summarize = await client.summarize({
    text: 'VerbaCore provides a small text intelligence API. This smoke test verifies the deployed SDK path.',
    maxLength: 80,
    style: 'concise',
  });
  assert(
    typeof summarize.summary === 'string' && summarize.summary.length > 0,
    'summarize.summary missing',
  );
  assert(typeof summarize.originalLength === 'number', 'summarize.originalLength missing');
  assert(typeof summarize.summaryLength === 'number', 'summarize.summaryLength missing');
  assert(typeof summarize.provider === 'string', 'summarize.provider missing');
  assert(typeof summarize.model === 'string', 'summarize.model missing');

  const translate = await client.translate({
    text: 'Hello from the VerbaCore SDK smoke test.',
    targetLanguage: 'es',
  });
  assert(
    typeof translate.translatedText === 'string' && translate.translatedText.length > 0,
    'translate.translatedText missing',
  );
  assert(typeof translate.sourceLanguage === 'string', 'translate.sourceLanguage missing');
  assert(translate.targetLanguage === 'es', 'translate.targetLanguage mismatch');
  assert(typeof translate.provider === 'string', 'translate.provider missing');
  assert(typeof translate.model === 'string', 'translate.model missing');

  const qa = await client.qa({
    context: 'VerbaCore was founded in 2026. The SDK supports summarize, translate, and QA.',
    question: 'When was VerbaCore founded?',
    maxAnswerLength: 32,
  });
  assert(typeof qa.answer === 'string' && qa.answer.length > 0, 'qa.answer missing');
  assert(typeof qa.isAnswerable === 'boolean', 'qa.isAnswerable missing');
  assert(Array.isArray(qa.supportingQuotes), 'qa.supportingQuotes missing');
  assert(typeof qa.provider === 'string', 'qa.provider missing');
  assert(typeof qa.model === 'string', 'qa.model missing');

  console.log('production-smoke-ok');
  console.log(
    JSON.stringify({
      summarize: {
        provider: summarize.provider,
        model: summarize.model,
        summaryLength: summarize.summaryLength,
      },
      translate: {
        provider: translate.provider,
        model: translate.model,
        targetLanguage: translate.targetLanguage,
      },
      qa: {
        provider: qa.provider,
        model: qa.model,
        isAnswerable: qa.isAnswerable,
        supportingQuotes: qa.supportingQuotes.length,
      },
    }),
  );
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`production-smoke-failed: ${message}`);
  process.exit(1);
});

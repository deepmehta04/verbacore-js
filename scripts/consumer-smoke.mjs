import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function run(cmd, args, cwd, env = {}) {
  execFileSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
}

function runCapture(cmd, args, cwd) {
  return execFileSync(cmd, args, { cwd, encoding: 'utf8', env: process.env }).trim();
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const keepTemp = process.env.KEEP_CONSUMER_SMOKE_TMP === '1';
const tarballArg = process.argv[2];
let tarballPath;
let createdTarball = false;

if (tarballArg) {
  tarballPath = resolve(process.cwd(), tarballArg);
  if (!existsSync(tarballPath)) {
    throw new Error(`Tarball not found: ${tarballPath}`);
  }
} else {
  run('npm', ['run', 'build'], repoRoot);
  run('npm', ['pack', '--silent'], repoRoot);

  const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
  const tarballName = `${pkg.name.replace('@', '').replace('/', '-')}-${pkg.version}.tgz`;
  tarballPath = join(repoRoot, tarballName);
  createdTarball = true;
  if (!existsSync(tarballPath)) {
    throw new Error(`Expected tarball not found: ${tarballPath}`);
  }
}

const tempRoot = mkdtempSync(join(tmpdir(), 'verbacore-consumer-'));
const consumerDir = join(tempRoot, 'consumer');
mkdirSync(consumerDir);

try {
  writeFileSync(
    join(consumerDir, 'package.json'),
    JSON.stringify(
      {
        name: 'verbacore-consumer-smoke',
        private: true,
        type: 'module',
      },
      null,
      2,
    ),
  );

  run('npm', ['install', '--silent', '--no-audit', '--no-fund', tarballPath], consumerDir);

  const installedPkgDir = join(consumerDir, 'node_modules', '@verbacore', 'sdk');
  if (!existsSync(join(installedPkgDir, 'dist', 'index.js'))) {
    throw new Error('Installed package missing dist/index.js');
  }
  if (!existsSync(join(installedPkgDir, 'dist', 'index.d.ts'))) {
    throw new Error('Installed package missing dist/index.d.ts');
  }
  const unexpected = readdirSync(join(consumerDir, 'node_modules')).filter(
    (name) => name !== '@verbacore' && name !== '.package-lock.json',
  );
  if (unexpected.length > 0) {
    throw new Error(`Unexpected runtime dependencies installed: ${unexpected.join(', ')}`);
  }

  writeFileSync(
    join(consumerDir, 'index.ts'),
    `import {
  VerbaCore,
  VerbaCoreError,
  type QaRequest,
  type SummarizeRequest,
  type TranslateRequest,
} from '@verbacore/sdk';

const client = new VerbaCore({
  apiKey: 'vb_test_consumer_key_1234567890123456',
  baseUrl: 'https://example.test',
  timeoutMs: 1000,
});

const summarizeInput: SummarizeRequest = { text: 'hello', style: 'concise' };
const translateInput: TranslateRequest = { text: 'hello', targetLanguage: 'es' };
const qaInput: QaRequest = { context: 'c', question: 'q' };

async function main(): Promise<void> {
  void summarizeInput;
  void translateInput;
  void qaInput;
  if (typeof client.summarize !== 'function') throw new Error('missing summarize');
  if (typeof client.translate !== 'function') throw new Error('missing translate');
  if (typeof client.qa !== 'function') throw new Error('missing qa');
  if (!(new VerbaCoreError({ message: 'x' }) instanceof Error)) throw new Error('bad error');
}

void main;
`,
  );

  writeFileSync(
    join(consumerDir, 'tsconfig.json'),
    JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2022',
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          strict: true,
          noEmit: true,
          skipLibCheck: true,
          types: ['node'],
        },
        include: ['index.ts'],
      },
      null,
      2,
    ),
  );

  run(
    'npm',
    [
      'install',
      '--silent',
      '--no-audit',
      '--no-fund',
      '-D',
      'typescript@5.8.3',
      '@types/node@22.13.1',
    ],
    consumerDir,
  );
  run('npx', ['tsc', '-p', 'tsconfig.json'], consumerDir);

  writeFileSync(
    join(consumerDir, 'run.mjs'),
    `import assert from 'node:assert/strict';
import { VerbaCore, DEFAULT_BASE_URL, DEFAULT_TIMEOUT_MS, VerbaCoreError } from '@verbacore/sdk';

assert.equal(typeof VerbaCore, 'function');
assert.equal(DEFAULT_BASE_URL, 'https://verbacore.onrender.com');
assert.equal(DEFAULT_TIMEOUT_MS, 70000);
const client = new VerbaCore({ apiKey: 'vb_test_consumer_key_1234567890123456' });
assert.equal(client.baseUrl, DEFAULT_BASE_URL);
assert.equal(client.timeoutMs, DEFAULT_TIMEOUT_MS);
assert.equal(typeof client.summarize, 'function');
assert.equal(typeof client.translate, 'function');
assert.equal(typeof client.qa, 'function');
assert.equal(new VerbaCoreError({ message: 'x' }).name, 'VerbaCoreError');
console.log('consumer-smoke-ok');
`,
  );

  run('node', ['run.mjs'], consumerDir);

  const version = runCapture('node', ['-v'], consumerDir);
  console.log(`consumer-smoke-passed node=${version} tarball=${tarballPath}`);
} finally {
  if (createdTarball) {
    rmSync(tarballPath, { force: true });
  }
  if (!keepTemp) {
    rmSync(tempRoot, { recursive: true, force: true });
  } else {
    console.log(`kept-temp=${tempRoot}`);
  }
}

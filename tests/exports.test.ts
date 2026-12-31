import { createRequire } from 'node:module';

import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);

describe('package entrypoint', () => {
  it('exports the public API from ESM source entry', async () => {
    const mod = await import('../src/index.js');
    expect(typeof mod.VerbaCore).toBe('function');
    expect(mod.DEFAULT_BASE_URL).toBe('https://verbacore.onrender.com');
    expect(mod.DEFAULT_TIMEOUT_MS).toBe(70000);
    expect(typeof mod.VerbaCoreError).toBe('function');
  });

  it('imports the built package via its ESM self-reference', async () => {
    const specifier = '@verbacore/sdk';
    const mod = (await import(/* @vite-ignore */ specifier)) as Record<string, unknown>;
    expect(typeof mod.VerbaCore).toBe('function');
    expect(mod.DEFAULT_BASE_URL).toBe('https://verbacore.onrender.com');
  });

  it('declares an ESM package export map', () => {
    const pkg = require('../package.json') as {
      type: string;
      exports: Record<string, unknown>;
      types: string;
    };
    expect(pkg.type).toBe('module');
    expect(pkg.types).toBe('./dist/index.d.ts');
    expect(pkg.exports['.']).toBeTruthy();
  });
});

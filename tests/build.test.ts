import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('build artifacts (post-build)', () => {
  it('has declaration entry configured for publish', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      types: string;
      exports: { '.': { types: string } };
      files: string[];
    };
    expect(pkg.types).toBe('./dist/index.d.ts');
    expect(pkg.exports['.'].types).toBe('./dist/index.d.ts');
    expect(pkg.files).toContain('dist');
  });

  it('includes generated declarations and ESM build when dist exists', async () => {
    if (!existsSync(join(root, 'dist'))) {
      expect(existsSync(join(root, 'tsconfig.build.json'))).toBe(true);
      return;
    }
    const indexDts = readFileSync(join(root, 'dist/index.d.ts'), 'utf8');
    const clientDts = readFileSync(join(root, 'dist/client.d.ts'), 'utf8');
    expect(indexDts).toContain('export { VerbaCore, DEFAULT_BASE_URL, DEFAULT_TIMEOUT_MS }');
    expect(indexDts).toContain('export type');
    expect(clientDts).toContain('export declare class VerbaCore');

    const distIndexUrl = new URL('../dist/index.js', import.meta.url).href;
    const built = (await import(/* @vite-ignore */ distIndexUrl)) as Record<string, unknown>;
    expect(typeof built.VerbaCore).toBe('function');
    expect(built.DEFAULT_BASE_URL).toBe('https://verbacore.onrender.com');
  });
});

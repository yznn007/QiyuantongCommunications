import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');

describe('开源信息', () => {
  it('仓库声明 Apache-2.0 和源码地址', () => {
    const license = readFileSync(resolve(root, 'LICENSE'), 'utf8');
    const readme = readFileSync(resolve(root, 'README.md'), 'utf8');
    const packageJson = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      license?: string;
      repository?: { type: string; url: string };
    };
    expect(license).toContain('Apache License');
    expect(license).toContain('Version 2.0, January 2004');
    expect(packageJson.license).toBe('Apache-2.0');
    expect(packageJson.repository?.url).toContain('QiyuantongCommunications');
    expect(readme).toContain('Apache-2.0');
    expect(readme).toContain(packageJson.repository?.url);
  });
});

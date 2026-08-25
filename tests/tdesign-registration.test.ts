import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const localComponentsRoot = resolve(root, 'miniprogram/components');
const componentRoots = [
  ...readdirSync(resolve(root, 'miniprogram/pages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => resolve(root, 'miniprogram/pages', entry.name)),
  ...(existsSync(localComponentsRoot)
    ? readdirSync(localComponentsRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => resolve(localComponentsRoot, entry.name))
    : []),
  resolve(root, 'miniprogram/custom-tab-bar')
];
const installedTDesign = resolve(root, 'node_modules/tdesign-miniprogram/miniprogram_dist');

describe('TDesign 组件注册约束', () => {
  it('所有模板使用的 TDesign 标签都按需注册且路径存在', () => {
    for (const directory of componentRoots) {
      const template = readFileSync(resolve(directory, 'index.wxml'), 'utf8');
      const config = JSON.parse(readFileSync(resolve(directory, 'index.json'), 'utf8')) as {
        usingComponents?: Record<string, string>;
      };
      const registrations = config.usingComponents ?? {};
      const tags = new Set(
        [...template.matchAll(/<((?:t)-[a-z0-9-]+)\b/g)].flatMap((match) =>
          match[1] ? [match[1]] : []
        )
      );

      for (const tag of tags) {
        expect(registrations, `${directory} 未注册 ${tag}`).toHaveProperty(tag);
      }
      for (const [tag, componentPath] of Object.entries(registrations)) {
        if (tag.startsWith('t-')) {
          expect(componentPath, `${directory} 的 ${tag} 必须使用官方包路径`).toMatch(
            /^tdesign-miniprogram\//
          );
          const relativePath = componentPath.replace(/^tdesign-miniprogram\//, '');
          expect(
            existsSync(resolve(installedTDesign, `${relativePath}.json`)),
            `${directory} 的 ${tag} 路径不存在：${componentPath}`
          ).toBe(true);
          continue;
        }

        expect(tag, `${directory} 的本地组件必须使用 qyt- 命名空间`).toMatch(/^qyt-/);
        expect(componentPath, `${directory} 的 ${tag} 必须使用相对路径`).toMatch(/^\.\.?\//);
        expect(
          existsSync(resolve(directory, `${componentPath}.json`)),
          `${directory} 的 ${tag} 路径不存在：${componentPath}`
        ).toBe(true);
      }
    }
  });
});

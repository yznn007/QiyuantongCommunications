# 启元通店内物品管理小程序 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (- [ ]) syntax for tracking.

**Goal:** 建立原生 TypeScript + TDesign + 微信云开发工程，并交付单管理员可使用的店内物品管理 MVP。

**Architecture:** 小程序仅通过一个 inventory-api 云函数访问业务数据。云函数以 OPENID 做服务端授权，按认证、物品、库存、扫码和持久化模块拆分；数量或设备状态与库存流水通过服务端事务原子更新。

**Tech Stack:** 微信原生小程序、TypeScript 6.0.3、TDesign Miniprogram 1.16.0、微信云开发、wx-server-sdk 4.0.2、Vitest 4.1.11、ESLint 10、Stylelint 17、Prettier 3。

---

## 文件结构与职责

根目录：

- .codex/config.toml：项目级 TDesign MCP Server 配置。
- .editorconfig、.prettierrc.json、eslint.config.mjs、stylelint.config.mjs：代码规范。
- .gitignore：排除本地云环境配置、构建产物、依赖和私钥。
- .nvmrc：固定 Node.js 24。
- package.json、package-lock.json：前端与根级工具依赖。
- project.config.json：声明 miniprogramRoot、cloudfunctionRoot 和 TypeScript 编译插件。
- scripts/setup-local-config.mjs：从示例文件创建不入库的本地云环境配置。
- README.md：从空云环境到可运行项目的完整说明。

小程序：

- miniprogram/app.ts：初始化 wx.cloud。
- miniprogram/app.json：页面注册和全局窗口配置。
- miniprogram/app.wxss、miniprogram/styles/tokens.wxss：品牌主题与公共样式。
- miniprogram/config/env.example.ts、miniprogram/config/env.local.ts：云环境示例与本地值。
- miniprogram/models/api.ts：前端 API 契约。
- miniprogram/services/cloud-api.ts：统一调用 inventory-api。
- miniprogram/services/image-service.ts：图片压缩、上传与清理。
- miniprogram/utils/scan.ts：内部二维码解析。
- miniprogram/utils/request-id.ts：幂等请求编号。
- miniprogram/pages/index/*：权限状态和品牌首页。
- miniprogram/pages/items/*：物品列表、搜索和筛选。
- miniprogram/pages/item-form/*：物品新增与编辑。
- miniprogram/pages/item-detail/*：物品、设备与流水详情。
- miniprogram/pages/stock/*：数量型和独立设备出入库。
- miniprogram/pages/categories/*：分类管理。

云函数：

- cloudfunctions/inventory-api/src/index.ts：云函数入口。
- cloudfunctions/inventory-api/src/api/router.ts：动作路由和响应封装。
- cloudfunctions/inventory-api/src/api/contracts.ts：云端请求、响应和动作类型。
- cloudfunctions/inventory-api/src/auth/authorize.ts：管理员环境变量和 OPENID 校验。
- cloudfunctions/inventory-api/src/domain/types.ts：领域实体。
- cloudfunctions/inventory-api/src/domain/errors.ts：稳定业务错误。
- cloudfunctions/inventory-api/src/domain/validation.ts：字段与状态校验。
- cloudfunctions/inventory-api/src/domain/codes.ts：内部编码生成与扫码格式。
- cloudfunctions/inventory-api/src/services/catalog-service.ts：分类与物品主档。
- cloudfunctions/inventory-api/src/services/stock-service.ts：出入库、调整、幂等和流水。
- cloudfunctions/inventory-api/src/services/query-service.ts：列表、详情、扫码和首页概览。
- cloudfunctions/inventory-api/src/repositories/inventory-repository.ts：持久化接口。
- cloudfunctions/inventory-api/src/repositories/cloudbase-repository.ts：CloudBase 实现。
- cloudfunctions/inventory-api/test/memory-repository.ts：测试内存实现。

云端文档：

- docs/cloudbase/database-permissions.json：业务集合只允许管理端访问。
- docs/cloudbase/storage-rules.template.json：管理员 OpenID 存储规则模板。
- docs/cloudbase/indexes.md：集合与索引清单。
- docs/cloudbase/deployment-checklist.md：云函数、环境变量和安全规则部署核对表。

## Task 1：建立工程工具链和可编译空壳

**Files:**

- Create: .codex/config.toml
- Create: .editorconfig
- Create: .gitignore
- Create: .nvmrc
- Create: .prettierignore
- Create: .prettierrc.json
- Create: eslint.config.mjs
- Create: stylelint.config.mjs
- Create: package.json
- Create: scripts/setup-local-config.mjs
- Create: tsconfig.json
- Create: vitest.config.ts
- Modify: project.config.json
- Create: miniprogram/app.ts
- Create: miniprogram/app.json
- Create: miniprogram/app.wxss
- Create: miniprogram/sitemap.json
- Create: miniprogram/config/env.example.ts
- Create: miniprogram/styles/tokens.wxss
- Create: miniprogram/assets/QiyuantongCommunications.png
- Create: miniprogram/pages/index/index.ts
- Create: miniprogram/pages/index/index.json
- Create: miniprogram/pages/index/index.wxml
- Create: miniprogram/pages/index/index.wxss

- [ ] **Step 1：写入根级依赖和脚本**

package.json 使用精确版本：

    {
      "name": "qiyuantong-communications-miniprogram",
      "version": "0.1.0",
      "private": true,
      "scripts": {
        "setup": "node scripts/setup-local-config.mjs",
        "postinstall": "npm run setup",
        "typecheck": "tsc --noEmit",
        "lint:ts": "eslint .",
        "lint:style": "stylelint \"miniprogram/**/*.wxss\"",
        "format:check": "prettier --check \"**/*.{ts,mjs,json,md}\"",
        "format": "prettier --write \"**/*.{ts,mjs,json,md}\"",
        "test": "vitest run --passWithNoTests",
        "verify": "npm run typecheck && npm run lint:ts && npm run lint:style && npm run format:check && npm test"
      },
      "dependencies": {
        "tdesign-miniprogram": "1.16.0"
      },
      "devDependencies": {
        "@eslint/js": "10.0.1",
        "@types/node": "26.2.0",
        "eslint": "10.0.0",
        "globals": "17.11.0",
        "miniprogram-api-typings": "5.2.3",
        "prettier": "3.9.6",
        "stylelint": "17.14.1",
        "stylelint-config-standard": "40.0.0",
        "typescript": "6.0.3",
        "typescript-eslint": "8.67.0",
        "vitest": "4.1.11"
      }
    }

配置 TypeScript 只检查小程序、测试和配置脚本：

    {
      "compilerOptions": {
        "target": "ES2022",
        "module": "ESNext",
        "moduleResolution": "Bundler",
        "strict": true,
        "noUncheckedIndexedAccess": true,
        "exactOptionalPropertyTypes": true,
        "skipLibCheck": true,
        "types": ["miniprogram-api-typings", "vitest/globals"],
        "allowJs": false,
        "noEmit": true
      },
      "include": ["miniprogram/**/*.ts", "tests/**/*.ts", "vitest.config.ts"]
    }

- [ ] **Step 2：配置代码规范和忽略项**

.gitignore 至少包含：

    .DS_Store
    node_modules/
    miniprogram/miniprogram_npm/
    miniprogram/config/env.local.ts
    project.private.config.json
    cloudfunctions/*/node_modules/
    cloudfunctions/*/dist/
    coverage/
    private.*.key

eslint.config.mjs：

    import eslint from '@eslint/js';
    import globals from 'globals';
    import tseslint from 'typescript-eslint';

    export default tseslint.config(
      { ignores: ['**/node_modules/**', '**/dist/**', 'miniprogram/miniprogram_npm/**'] },
      eslint.configs.recommended,
      ...tseslint.configs.strictTypeChecked,
      {
        files: ['**/*.ts'],
        languageOptions: {
          parserOptions: { projectService: true },
          globals: { ...globals.node, wx: 'readonly', App: 'readonly', Page: 'readonly', Component: 'readonly' }
        },
        rules: {
          '@typescript-eslint/no-confusing-void-expression': 'off'
        }
      }
    );

stylelint.config.mjs：

    export default {
      extends: ['stylelint-config-standard'],
      ignoreFiles: ['miniprogram/miniprogram_npm/**/*.wxss'],
      rules: {
        'selector-type-no-unknown': [true, { ignoreTypes: ['page'] }],
        'unit-no-unknown': [true, { ignoreUnits: ['rpx'] }]
      }
    };

.nvmrc：

    24

.editorconfig：

    root = true

    [*]
    charset = utf-8
    end_of_line = lf
    insert_final_newline = true
    indent_style = space
    indent_size = 2

.prettierrc.json：

    {
      "singleQuote": true,
      "trailingComma": "none",
      "printWidth": 100
    }

.prettierignore：

    node_modules/
    miniprogram/miniprogram_npm/
    miniprogram/config/env.local.ts
    cloudfunctions/*/node_modules/
    cloudfunctions/*/dist/
    coverage/

vitest.config.ts：

    import { defineConfig } from 'vitest/config';

    export default defineConfig({
      test: {
        environment: 'node',
        coverage: { reporter: ['text', 'html'] }
      }
    });

- [ ] **Step 3：创建本地环境配置生成脚本**

scripts/setup-local-config.mjs：

    import { copyFile, access } from 'node:fs/promises';
    import { constants } from 'node:fs';

    const source = new URL('../miniprogram/config/env.example.ts', import.meta.url);
    const target = new URL('../miniprogram/config/env.local.ts', import.meta.url);

    try {
      await access(target, constants.F_OK);
    } catch {
      await copyFile(source, target);
    }

env.example.ts：

    export const CLOUD_ENV_ID = '';

app.ts 对空字符串使用小程序关联的默认环境：

    import { CLOUD_ENV_ID } from './config/env.local';

    App({
      onLaunch() {
        wx.cloud.init({
          ...(CLOUD_ENV_ID ? { env: CLOUD_ENV_ID } : {}),
          traceUser: true
        });
      }
    });

- [ ] **Step 4：修改微信开发者工具项目配置**

保留现有 AppID，增加：

    {
      "miniprogramRoot": "miniprogram/",
      "cloudfunctionRoot": "cloudfunctions/",
      "setting": {
        "es6": true,
        "postcss": true,
        "minified": true,
        "uglifyFileName": false,
        "enhance": true,
        "nodeModules": true,
        "packNpmRelationList": [],
        "babelSetting": {
          "ignore": [],
          "disablePlugins": [],
          "outputPath": ""
        },
        "useCompilerPlugins": ["typescript"]
      },
      "compileType": "miniprogram",
      "simulatorPluginLibVersion": {},
      "packOptions": {
        "ignore": [],
        "include": []
      },
      "appid": "wxd4ae72f99ab8eaa7",
      "editorSetting": {}
    }

- [ ] **Step 5：创建项目级 TDesign MCP 配置**

.codex/config.toml：

    [mcp_servers.tdesign]
    command = "npx"
    args = ["-y", "tdesign-mcp-server@0.2.4"]

重新打开受信任项目后执行：

    codex mcp get tdesign

Expected: 显示 command=npx 和固定的 0.2.4 参数。当前会话不会热加载新 MCP，后续任务继续以官方文档和已锁定依赖为准。

- [ ] **Step 6：创建最小应用与品牌样式**

app.json：

    {
      "pages": ["pages/index/index"],
      "window": {
        "navigationBarTitleText": "启元通物品管理",
        "navigationBarBackgroundColor": "#0052d9",
        "navigationBarTextStyle": "white",
        "backgroundColor": "#f5f7fa",
        "backgroundTextStyle": "dark"
      },
      "sitemapLocation": "sitemap.json",
      "lazyCodeLoading": "requiredComponents"
    }

sitemap.json：

    {
      "desc": "启元通物品管理小程序",
      "rules": [{ "action": "disallow", "page": "*" }]
    }

tokens.wxss：

    page {
      --qyt-brand: #0052d9;
      --qyt-accent: #00a99d;
      --qyt-bg: #f5f7fa;
      --qyt-text: #1d2129;
      --qyt-muted: #667085;
      background: var(--qyt-bg);
      color: var(--qyt-text);
    }

app.wxss 只导入主题：

    @import "./styles/tokens.wxss";

先创建可编译的占位首页；Task 8 再替换为完整四态首页。index.ts：

    Page({});

index.json：

    {
      "navigationBarTitleText": "启元通物品管理"
    }

index.wxml：

    <view class="page">项目初始化完成</view>

index.wxss：

    .page {
      padding: 48rpx;
      text-align: center;
    }

复制现有透明 Logo：

    cp logo/QiyuantongCommunications.png miniprogram/assets/QiyuantongCommunications.png

- [ ] **Step 7：安装并验证空壳**

Run:

    npm install
    npm run verify

Expected: 生成 package-lock.json 和 env.local.ts；typecheck、lint、format check、零测试套件均成功。

- [ ] **Step 8：提交工程空壳**

    git add .codex/config.toml .editorconfig .gitignore .nvmrc .prettierignore .prettierrc.json eslint.config.mjs stylelint.config.mjs package.json package-lock.json scripts/setup-local-config.mjs tsconfig.json vitest.config.ts project.config.json miniprogram logo
    git commit -m "chore: 初始化小程序工程"

## Task 2：建立前端 API 契约、扫码解析和调用封装

**Files:**

- Create: miniprogram/models/api.ts
- Create: miniprogram/utils/scan.ts
- Create: miniprogram/utils/request-id.ts
- Create: miniprogram/services/cloud-api.ts
- Create: tests/scan.test.ts
- Create: tests/request-id.test.ts

- [ ] **Step 1：先写扫码解析失败测试**

tests/scan.test.ts：

    import { describe, expect, it } from 'vitest';
    import { parseInternalCode } from '../miniprogram/utils/scan';

    describe('parseInternalCode', () => {
      it('解析物品内部二维码', () => {
        expect(parseInternalCode('qyt:v1:item:item-123')).toEqual({
          kind: 'item',
          id: 'item-123'
        });
      });

      it('解析设备内部二维码', () => {
        expect(parseInternalCode('qyt:v1:instance:device-9')).toEqual({
          kind: 'instance',
          id: 'device-9'
        });
      });

      it.each(['', 'qyt:v2:item:a', 'qyt:v1:unknown:a', '6901234567890'])(
        '拒绝非内部码 %s',
        (value) => expect(parseInternalCode(value)).toBeNull()
      );
    });

Run:

    npm test -- tests/scan.test.ts

Expected: FAIL，提示 miniprogram/utils/scan 不存在。

- [ ] **Step 2：实现严格的内部二维码解析**

miniprogram/utils/scan.ts：

    export type InternalTarget =
      | { kind: 'item'; id: string }
      | { kind: 'instance'; id: string };

    const INTERNAL_CODE = /^qyt:v1:(item|instance):([A-Za-z0-9_-]+)$/;

    export function parseInternalCode(raw: string): InternalTarget | null {
      const match = INTERNAL_CODE.exec(raw.trim());
      if (!match) return null;
      const kind = match[1];
      const id = match[2];
      if (!id || (kind !== 'item' && kind !== 'instance')) return null;
      return { kind, id };
    }

Run:

    npm test -- tests/scan.test.ts

Expected: 4 tests PASS。

- [ ] **Step 3：测试并实现幂等请求编号**

tests/request-id.test.ts：

    import { describe, expect, it, vi } from 'vitest';
    import { createRequestId } from '../miniprogram/utils/request-id';

    describe('createRequestId', () => {
      it('组合时间和随机值', () => {
        vi.spyOn(Date, 'now').mockReturnValue(1720000000000);
        expect(createRequestId(() => 0.123456)).toBe('1720000000000-123456');
      });
    });

实现：

    export function createRequestId(random: () => number = Math.random): string {
      return String(Date.now()) + '-' + String(Math.floor(random() * 1_000_000)).padStart(6, '0');
    }

Run:

    npm test -- tests/request-id.test.ts

Expected: PASS。

- [ ] **Step 4：定义前端契约和统一云函数客户端**

models/api.ts 至少定义：

    export type TrackingMode = 'quantity' | 'serialized';
    export type InstanceStatus = 'in_stock' | 'out_of_stock';
    export type MovementType = 'inbound' | 'outbound' | 'adjustment';

    export type ApiErrorCode =
      | 'AUTH_NOT_CONFIGURED'
      | 'AUTH_FORBIDDEN'
      | 'VALIDATION_FAILED'
      | 'NOT_FOUND'
      | 'BARCODE_CONFLICT'
      | 'STOCK_INSUFFICIENT'
      | 'STATE_CONFLICT'
      | 'NETWORK_ERROR'
      | 'INTERNAL_ERROR';

    export type ApiResult<T> =
      | { ok: true; data: T }
      | { ok: false; error: { code: ApiErrorCode; message: string } };

    export interface BootstrapData {
      openid: string;
      configured: boolean;
      authorized: boolean;
    }

    export interface ApiRequest<T> {
      action: string;
      payload: T;
      requestId?: string;
    }

services/cloud-api.ts：

    import type { ApiRequest, ApiResult } from '../models/api';

    export async function callApi<TPayload, TData>(
      action: string,
      payload: TPayload,
      requestId?: string
    ): Promise<ApiResult<TData>> {
      try {
        const request: ApiRequest<TPayload> = { action, payload };
        if (requestId) request.requestId = requestId;
        const response = await wx.cloud.callFunction({ name: 'inventory-api', data: request });
        return response.result as ApiResult<TData>;
      } catch {
        return {
          ok: false,
          error: { code: 'NETWORK_ERROR', message: '网络异常，请稍后重试' }
        };
      }
    }

- [ ] **Step 5：运行检查并提交**

Run:

    npm run verify

Expected: typecheck、lint 和 5 个测试通过。

    git add miniprogram/models miniprogram/utils miniprogram/services tests
    git commit -m "feat: 添加前端服务契约"

## Task 3：建立云函数入口、响应封装与管理员鉴权

**Files:**

- Create: cloudfunctions/inventory-api/package.json
- Create: cloudfunctions/inventory-api/tsconfig.json
- Create: cloudfunctions/inventory-api/tsconfig.build.json
- Create: cloudfunctions/inventory-api/src/api/contracts.ts
- Create: cloudfunctions/inventory-api/src/api/router.ts
- Create: cloudfunctions/inventory-api/src/auth/authorize.ts
- Create: cloudfunctions/inventory-api/src/domain/errors.ts
- Create: cloudfunctions/inventory-api/src/index.ts
- Create: cloudfunctions/inventory-api/test/auth.test.ts
- Modify: package.json

- [ ] **Step 1：创建云函数独立包**

cloudfunctions/inventory-api/package.json：

    {
      "name": "inventory-api",
      "version": "0.1.0",
      "private": true,
      "main": "dist/index.js",
      "scripts": {
        "build": "tsc -p tsconfig.build.json",
        "typecheck": "tsc -p tsconfig.json --noEmit",
        "test": "vitest run",
        "verify": "npm run typecheck && npm test && npm run build"
      },
      "dependencies": {
        "wx-server-sdk": "4.0.2"
      },
      "devDependencies": {
        "@types/node": "26.2.0",
        "typescript": "6.0.3",
        "vitest": "4.1.11"
      }
    }

tsconfig 使用 CommonJS 输出：

    {
      "compilerOptions": {
        "target": "ES2022",
        "module": "CommonJS",
        "moduleResolution": "Node",
        "strict": true,
        "noUncheckedIndexedAccess": true,
        "esModuleInterop": true,
        "skipLibCheck": true,
        "types": ["node"]
      },
      "include": ["src/**/*.ts", "test/**/*.ts"]
    }

tsconfig.build.json：

    {
      "extends": "./tsconfig.json",
      "compilerOptions": {
        "noEmit": false,
        "rootDir": "src",
        "outDir": "dist"
      },
      "include": ["src/**/*.ts"],
      "exclude": ["test/**/*.ts"]
    }

- [ ] **Step 2：先写鉴权测试**

    import { describe, expect, it } from 'vitest';
    import { getAccess } from '../src/auth/authorize';

    describe('getAccess', () => {
      it('未配置管理员时只允许 bootstrap', () => {
        expect(getAccess('openid-a', undefined)).toEqual({
          openid: 'openid-a',
          configured: false,
          authorized: false
        });
      });

      it('只授权完全相同的 OpenID', () => {
        expect(getAccess('openid-a', 'openid-a').authorized).toBe(true);
        expect(getAccess('openid-b', 'openid-a').authorized).toBe(false);
      });
    });

Run:

    npm --prefix cloudfunctions/inventory-api install
    npm --prefix cloudfunctions/inventory-api test

Expected: FAIL，提示 authorize 模块不存在。

- [ ] **Step 3：实现鉴权和稳定错误**

domain/errors.ts：

    export type ErrorCode =
      | 'AUTH_NOT_CONFIGURED'
      | 'AUTH_FORBIDDEN'
      | 'VALIDATION_FAILED'
      | 'NOT_FOUND'
      | 'BARCODE_CONFLICT'
      | 'STOCK_INSUFFICIENT'
      | 'STATE_CONFLICT'
      | 'INTERNAL_ERROR';

    export class DomainError extends Error {
      constructor(
        public readonly code: ErrorCode,
        message: string
      ) {
        super(message);
      }
    }

auth/authorize.ts：

    import { DomainError } from '../domain/errors';

    export interface AccessState {
      openid: string;
      configured: boolean;
      authorized: boolean;
    }

    export function getAccess(openid: string, configuredOpenid: string | undefined): AccessState {
      const admin = configuredOpenid?.trim();
      return {
        openid,
        configured: Boolean(admin),
        authorized: Boolean(admin) && openid === admin
      };
    }

    export function requireAdmin(access: AccessState): void {
      if (!access.configured) throw new DomainError('AUTH_NOT_CONFIGURED', '尚未配置管理员');
      if (!access.authorized) throw new DomainError('AUTH_FORBIDDEN', '当前微信用户无管理权限');
    }

- [ ] **Step 4：实现可注入动作的路由器**

contracts.ts：

    import type { ErrorCode } from '../domain/errors';

    export interface ApiEvent {
      action?: unknown;
      payload?: unknown;
      requestId?: unknown;
    }

    export type ApiResult<T> =
      | { ok: true; data: T }
      | { ok: false; error: { code: ErrorCode; message: string } };

router.ts：

    import { DomainError } from '../domain/errors';
    import { getAccess, requireAdmin } from '../auth/authorize';
    import type { ApiEvent, ApiResult } from './contracts';

    type Action = (payload: unknown, requestId: string | undefined) => Promise<unknown>;

    export function createRouter(
      getOpenid: () => string,
      getAdminOpenid: () => string | undefined,
      actions: Record<string, Action>
    ) {
      return async (event: ApiEvent): Promise<ApiResult<unknown>> => {
        try {
          if (typeof event.action !== 'string') {
            throw new DomainError('VALIDATION_FAILED', '缺少有效的 action');
          }
          const access = getAccess(getOpenid(), getAdminOpenid());
          if (event.action === 'bootstrap') return { ok: true, data: access };
          requireAdmin(access);
          const action = actions[event.action];
          if (!action) throw new DomainError('NOT_FOUND', '未知操作');
          const requestId = typeof event.requestId === 'string' ? event.requestId : undefined;
          return { ok: true, data: await action(event.payload, requestId) };
        } catch (error) {
          if (error instanceof DomainError) {
            return { ok: false, error: { code: error.code, message: error.message } };
          }
          return { ok: false, error: { code: 'INTERNAL_ERROR', message: '服务暂时不可用' } };
        }
      };
    }

- [ ] **Step 5：接入 wx-server-sdk，但不记录 OpenID**

index.ts：

    import cloud from 'wx-server-sdk';
    import { createRouter } from './api/router';

    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

    const router = createRouter(
      () => cloud.getWXContext().OPENID,
      () => process.env.ADMIN_OPENID,
      {}
    );

    export const main = router;

不得 console.log 事件、wxContext、环境变量或完整错误对象。

- [ ] **Step 6：验证并提交**

Run:

    npm --prefix cloudfunctions/inventory-api run verify

Expected: 鉴权测试 PASS，dist/index.js 生成。

修改根 package.json，把 cloud verify 加入 verify：

    "verify:cloud": "npm --prefix cloudfunctions/inventory-api run verify",
    "verify": "npm run typecheck && npm run lint:ts && npm run lint:style && npm run format:check && npm test && npm run verify:cloud"

    git add package.json package-lock.json cloudfunctions/inventory-api
    git commit -m "feat: 添加云函数鉴权入口"

## Task 4：定义领域模型、校验和内部编码

**Files:**

- Create: cloudfunctions/inventory-api/src/domain/types.ts
- Create: cloudfunctions/inventory-api/src/domain/validation.ts
- Create: cloudfunctions/inventory-api/src/domain/codes.ts
- Create: cloudfunctions/inventory-api/test/domain.test.ts

- [ ] **Step 1：写失败测试覆盖关键不变量**

    import { describe, expect, it } from 'vitest';
    import { createInternalCode } from '../src/domain/codes';
    import { validateItemInput, validateQuantityChange } from '../src/domain/validation';

    describe('domain validation', () => {
      it('拒绝空名称', () => {
        expect(() =>
          validateItemInput({ name: ' ', categoryId: 'c1', trackingMode: 'quantity', unit: '个' })
        ).toThrow('物品名称不能为空');
      });

      it('拒绝负数调整目标', () => {
        expect(() => validateQuantityChange({ type: 'adjustment', targetQuantity: -1, note: '盘点' }))
          .toThrow('调整后的库存不能小于零');
      });

      it('生成可预测内部编码', () => {
        expect(createInternalCode('ITEM', new Date('2026-08-23T01:02:03Z'), () => 0.42))
          .toBe('QYT-ITEM-20260823-420000');
      });
    });

Run: npm --prefix cloudfunctions/inventory-api test

Expected: FAIL，提示领域模块不存在。

- [ ] **Step 2：定义领域实体**

types.ts 定义 Category、Item、ItemInstance 和 StockMovement，字段名必须与设计文档一致：

    export type TrackingMode = 'quantity' | 'serialized';
    export type InstanceStatus = 'in_stock' | 'out_of_stock';
    export type MovementType = 'inbound' | 'outbound' | 'adjustment';

    export interface Item {
      id: string;
      name: string;
      categoryId: string;
      trackingMode: TrackingMode;
      unit: string;
      internalCode: string;
      barcode?: string;
      quantity: number;
      imageFileIds: string[];
      note: string;
      enabled: boolean;
      version: number;
      createdAt: Date;
      updatedAt: Date;
    }

    export interface ItemInstance {
      id: string;
      itemId: string;
      internalCode: string;
      externalBarcode?: string;
      status: InstanceStatus;
      imageFileIds: string[];
      note: string;
      version: number;
      createdAt: Date;
      updatedAt: Date;
    }

    export interface StockMovement {
      id: string;
      requestId: string;
      itemId: string;
      instanceId?: string;
      type: MovementType;
      quantity: number;
      beforeQuantity: number;
      afterQuantity: number;
      note: string;
      occurredAt: Date;
    }

- [ ] **Step 3：实现确定性校验和编码生成**

validation.ts 必须：

- trim 名称、分类、单位、条码和备注。
- quantity 模式强制 quantity 从 0 开始。
- inbound/outbound 仅接受正整数 quantity。
- adjustment 接受非负整数 targetQuantity，并强制非空 note。
- 普通 item.update 不接受 quantity；普通 instance.update 不接受 status。

核心实现：

    import { DomainError } from './errors';

    function required(value: string, message: string): string {
      const normalized = value.trim();
      if (!normalized) throw new DomainError('VALIDATION_FAILED', message);
      return normalized;
    }

    export function validateItemInput(input: {
      name: string;
      categoryId: string;
      trackingMode: 'quantity' | 'serialized';
      unit: string;
      barcode?: string;
      note?: string;
      imageFileIds?: string[];
    }) {
      return {
        name: required(input.name, '物品名称不能为空'),
        categoryId: required(input.categoryId, '请选择分类'),
        trackingMode: input.trackingMode,
        unit: required(input.unit, '计量单位不能为空'),
        ...(input.barcode?.trim() ? { barcode: input.barcode.trim() } : {}),
        note: input.note?.trim() ?? '',
        imageFileIds: input.imageFileIds ?? []
      };
    }

codes.ts：

    export function createInternalCode(
      kind: 'ITEM' | 'DEVICE',
      now: Date,
      random: () => number
    ): string {
      const day = now.toISOString().slice(0, 10).replaceAll('-', '');
      const suffix = String(Math.floor(random() * 1_000_000)).padStart(6, '0');
      return 'QYT-' + kind + '-' + day + '-' + suffix;
    }

- [ ] **Step 4：运行测试并提交**

Run: npm --prefix cloudfunctions/inventory-api test

Expected: 所有领域测试 PASS。

    git add cloudfunctions/inventory-api/src/domain cloudfunctions/inventory-api/test/domain.test.ts
    git commit -m "feat: 定义库存领域模型"

## Task 5：实现分类与物品主档服务

**Files:**

- Create: cloudfunctions/inventory-api/src/repositories/inventory-repository.ts
- Create: cloudfunctions/inventory-api/src/services/catalog-service.ts
- Create: cloudfunctions/inventory-api/test/memory-repository.ts
- Create: cloudfunctions/inventory-api/test/catalog-service.test.ts

- [ ] **Step 1：先写服务失败测试**

测试文件必须包含五个具名用例：

- 新建数量型物品时库存固定为零。
- 拒绝全局重复的条码或内部编码。
- 存在流水后拒绝切换 trackingMode。
- expectedVersion 过期时返回 STATE_CONFLICT。
- 停用物品而不是删除。
- 分类名称在启用分类中唯一。

使用固定时钟和随机数断言：

    const item = await service.createItem({
      name: 'Type-C 数据线',
      categoryId: 'accessories',
      trackingMode: 'quantity',
      unit: '条',
      barcode: '690000000001'
    });
    expect(item.quantity).toBe(0);
    expect(item.internalCode).toBe('QYT-ITEM-20260823-420000');

Run: npm --prefix cloudfunctions/inventory-api test

Expected: FAIL，提示 repository 和 catalog service 不存在。

- [ ] **Step 2：定义最小持久化接口**

inventory-repository.ts：

    import type { Item, ItemInstance, StockMovement } from '../domain/types';

    export interface CategoryRecord {
      id: string;
      name: string;
      sortOrder: number;
      enabled: boolean;
      createdAt: Date;
      updatedAt: Date;
    }

    export interface InventoryTransaction {
      getItem(id: string): Promise<Item | null>;
      saveItem(item: Item): Promise<void>;
      getInstance(id: string): Promise<ItemInstance | null>;
      saveInstance(instance: ItemInstance): Promise<void>;
      findMovement(requestId: string): Promise<StockMovement | null>;
      addMovement(movement: StockMovement): Promise<void>;
    }

    export interface InventoryRepository {
      transaction<T>(work: (tx: InventoryTransaction) => Promise<T>): Promise<T>;
      listCategories(includeDisabled: boolean): Promise<CategoryRecord[]>;
      findCategoryByName(name: string): Promise<CategoryRecord | null>;
      saveCategory(category: CategoryRecord): Promise<void>;
      getItem(id: string): Promise<Item | null>;
      listItems(query: string, categoryId?: string, trackingMode?: string): Promise<Item[]>;
      saveItem(item: Item): Promise<void>;
      findScannableCode(code: string): Promise<{ kind: 'item' | 'instance'; id: string } | null>;
      hasMovements(itemId: string): Promise<boolean>;
      listInstances(itemId: string): Promise<ItemInstance[]>;
      listMovements(itemId: string, limit: number): Promise<StockMovement[]>;
      countSummary(): Promise<{ itemTypes: number; quantityTotal: number; devicesInStock: number }>;
    }

- [ ] **Step 3：实现内存仓库**

memory-repository.ts 使用 Map 保存四类实体。transaction 必须克隆 Map，在 work 成功时替换原 Map，在异常时丢弃克隆，以便测试真实回滚语义。findScannableCode 对 Item.internalCode、Item.barcode、ItemInstance.internalCode、ItemInstance.externalBarcode 做同一规范化比较。

- [ ] **Step 4：实现 catalog service**

CatalogService 构造函数注入 repository、now 和 random。createItem 依次：

1. validateItemInput。
2. 验证 category 存在且启用。
3. 生成内部编码并检查全局冲突。
4. 检查可选条码全局冲突。
5. 创建 quantity=0、enabled=true、version=1 的 Item。
6. 保存并返回。

updateItem 必须读取现有记录并比较输入 expectedVersion；版本不一致抛 STATE_CONFLICT。当 hasMovements 为 true 时拒绝 trackingMode 变化；只更新主档字段并把 version 加一，不修改 quantity。disableItem 同样校验 expectedVersion，只设置 enabled=false。

- [ ] **Step 5：验证并提交**

Run:

    npm --prefix cloudfunctions/inventory-api test
    npm --prefix cloudfunctions/inventory-api run typecheck

Expected: catalog tests PASS，TypeScript 无错误。

    git add cloudfunctions/inventory-api/src/repositories cloudfunctions/inventory-api/src/services/catalog-service.ts cloudfunctions/inventory-api/test
    git commit -m "feat: 实现物品主档服务"

## Task 6：实现事务库存、设备、幂等和流水

**Files:**

- Create: cloudfunctions/inventory-api/src/services/stock-service.ts
- Create: cloudfunctions/inventory-api/test/stock-service.test.ts

- [ ] **Step 1：写数量型库存失败测试**

测试文件必须包含：入库同时更新数量并写流水、库存不足完整回滚、调整库存要求原因、相同 requestId 不重复变更四个用例。

关键断言：

    const first = await service.changeQuantity({
      requestId: 'req-1',
      itemId: 'item-1',
      type: 'inbound',
      quantity: 5,
      note: '首批入库'
    });
    const repeated = await service.changeQuantity({
      requestId: 'req-1',
      itemId: 'item-1',
      type: 'inbound',
      quantity: 5,
      note: '首批入库'
    });
    expect(first.afterQuantity).toBe(5);
    expect(repeated.id).toBe(first.id);
    expect((await repository.getItem('item-1'))?.quantity).toBe(5);

- [ ] **Step 2：实现数量型事务**

changeQuantity 在 repository.transaction 内：

- 先 findMovement(requestId)，存在则原样返回。
- 读取 Item，要求 enabled 且 trackingMode=quantity。
- inbound/outbound 只接受正整数，adjustment 使用 targetQuantity。
- 计算 afterQuantity；小于 0 抛 STOCK_INSUFFICIENT。
- 比较输入 expectedVersion；不一致抛 STATE_CONFLICT。Item.version 加一，保存 Item。
- 创建 StockMovement；quantity 保存绝对变动量，beforeQuantity/afterQuantity 保存快照。
- addMovement 后返回流水。

不得在事务外写数量或流水。

- [ ] **Step 3：写并实现独立设备库存测试**

测试文件必须包含：创建设备同时产生 inbound 流水、在库设备不能重复入库、出库设备不能重复出库、普通设备编辑不能修改 status 四个用例。

createInstance 在同一事务内生成 QYT-DEVICE 编码、检查 externalBarcode 全局冲突、创建 status=in_stock 的设备并写 quantity=1 的 inbound 流水。changeInstanceStatus 比较 expectedVersion，只允许 in_stock -> out_of_stock 或反向切换，并在同一事务中增加 version、更新状态和写对应流水。

- [ ] **Step 4：运行服务测试**

Run: npm --prefix cloudfunctions/inventory-api test

Expected: 数量型、独立设备、幂等和回滚测试全部 PASS。

- [ ] **Step 5：提交**

    git add cloudfunctions/inventory-api/src/services/stock-service.ts cloudfunctions/inventory-api/test/stock-service.test.ts cloudfunctions/inventory-api/test/memory-repository.ts
    git commit -m "feat: 实现库存变动事务"

## Task 7：实现查询、扫码、CloudBase 仓库和动作接线

**Files:**

- Create: cloudfunctions/inventory-api/src/services/query-service.ts
- Create: cloudfunctions/inventory-api/src/repositories/cloudbase-repository.ts
- Create: cloudfunctions/inventory-api/test/query-service.test.ts
- Create: cloudfunctions/inventory-api/test/cloudbase-repository.test.ts
- Create: cloudfunctions/inventory-api/test/router.test.ts
- Modify: cloudfunctions/inventory-api/src/index.ts
- Modify: cloudfunctions/inventory-api/src/api/router.ts

- [ ] **Step 1：写查询和扫码失败测试**

测试文件必须包含：内部二维码按目标 ID 解析、普通条码先匹配设备再匹配物品、未知条码返回 null、首页汇总排除停用物品、详情按 occurredAt 倒序返回最近 100 条流水五个用例。

至少先写出未知条码用例：

    it('未知条码返回 null', async () => {
      const repository = new MemoryInventoryRepository();
      const service = new QueryService(repository);
      await expect(service.scanResolve('690000009999')).resolves.toBeNull();
    });

Run: npm --prefix cloudfunctions/inventory-api test

Expected: FAIL，提示 QueryService 不存在。

- [ ] **Step 2：实现 QueryService**

scanResolve(raw)：

1. trim，空值抛 VALIDATION_FAILED。
2. 匹配 /^qyt:v1:(item|instance):([A-Za-z0-9_-]+)$/，并验证目标存在。
3. 否则调用 repository.findScannableCode。
4. 未命中返回 null，不抛错误。

getItemDetail(id) 并行读取 item、instances 和 movements；item 不存在抛 NOT_FOUND。summary 直接返回 repository.countSummary。

- [ ] **Step 3：实现 CloudBase 仓库**

cloudbase-repository.ts 接收 cloud.database() 结果，不在模块顶层创建数据库，便于测试。数据库类型定义为：

    import cloud from 'wx-server-sdk';

    type CloudDatabase = ReturnType<typeof cloud.database>;

CloudbaseInventoryRepository 必须显式 implements InventoryRepository，构造函数只保存 CloudDatabase。类中逐项实现接口全部方法，不允许用类型断言跳过缺失方法。transaction 调用 db.runTransaction，并把 createTransactionAdapter(transaction) 传给领域回调；createTransactionAdapter 完整实现 getItem、saveItem、getInstance、saveInstance、findMovement、addMovement。集中提供 mapItem、mapInstance、mapMovement、toCloudDate。数据库字段使用设计文档中的下划线 _id，领域层使用 id。cloudbase-repository.test.ts 用模拟 database/transaction 验证成功提交、异常回滚和字段映射。

集合权限设置为仅管理端后，云函数使用：

    const db = cloud.database({ env: cloud.DYNAMIC_CURRENT_ENV });

- [ ] **Step 4：接线所有动作**

index.ts 构建 repository、CatalogService、StockService、QueryService，把以下动作注册到 router：

    dashboard.summary
    category.list
    category.save
    category.disable
    item.list
    item.get
    item.create
    item.update
    item.disable
    instance.create
    instance.update
    stock.change
    scan.resolve

router.test.ts 注入假 OPENID 和内存仓库，至少验证：

- bootstrap 无需管理员。
- 未配置和非管理员不能调用 item.list。
- 管理员可以调用 item.list。
- 未知 action 返回 NOT_FOUND。
- 未处理异常只返回 INTERNAL_ERROR，不泄露原错误文本。

- [ ] **Step 5：验证云函数**

Run:

    npm --prefix cloudfunctions/inventory-api run verify

Expected: 所有云函数测试通过，dist/index.js 构建成功。

- [ ] **Step 6：提交**

    git add cloudfunctions/inventory-api/src cloudfunctions/inventory-api/test
    git commit -m "feat: 接入云开发数据服务"

## Task 8：实现启动状态和品牌首页

**Files:**

- Modify: miniprogram/pages/index/index.ts
- Modify: miniprogram/pages/index/index.json
- Modify: miniprogram/pages/index/index.wxml
- Modify: miniprogram/pages/index/index.wxss
- Modify: miniprogram/app.json
- Modify: miniprogram/models/api.ts

- [ ] **Step 1：补齐首页 API 类型**

新增：

    export interface DashboardSummary {
      itemTypes: number;
      quantityTotal: number;
      devicesInStock: number;
    }

- [ ] **Step 2：实现四态首页控制器**

index.ts 的 data 使用判别状态：

    type PageState = 'loading' | 'setup' | 'forbidden' | 'ready' | 'error';

    Page({
      data: {
        state: 'loading' as PageState,
        openid: '',
        summary: { itemTypes: 0, quantityTotal: 0, devicesInStock: 0 }
      },
      async onShow() {
        const bootstrap = await callApi<Record<string, never>, BootstrapData>('bootstrap', {});
        if (!bootstrap.ok) return this.setData({ state: 'error' });
        if (!bootstrap.data.configured) {
          return this.setData({ state: 'setup', openid: bootstrap.data.openid });
        }
        if (!bootstrap.data.authorized) return this.setData({ state: 'forbidden' });
        const summary = await callApi<Record<string, never>, DashboardSummary>('dashboard.summary', {});
        this.setData(summary.ok ? { state: 'ready', summary: summary.data } : { state: 'error' });
      },
      copyOpenid() {
        void wx.setClipboardData({ data: this.data.openid });
      },
      openItems() {
        void wx.navigateTo({ url: '/pages/items/index' });
      },
      openCategories() {
        void wx.navigateTo({ url: '/pages/categories/index' });
      }
    });

- [ ] **Step 3：实现品牌首页 WXML**

使用 TDesign Button、Grid、Result、Loading 和 Empty。setup 状态必须显示“复制 OpenID”，forbidden 不显示 OpenID，ready 显示 Logo、三个统计卡和四个入口。index.json 按需声明：

    {
      "usingComponents": {
        "t-button": "tdesign-miniprogram/button/button",
        "t-grid": "tdesign-miniprogram/grid/grid",
        "t-grid-item": "tdesign-miniprogram/grid/grid-item",
        "t-result": "tdesign-miniprogram/result/result",
        "t-loading": "tdesign-miniprogram/loading/loading"
      }
    }

- [ ] **Step 4：开发者工具烟雾检查**

Run:

    npm run verify

Expected: 自动化检查通过。

在开发者工具执行“工具 -> 构建 npm”，Expected: miniprogram/miniprogram_npm/tdesign-miniprogram 生成，首页不出现组件找不到错误。

- [ ] **Step 5：提交**

    git add miniprogram/app.json miniprogram/models/api.ts miniprogram/pages/index
    git commit -m "feat: 添加品牌管理首页"

## Task 9：实现分类、物品列表和物品表单

**Files:**

- Create: miniprogram/pages/categories/index.ts
- Create: miniprogram/pages/categories/index.json
- Create: miniprogram/pages/categories/index.wxml
- Create: miniprogram/pages/categories/index.wxss
- Create: miniprogram/pages/items/index.ts
- Create: miniprogram/pages/items/index.json
- Create: miniprogram/pages/items/index.wxml
- Create: miniprogram/pages/items/index.wxss
- Create: miniprogram/pages/item-form/index.ts
- Create: miniprogram/pages/item-form/index.json
- Create: miniprogram/pages/item-form/index.wxml
- Create: miniprogram/pages/item-form/index.wxss
- Modify: miniprogram/app.json
- Modify: miniprogram/models/api.ts

- [ ] **Step 1：增加分类和物品 DTO**

前端 DTO 与云端返回字段一致：Category、ItemListItem、ItemDetail。ItemListItem 至少包含 id、name、trackingMode、unit、quantity、inStockCount、internalCode、barcode、enabled、imageFileIds。

- [ ] **Step 2：实现分类管理**

页面 onShow 调 category.list；新增和重命名调用 category.save；停用前使用 t-dialog 二次确认，再调用 category.disable。分类名称 trim 后为空时不发请求。停用分类仍显示在“已停用”分组，表单选择器不允许选中。

- [ ] **Step 3：实现物品列表**

页面包含 t-search、分类筛选、trackingMode 筛选和空状态。搜索输入 300ms 防抖，筛选变化后重新加载完整结果。点击行时编码参数：

    void wx.navigateTo({
      url: '/pages/item-detail/index?id=' + encodeURIComponent(item.id)
    });

新增按钮进入：

    /pages/item-form/index

- [ ] **Step 4：实现物品表单**

表单使用 t-input、t-radio-group、t-picker、t-textarea 和 t-button。提交数据只包含主档字段，不包含 quantity。编辑已有流水的物品时 trackingMode 控件禁用，服务端仍再次校验。

提交成功后：

    wx.showToast({ title: '保存成功', icon: 'success' });
    setTimeout(() => wx.navigateBack(), 400);

条码冲突显示服务端明确消息，其他业务错误通过统一 showApiError 映射。

- [ ] **Step 5：验证与提交**

Run: npm run verify

Expected: 自动化检查通过。

手动检查：空分类、空物品、搜索无结果、数量型表单、独立设备型表单、编辑停用物品均可渲染。

    git add miniprogram/app.json miniprogram/models/api.ts miniprogram/pages/categories miniprogram/pages/items miniprogram/pages/item-form
    git commit -m "feat: 添加物品主档页面"

## Task 10：实现详情、出入库、扫码、二维码与图片

**Files:**

- Create: miniprogram/services/image-service.ts
- Create: miniprogram/pages/item-detail/index.ts
- Create: miniprogram/pages/item-detail/index.json
- Create: miniprogram/pages/item-detail/index.wxml
- Create: miniprogram/pages/item-detail/index.wxss
- Create: miniprogram/pages/stock/index.ts
- Create: miniprogram/pages/stock/index.json
- Create: miniprogram/pages/stock/index.wxml
- Create: miniprogram/pages/stock/index.wxss
- Modify: miniprogram/pages/index/index.ts
- Modify: miniprogram/pages/item-form/index.ts
- Modify: miniprogram/pages/item-form/index.wxml
- Modify: miniprogram/app.json

- [ ] **Step 1：实现图片服务**

image-service.ts：

    export async function chooseAndUploadImages(itemId: string): Promise<string[]> {
      const selected = await wx.chooseMedia({
        count: 3,
        mediaType: ['image'],
        sourceType: ['album', 'camera']
      });
      const uploaded: string[] = [];
      for (const file of selected.tempFiles) {
        const compressed = await wx.compressImage({ src: file.tempFilePath, quality: 75 });
        const suffix = file.tempFilePath.split('.').pop() ?? 'jpg';
        const cloudPath = 'items/' + itemId + '/' + Date.now() + '-' + uploaded.length + '.' + suffix;
        const result = await wx.cloud.uploadFile({ cloudPath, filePath: compressed.tempFilePath });
        uploaded.push(result.fileID);
      }
      return uploaded;
    }

    export async function removeUnlinkedFiles(fileIds: string[]): Promise<void> {
      if (fileIds.length === 0) return;
      await wx.cloud.deleteFile({ fileList: fileIds });
    }

捕获清理失败时只显示通用警告，不输出文件 ID。

- [ ] **Step 2：实现详情页和 TDesign QRCode**

详情页按 trackingMode：

- quantity 显示当前数量和单位。
- serialized 显示设备列表及在库状态。
- 两者都显示最近 100 条流水。

内部二维码使用：

    {
      "usingComponents": {
        "t-qrcode": "tdesign-miniprogram/qrcode/qrcode",
        "t-cell": "tdesign-miniprogram/cell/cell",
        "t-tag": "tdesign-miniprogram/tag/tag",
        "t-button": "tdesign-miniprogram/button/button"
      }
    }

物品二维码 value：

    'qyt:v1:item:' + item.id

设备二维码 value：

    'qyt:v1:instance:' + instance.id

- [ ] **Step 3：实现库存操作页**

stock 页面 query 接收 itemId、可选 instanceId 和 operation。数量型 inbound/outbound 只接受正整数；adjustment 使用非负整数 targetQuantity 并强制备注。提交时生成一次 requestId，在网络重试时复用该值，成功后才清空。

独立设备：

- 新建设备调用 instance.create，可填写 externalBarcode 和备注。
- 已有设备入库或出库调用 stock.change。
- 不提供直接修改 status 的表单。

- [ ] **Step 4：接入首页扫码**

首页 handleScan：

    async handleScan() {
      const scan = await wx.scanCode({ scanType: ['barCode', 'qrCode'] });
      const result = await callApi<{ raw: string }, { kind: 'item' | 'instance'; id: string } | null>(
        'scan.resolve',
        { raw: scan.result }
      );
      if (!result.ok) return showApiError(result.error);
      if (!result.data) {
        return void wx.navigateTo({
          url: '/pages/item-form/index?barcode=' + encodeURIComponent(scan.result)
        });
      }
      const url = result.data.kind === 'item'
        ? '/pages/item-detail/index?id=' + encodeURIComponent(result.data.id)
        : '/pages/item-detail/index?instanceId=' + encodeURIComponent(result.data.id);
      void wx.navigateTo({ url });
    }

用户取消扫码不显示错误；其他异常显示“扫码失败，请重试”。

- [ ] **Step 5：把图片接入表单**

新建记录先保存主档取得 itemId，再上传图片并调用 item.update 关联 file IDs。若关联失败，调用 removeUnlinkedFiles。编辑记录保留旧图片，只删除用户明确移除且保存成功后的文件。

- [ ] **Step 6：验证与提交**

Run: npm run verify

Expected: 全部自动化检查通过。

开发者工具手动检查：商品条码未知码预填、内部物品码、内部设备码、取消扫码、图片上传失败、数量不足、重复点击和二维码渲染。

    git add miniprogram/app.json miniprogram/services/image-service.ts miniprogram/pages
    git commit -m "feat: 完成库存管理闭环"

## Task 11：补齐云端权限、索引和部署文档

**Files:**

- Create: docs/cloudbase/database-permissions.json
- Create: docs/cloudbase/storage-rules.template.json
- Create: docs/cloudbase/indexes.md
- Create: docs/cloudbase/deployment-checklist.md
- Create: README.md

- [ ] **Step 1：写数据库权限模板**

四个集合 categories、items、item_instances、stock_movements 均配置为客户端不可读写；文档明确所有访问由云函数管理端 SDK 完成。

- [ ] **Step 2：写存储规则模板**

storage-rules.template.json 使用明确替换标记：

    {
      "read": "auth != null && auth.openid == '__ADMIN_OPENID__'",
      "write": "auth != null && auth.openid == '__ADMIN_OPENID__'"
    }

deployment-checklist 要求部署者在导入控制台前仅在本地副本替换 __ADMIN_OPENID__，不得把真实 OpenID 提交到 Git。

- [ ] **Step 3：写索引清单**

indexes.md 明确创建：

- stock_movements.requestId：唯一升序索引。
- stock_movements.itemId + occurredAt：复合索引，occurredAt 降序。
- item_instances.itemId + status：复合索引。
- items.enabled + categoryId + trackingMode：列表筛选索引。
- categories.enabled + sortOrder：分类排序索引。

编码唯一性由单管理员服务端事务前检查；requestId 由数据库唯一索引做最终幂等保护。

- [ ] **Step 4：写 README**

README 按以下可执行顺序写明：

1. 使用 Node 24 和 npm install。
2. 打开微信开发者工具，导入仓库根目录。
3. 创建微信云开发环境；如需显式环境 ID，填写被忽略的 env.local.ts。
4. 开发者工具构建 npm。
5. 创建四个集合及索引，应用数据库权限。
6. 构建并上传 inventory-api，选择云端安装依赖。
7. 首次运行复制自己的 OpenID。
8. 在云函数环境变量设置 ADMIN_OPENID，在存储规则本地副本填同一值后导入。
9. 重新进入小程序，验证 ready 首页。
10. 运行 npm run verify。

同时说明云开发费用和配额需在控制台自行确认，不承诺固定免费额度。

- [ ] **Step 5：检查文档无真实凭据**

Run:

    rg -n "wxd4ae72f99ab8eaa7|ADMIN_OPENID|__ADMIN_OPENID__|CLOUD_ENV_ID|private.*key" README.md docs miniprogram/config .gitignore

Expected: 只出现现有公开 AppID、变量名、模板替换标记和忽略规则；不出现真实 OpenID、环境 ID 或私钥内容。

- [ ] **Step 6：提交**

    git add README.md docs/cloudbase
    git commit -m "docs: 添加云开发部署说明"

## Task 12：完整验证、开发者工具验收和交付检查

**Files:**

- Modify only if verification finds a scoped defect.

- [ ] **Step 1：从干净依赖状态验证可复现安装**

删除依赖前先确认目标目录只包含生成物：

    test -d node_modules
    test -d cloudfunctions/inventory-api/node_modules

然后使用可恢复安装流程：

    npm ci
    npm --prefix cloudfunctions/inventory-api ci

Expected: 两个 lockfile 均可复现安装，无依赖解析错误。

- [ ] **Step 2：运行全部自动化检查**

Run:

    npm run verify
    git diff --check

Expected: TypeScript、ESLint、Stylelint、Prettier、前端测试、云函数测试和云函数构建全部成功；git diff --check 无输出。

- [ ] **Step 3：检查安全边界**

Run:

    rg -n "console\.log|ADMIN_OPENID\s*=|openid.*payload|database\(" miniprogram cloudfunctions/inventory-api/src

Expected:

- miniprogram 中没有直接 cloud.database 调用。
- 没有硬编码 ADMIN_OPENID。
- 没有从 payload 接受 OpenID 做授权。
- 没有记录完整事件或 OpenID 的 console.log。

- [ ] **Step 4：在微信开发者工具完成四态验收**

依次验证并记录结果：

1. ADMIN_OPENID 未设置：显示 setup 和当前用户自己的 OpenID。
2. ADMIN_OPENID 为其他值：显示 forbidden，不显示 OpenID。
3. ADMIN_OPENID 为当前值且空库：显示 ready 和空数据。
4. 完成分类、两种物品、图片、扫码、入库、出库、调整和流水：数据一致。

再重复同一个 requestId 调用一次 stock.change，确认库存只变化一次。

- [ ] **Step 5：检查 Git 范围**

Run:

    git status --short
    git log --oneline --decorate -12
    git ls-files | rg "env\.local|private.*key|miniprogram_npm|node_modules|dist"

Expected:

- 工作树没有意外的已跟踪或未跟踪文件；project.private.config.json 被忽略但保留在本机。
- env.local.ts、私钥、node_modules、miniprogram_npm 和 dist 未被跟踪。
- 每个任务对应一个细粒度 Conventional Commit。

- [ ] **Step 6：处理最终验证结果**

若验证失败，回到引入该缺陷的任务，先补回归测试，再按该任务列出的精确文件路径提交修复；不得使用 git add -A。若验证全部通过，不创建空提交。

## 实现阶段参考资料

- TDesign Miniprogram 官方仓库：https://github.com/Tencent/tdesign-miniprogram
- TDesign Miniprogram 组件文档：https://tdesign.tencent.com/miniprogram/
- TDesign MCP Server：https://cnb.cool/tencent/tdesign/tdesign-mcp-server/-/blob/main/README.md
- 微信官方小程序示例：https://github.com/wechat-miniprogram/miniprogram-demo
- CloudBase 小程序云函数：https://docs.cloudbase.net/recipes/add-cloud-function-wechat-miniprogram
- CloudBase 服务端事务：https://docs.cloudbase.net/database/transaction
- Codex 项目级配置：https://learn.chatgpt.com/docs/config-file/config-reference

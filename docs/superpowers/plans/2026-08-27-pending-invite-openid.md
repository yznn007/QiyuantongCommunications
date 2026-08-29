# 待邀请页面显示 OpenID Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `pendingInvite` 状态下通过现有 `bootstrap` 调用返回当前运行实例的 OpenID，并在访问页显示、复制该值。

**Architecture:** 保持 `BootstrapService` 的权限判断和数据模型不变，由云函数 handler 在 `pendingInvite` 响应上附加 OpenID。小程序端扩展 `BootstrapDto` 和访问页状态，在待邀请页面渲染 OpenID 与复制按钮；`ready` 响应不包含 OpenID。

**Tech Stack:** TypeScript、Vitest、微信小程序 WXML/WXSS、`wx.setClipboardData`、CloudBase `wx-server-sdk`。

---

### Task 1: 扩展 bootstrap API 响应并覆盖测试

**Files:**
- Create: `cloudfunctions/inventory-api/src/api/bootstrap-response.ts`
- Modify: `cloudfunctions/inventory-api/src/index.ts:21,657-665`
- Test: `cloudfunctions/inventory-api/test/bootstrap-response.test.ts`

- [ ] **Step 1: Write the failing response-shaping test**

```ts
import { describe, expect, it } from 'vitest';
import { withBootstrapIdentity } from '../src/api/bootstrap-response';

describe('bootstrap API 响应', () => {
  it('pendingInvite 返回当前调用者 OpenID', () => {
    expect(withBootstrapIdentity({ state: 'pendingInvite' }, 'current-openid')).toEqual({
      state: 'pendingInvite',
      openid: 'current-openid'
    });
  });

  it('ready 响应不附加 OpenID', () => {
    const result = {
      state: 'ready' as const,
      userId: 'user-1',
      isOwner: true,
      roles: { admin: ['view'] }
    };
    expect(withBootstrapIdentity(result, 'current-openid')).toEqual(result);
  });
});
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run: `npm --prefix cloudfunctions/inventory-api test -- bootstrap-response.test.ts`

Expected: FAIL because `bootstrap-response.ts` and `withBootstrapIdentity` do not exist yet.

- [ ] **Step 3: Implement the response boundary and use it in the handler**

```ts
// cloudfunctions/inventory-api/src/api/bootstrap-response.ts
import type { BootstrapResult } from '../services/bootstrap-service';

export type BootstrapApiResult =
  | { state: 'pendingInvite'; openid: string }
  | Extract<BootstrapResult, { state: 'ready' }>;

export function withBootstrapIdentity(
  result: BootstrapResult,
  openid: string
): BootstrapApiResult {
  return result.state === 'pendingInvite' ? { state: 'pendingInvite', openid } : result;
}
```

In `index.ts`, import `withBootstrapIdentity` and replace the final `return result;` in the `bootstrap` handler with `return withBootstrapIdentity(result, openid);`. Keep the existing owner seeding before this return.

- [ ] **Step 4: Run the focused test and verify it passes**

Run: `npm --prefix cloudfunctions/inventory-api test -- bootstrap-response.test.ts`

Expected: PASS.

### Task 2: Update the miniprogram identity contract and access state

**Files:**
- Modify: `miniprogram/models/core-api.ts:202-211`
- Modify: `miniprogram/pages/access/access-state.ts:1-40`
- Modify: `tests/session-state.test.ts:22-58`
- Modify: `tests/stock-workspace-state.test.ts:59-73`

- [ ] **Step 1: Change the pending DTO and add state-model assertions**

Change `BootstrapDto` to:

```ts
export type BootstrapDto =
  | { state: 'pendingInvite'; openid: string }
  | {
      state: 'ready';
      userId: string;
      isOwner: boolean;
      roles: Partial<Record<string, CrudPermission[]>>;
    };
```

Change `buildAccessState` to accept an optional OpenID and preserve it only for a non-empty pending state:

```ts
export interface AccessUiState {
  status: AccessStatus;
  title: string;
  description: string;
  retryText: string;
  showRawIdentity: boolean;
  openid?: string;
}

export function buildAccessState(status: AccessStatus, openid?: string): AccessUiState {
  const copy = ACCESS_COPY[status];
  const normalizedOpenid = openid?.trim();
  return {
    status,
    title: copy.title,
    description: copy.description,
    retryText: status === 'loading' ? '刷新中' : '重新检查',
    showRawIdentity: status === 'pendingInvite' && Boolean(normalizedOpenid),
    ...(status === 'pendingInvite' && normalizedOpenid ? { openid: normalizedOpenid } : {})
  };
}
```

Update pending `BootstrapDto` fixtures to include `openid: 'current-openid'`, and assert that `buildAccessState('pendingInvite', 'current-openid')` returns `showRawIdentity: true` and the same value. Keep the ready-state assertion that no identity field is present.

- [ ] **Step 2: Run the focused frontend tests and verify the changed contract is covered**

Run: `npm test -- tests/session-state.test.ts tests/stock-workspace-state.test.ts`

Expected: PASS after all pending DTO fixtures include an OpenID.

### Task 3: Render and copy the current OpenID on the access page

**Files:**
- Modify: `miniprogram/pages/access/index.ts:1-42`
- Modify: `miniprogram/pages/access/index.wxml:1-12`
- Modify: `miniprogram/pages/access/index.wxss:1-30`
- Create: `tests/access-openid-template.test.ts`

- [ ] **Step 1: Add a template contract test**

```ts
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const template = readFileSync('miniprogram/pages/access/index.wxml', 'utf8');
const page = readFileSync('miniprogram/pages/access/index.ts', 'utf8');

describe('访问等待页 OpenID 展示', () => {
  it('只在需要时显示并支持复制当前 OpenID', () => {
    expect(template).toContain('accessState.showRawIdentity');
    expect(template).toContain('accessState.openid');
    expect(template).toContain('bindtap="copyOpenid"');
    expect(page).toContain('wx.setClipboardData');
  });
});
```

- [ ] **Step 2: Implement page data flow and copy action**

When handling a pending response, call `buildAccessState(result.data.state, result.data.openid)`. Add this page method:

```ts
copyOpenid() {
  const openid = this.data.accessState.openid;
  if (!openid) return;
  void wx.setClipboardData({
    data: openid,
    success: () => {
      void wx.showToast({ title: 'OpenID 已复制', icon: 'success' });
    },
    fail: () => {
      void wx.showToast({ title: '复制失败，请长按选择', icon: 'none' });
    }
  });
}
```

Add a pending-only identity panel below `qyt-empty-state`, showing `{{accessState.openid}}`, a selectable text value, the copy button, and the instruction “将此值配置为 INITIAL_OWNER_OPENID 后重新检查”. Add scoped card, wrapping, and button styles in `index.wxss`.

- [ ] **Step 3: Run page contract tests**

Run: `npm test -- tests/access-openid-template.test.ts tests/stock-workspace-state.test.ts`

Expected: PASS.

### Task 4: Full verification and delivery boundary

**Files:**
- Verify: `cloudfunctions/inventory-api/src/api/bootstrap-response.ts`
- Verify: `cloudfunctions/inventory-api/src/index.ts`
- Verify: `miniprogram/models/core-api.ts`
- Verify: `miniprogram/pages/access/access-state.ts`
- Verify: `miniprogram/pages/access/index.ts`
- Verify: `miniprogram/pages/access/index.wxml`
- Verify: `miniprogram/pages/access/index.wxss`
- Verify: `cloudfunctions/inventory-api/test/bootstrap-response.test.ts`
- Verify: `tests/access-openid-template.test.ts`
- Verify: `tests/session-state.test.ts`
- Verify: `tests/stock-workspace-state.test.ts`

- [ ] **Step 1: Run formatting and diff checks**

Run: `git diff --check && npm run format:check`

Expected: exit code 0 with no whitespace errors and no formatting violations.

- [ ] **Step 2: Run the full local verification**

Run: `npm run verify`

Expected: typecheck, ESLint, Stylelint, Prettier, all Vitest suites, cloud-function tests, and cloud-function build pass.

- [ ] **Step 3: Inspect the final diff and preserve unrelated work**

Run: `git status --short && git diff -- cloudfunctions/inventory-api/src/api/bootstrap-response.ts cloudfunctions/inventory-api/src/index.ts miniprogram/models/core-api.ts miniprogram/pages/access/access-state.ts miniprogram/pages/access/index.ts miniprogram/pages/access/index.wxml miniprogram/pages/access/index.wxss tests/access-openid-template.test.ts tests/session-state.test.ts tests/stock-workspace-state.test.ts`

Expected: only the approved OpenID response/display changes are present in the inspected paths; existing unrelated user changes remain untouched.

- [ ] **Step 4: Verify cloud deployment separately**

Deploy only `inventory-api` to the currently selected `cloudbase` environment from WeChat Developer Tools, recompile the simulator, and confirm the pending page displays the current OpenID and that the copy button works. Report deployment/runtime verification separately from local verification; do not claim this step passed until it is observed in the tool.

# Main Pages, Appearance, and Disabled Content Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 统一小程序主页面的顶部空间与尺寸系统，重构分类工具栏和个人中心，新增本地外观设置及停用内容永久删除。

**Architecture:** 外观偏好由 `utils/appearance.ts` 负责校验、本地存储、颜色派生、密度令牌与顶部安全区计算，各页面只同步一份展示数据并通过根节点 CSS 变量消费。三个 Tab 根页面使用自定义导航，个人中心只承担入口和状态摘要，停用内容与外观设置各自成为独立页面。云函数在事务内级联删除已停用物品、实例与库存记录，入口在事务成功后尽力清理云存储图片。

**Tech Stack:** 微信小程序 TypeScript/WXML/WXSS、TDesign Miniprogram 1.16.0、微信云开发、Vitest、ESLint、Stylelint、Prettier。

---

## File Structure

- Create `miniprogram/utils/appearance.ts`: 外观类型、默认值、校验、本地存储、颜色派生、CSS 变量和顶部安全区。
- Create `tests/appearance.test.ts`: 外观纯函数和存储边界测试。
- Modify `miniprogram/styles/tokens.wxss`, `miniprogram/app.wxss`: 补齐统一尺寸与明暗颜色令牌的静态回退值。
- Modify every page `index.ts` / `index.wxml`: 页面根节点同步并应用 `appearanceStyle`；三个 Tab 根页面额外应用 `topInsetPx`。
- Modify `miniprogram/custom-tab-bar/index.ts` / `.wxml` / `.wxss`: 悬浮导航同步本地主题。
- Modify `miniprogram/pages/index/*`: 自定义导航与紧凑品牌条。
- Modify `miniprogram/pages/categories/*`: 删除重复标题块，单行一级分类工具栏，TDesign Popover 管理入口。
- Modify `miniprogram/pages/profile/*`: 重构为身份卡与功能入口。
- Create `miniprogram/pages/appearance/*`: 本地主题、明暗、密度与恢复默认设置页。
- Create `miniprogram/pages/disabled-content/*`: 停用分类与物品的恢复、危险确认和永久删除页。
- Modify `miniprogram/app.json`: 注册新页面并为三个 Tab 根页面配合自定义导航。
- Modify `cloudfunctions/inventory-api/src/repositories/*`: 事务内列出和删除物品、实例与库存记录。
- Modify `cloudfunctions/inventory-api/src/services/catalog-service.ts`: `items.delete` 领域规则与级联删除。
- Modify `cloudfunctions/inventory-api/src/index.ts`: 注册 `items.delete` 并尽力清理云存储文件。
- Modify `cloudfunctions/inventory-api/test/*`: 永久删除事务、仓储适配与路由测试。
- Create/modify `tests/*`: 页面导航、模板、个人中心、外观页与停用页契约测试。

### Task 1: 外观模型、颜色派生与本地存储

**Files:**

- Create: `miniprogram/utils/appearance.ts`
- Create: `tests/appearance.test.ts`
- Modify: `miniprogram/styles/tokens.wxss`
- Modify: `miniprogram/app.wxss`

- [ ] **Step 1: Write the failing appearance tests**

```ts
import {
  APPEARANCE_STORAGE_KEY,
  DEFAULT_APPEARANCE,
  buildAppearancePresentation,
  normalizeAppearance,
  readAppearance,
  writeAppearance
} from '../miniprogram/utils/appearance';

it('非法本地数据回退标准默认值', () => {
  expect(normalizeAppearance({ version: 1, brandColor: 'red', colorMode: 'x' })).toEqual(
    DEFAULT_APPEARANCE
  );
});

it('生成主题、密度和顶部安全区变量', () => {
  const value = buildAppearancePresentation(
    { version: 1, brandColor: '#7c3aed', colorMode: 'dark', density: 'compact' },
    { statusBarHeight: 47 },
    { top: 53, bottom: 85 }
  );
  expect(value.topInsetPx).toBe(93);
  expect(value.style).toContain('--qyt-brand:#7c3aed');
  expect(value.style).toContain('--qyt-page-padding:20rpx');
  expect(value.style).toContain('--qyt-bg:#101318');
});

it('通过固定版本键读写当前设备', () => {
  const values = new Map<string, unknown>();
  const storage = {
    getStorageSync: (key: string) => values.get(key),
    setStorageSync: (key: string, value: unknown) => values.set(key, value)
  };
  writeAppearance({ ...DEFAULT_APPEARANCE, density: 'large' }, storage);
  expect(values.has(APPEARANCE_STORAGE_KEY)).toBe(true);
  expect(readAppearance(storage).density).toBe('large');
});
```

- [ ] **Step 2: Run the focused test and verify RED**

Run: `npx vitest run tests/appearance.test.ts`

Expected: FAIL because `miniprogram/utils/appearance.ts` does not exist.

- [ ] **Step 3: Implement the appearance boundary**

`appearance.ts` must export these stable interfaces and functions:

```ts
export type ColorMode = 'light' | 'dark';
export type InterfaceDensity = 'compact' | 'standard' | 'large';
export interface AppearanceSettings {
  version: 1;
  brandColor: string;
  colorMode: ColorMode;
  density: InterfaceDensity;
}
export interface AppearancePresentation {
  settings: AppearanceSettings;
  style: string;
  topInsetPx: number;
  modeLabel: string;
  densityLabel: string;
}

export const APPEARANCE_STORAGE_KEY = 'qyt:appearance:v1';
export const DEFAULT_APPEARANCE: AppearanceSettings = {
  version: 1,
  brandColor: '#0756c7',
  colorMode: 'light',
  density: 'standard'
};
```

Implementation rules:

- Accept only `^#[0-9a-fA-F]{6}$`, `light|dark`, and `compact|standard|large`.
- `mixHex()` derives brand deep and soft colors without external packages.
- `calculateTopInset()` returns `menu.bottom + 8` when a valid menu rect exists, otherwise `statusBarHeight + 44`.
- Density maps to actual CSS variables: compact `20/20/16/30/28/24/20/72`, standard `28/28/24/36/30/26/22/80`, large `34/34/28/42/34/30/24/92` for page padding, card padding, radius, page title, section title, body, small text, and control height.
- `buildAppearancePresentation()` emits both `--qyt-*` and public `--td-*` variables.
- `readAppearance()` catches storage errors and returns a new default object.
- `writeAppearance()` normalizes before writing and returns the normalized value.

Add static fallback tokens to `tokens.wxss`, including `--qyt-surface`, `--qyt-surface-muted`, `--qyt-page-padding`, `--qyt-card-padding`, `--qyt-card-radius`, `--qyt-title-size`, `--qyt-section-size`, `--qyt-body-size`, `--qyt-small-size`, and `--qyt-control-height`. Update global `.page`, `.card`, `.section-title`, `.field-label`, `.actions`, `.stack` to consume them.

- [ ] **Step 4: Run the focused test and static checks**

Run: `npx vitest run tests/appearance.test.ts && npm run typecheck && npm run lint:style`

Expected: appearance tests pass and both checks exit 0.

- [ ] **Step 5: Commit the appearance foundation**

```bash
git add miniprogram/utils/appearance.ts miniprogram/styles/tokens.wxss miniprogram/app.wxss tests/appearance.test.ts
git commit -m "feat(theme): 添加本地外观与尺寸令牌"
```

### Task 2: 页面外观同步与主页面自定义导航

**Files:**

- Modify: `miniprogram/app.json`
- Modify: `miniprogram/pages/index/index.ts`
- Modify: `miniprogram/pages/index/index.json`
- Modify: `miniprogram/pages/index/index.wxml`
- Modify: `miniprogram/pages/categories/index.ts`
- Modify: `miniprogram/pages/categories/index.json`
- Modify: `miniprogram/pages/categories/index.wxml`
- Modify: `miniprogram/pages/profile/index.ts`
- Modify: `miniprogram/pages/profile/index.json`
- Modify: `miniprogram/pages/profile/index.wxml`
- Modify: all non-Tab page `index.ts` and `index.wxml`
- Modify: `miniprogram/custom-tab-bar/index.ts`
- Modify: `miniprogram/custom-tab-bar/index.wxml`
- Test: `tests/navigation.test.ts`
- Test: `tests/custom-tab-bar.test.ts`

- [ ] **Step 1: Extend navigation and appearance contract tests**

Add assertions that:

```ts
expect(homeConfig.navigationStyle).toBe('custom');
expect(categoryConfig.navigationStyle).toBe('custom');
expect(profileConfig.navigationStyle).toBe('custom');
expect(itemDetailConfig.navigationStyle).not.toBe('custom');
expect(homeTemplate).toContain('style="{{appearanceStyle}}"');
expect(homeTemplate).toContain('padding-top: {{topInsetPx}}px');
expect(categoryTemplate).not.toContain('class="workbench-header"');
expect(tabBarTemplate).toContain('style="{{appearanceStyle}}"');
```

- [ ] **Step 2: Run focused tests and verify RED**

Run: `npx vitest run tests/navigation.test.ts tests/custom-tab-bar.test.ts tests/category-template.test.ts`

Expected: FAIL on custom navigation and appearance bindings.

- [ ] **Step 3: Apply appearance data to all pages and custom tab bar**

Add reusable exports to `appearance.ts`:

```ts
export function currentAppearancePresentation(includeTopInset = false): AppearancePresentation;
export function syncAppearance(
  target: { setData(data: Record<string, unknown>): void },
  includeTopInset = false
): AppearancePresentation;
```

Each page initializes `appearanceStyle` from `currentAppearancePresentation()`, reapplies it in `onShow`, and binds it to the outermost `.page`. The three Tab roots call the helper with `true` and store `topInsetPx`; other pages call it without top inset. Remove runtime `wx.setNavigationBarTitle()` calls from the three Tab roots only.

Custom TabBar initializes and refreshes `appearanceStyle` in `lifetimes.attached` and every `syncCustomTabBar()` call. Extend `syncCustomTabBar()` to call an exposed `syncAppearance` component method when present.

- [ ] **Step 4: Configure custom navigation only for Tab roots**

Set `"navigationStyle": "custom"` in `pages/index/index.json`, `pages/categories/index.json`, and `pages/profile/index.json`. Do not set it in `app.window` or any detail/form/stock page.

- [ ] **Step 5: Run focused tests**

Run: `npx vitest run tests/navigation.test.ts tests/custom-tab-bar.test.ts tests/category-template.test.ts && npm run typecheck`

Expected: all focused tests pass and TypeScript exits 0.

- [ ] **Step 6: Commit shared appearance wiring**

```bash
git add miniprogram/app.json miniprogram/pages miniprogram/custom-tab-bar miniprogram/utils/appearance.ts miniprogram/utils/tab-bar.ts tests/navigation.test.ts tests/custom-tab-bar.test.ts tests/category-template.test.ts
git commit -m "feat(theme): 同步页面与悬浮导航外观"
```

### Task 3: 紧凑主页与分类单行工具栏

**Files:**

- Modify: `miniprogram/pages/index/index.wxml`
- Modify: `miniprogram/pages/index/index.wxss`
- Modify: `miniprogram/pages/categories/index.json`
- Modify: `miniprogram/pages/categories/index.ts`
- Modify: `miniprogram/pages/categories/index.wxml`
- Modify: `miniprogram/pages/categories/index.wxss`
- Test: `tests/category-template.test.ts`
- Create: `tests/home-template.test.ts`

- [ ] **Step 1: Write layout contract tests**

```ts
expect(homeTemplate).toContain('class="masthead compact-masthead"');
expect(homeStyle).toContain('min-height: 168rpx');
expect(homeStyle).toContain('width: 72rpx');
expect(categoryTemplate).not.toContain('class="workbench-header"');
expect(categoryTemplate).toContain('class="group-toolbar-main"');
expect(categoryTemplate).toContain('<t-segmented');
expect(categoryTemplate).toContain('<t-popover');
expect(categoryStyle).not.toContain('width: 100%;\n  align-items: center;');
expect(categoryTemplate).not.toContain('stockItem.internalCode');
expect(categoryTemplate).not.toContain('stockItem.barcode');
```

- [ ] **Step 2: Run layout tests and verify RED**

Run: `npx vitest run tests/home-template.test.ts tests/category-template.test.ts`

Expected: FAIL because the compact masthead and popover do not exist.

- [ ] **Step 3: Compress the homepage brand strip**

Keep the existing data and actions. Change the authorized masthead to `masthead compact-masthead`, remove oversized bottom alignment, use `min-height: 168rpx`, Logo `72rpx`, scan control `68rpx`, title `var(--qyt-title-size)`, and tokenized gaps. The root uses `padding-top: {{topInsetPx}}px` as part of the masthead, not as a separate blank title bar.

- [ ] **Step 4: Make the category toolbar one row**

Register `t-popover`. Replace `group-toolbar-copy` plus `group-toolbar-controls` with one `group-toolbar-main` row:

```xml
<view class="group-toolbar-main">
  <view class="group-toolbar-copy">
    <view class="selected-root-line">
      <view class="selected-root-name">{{selectedRootName}}</view>
      <t-popover visible="{{rootMenuVisible}}" placement="bottom-right" bind:visible-change="onRootMenuVisibleChange">
        <t-button slot="reference" size="small" shape="circle" variant="text" icon="more" aria-label="管理一级分类" />
        <view class="root-menu-actions">
          <t-button variant="text" icon="edit" data-id="{{selectedRootId}}" bind:tap="editCategory">编辑</t-button>
          <t-button variant="text" icon="poweroff" data-id="{{selectedRootId}}" bind:tap="disableCategory">停用</t-button>
          <t-button variant="text" icon="view-list" bind:tap="enterBatchMode">批量管理</t-button>
          <t-button theme="danger" variant="text" icon="delete" data-id="{{selectedRootId}}" bind:tap="openDeleteDialog">永久删除</t-button>
        </view>
      </t-popover>
    </view>
    <view class="selected-root-meta">{{visibleItemCount}} 件匹配物品</view>
  </view>
  <t-segmented class="item-view-switch" value="{{itemViewMode}}" options="{{itemViewOptions}}" bind:change="onItemViewChange" />
</view>
```

The popover content keeps the existing edit, stop, delete, and batch handlers using TDesign Buttons. Opening any action closes the menu. Remove the old four-button row and all wrap/100% rules that created a second line.

- [ ] **Step 5: Preserve concise list/grid contracts**

Verify both modes contain only `stockItem.imageFileIds[0]`, `stockItem.name`, `stockItem.quantity`, `stockItem.unit`, `stockItem.inStockCount`, and `stockItem.trackingMode`. Keep `bind:click="openItem"` twice and `catch:tap="changeQuantity"` four times.

- [ ] **Step 6: Run focused and full page tests**

Run: `npx vitest run tests/home-template.test.ts tests/category-template.test.ts tests/category-mutation-contract.test.ts && npm run lint:style`

Expected: all tests and Stylelint pass.

- [ ] **Step 7: Commit the main page layout**

```bash
git add miniprogram/pages/index miniprogram/pages/categories tests/home-template.test.ts tests/category-template.test.ts
git commit -m "refactor(ui): 压缩主页与分类工具栏"
```

### Task 4: 已停用物品级联永久删除云端能力

**Files:**

- Modify: `cloudfunctions/inventory-api/src/repositories/inventory-repository.ts`
- Modify: `cloudfunctions/inventory-api/src/repositories/cloudbase-inventory-repository.ts`
- Modify: `cloudfunctions/inventory-api/src/services/catalog-service.ts`
- Modify: `cloudfunctions/inventory-api/src/index.ts`
- Modify: `cloudfunctions/inventory-api/test/catalog-service.test.ts`
- Modify: `cloudfunctions/inventory-api/test/cloudbase-inventory-repository.test.ts`

- [ ] **Step 1: Write failing catalog deletion tests**

Add tests that create a disabled serialized item, two instances, two movements, and image file IDs, then assert:

```ts
const result = await service.deleteItem({ id: item.id, expectedVersion: item.version });
expect(repository.items.has(item.id)).toBe(false);
expect([...repository.instances.values()].filter((value) => value.itemId === item.id)).toEqual([]);
expect([...repository.movements.values()].filter((value) => value.itemId === item.id)).toEqual([]);
expect(result).toMatchObject({ id: item.id, deletedInstanceCount: 2, deletedMovementCount: 2 });
expect(result.fileIds).toEqual(expect.arrayContaining(['cloud://item.jpg', 'cloud://device.jpg']));
```

Also assert enabled items throw `STATE_CONFLICT` with “请先停用物品”, and stale versions throw the existing version conflict.

- [ ] **Step 2: Run catalog tests and verify RED**

Run: `npm --prefix cloudfunctions/inventory-api test -- catalog-service.test.ts`

Expected: FAIL because `deleteItem` and transaction delete methods do not exist.

- [ ] **Step 3: Extend transaction repository methods**

Add exact methods to `InventoryTransaction`:

```ts
deleteItem(id: string): Promise<void>;
listInstances(itemId: string): Promise<ItemInstance[]>;
deleteInstance(id: string): Promise<void>;
listMovements(itemId: string): Promise<StockMovement[]>;
deleteMovement(id: string): Promise<void>;
```

Implement them in CloudBase transactions using `queryDocuments(where({ itemId }))` and `deleteDocument()`. Update every in-memory transaction fixture with the same semantics.

- [ ] **Step 4: Implement `CatalogService.deleteItem`**

The method must:

1. validate `id` and `expectedVersion`;
2. fetch the item, its instances, and movements inside one transaction;
3. reject missing, stale, or enabled items;
4. collect unique non-empty item and instance `imageFileIds`;
5. delete movements, instances, then the item;
6. return `{ id, deletedInstanceCount, deletedMovementCount, fileIds }`.

- [ ] **Step 5: Register the action and storage cleanup**

Register `items.delete`. Wrap the catalog result in an async action, call `cloud.deleteFile({ fileList })` only after the transaction succeeds, log cleanup failures with the item ID, and return the result without `fileIds` to the client. A storage cleanup failure must not turn a successful database deletion into an API error.

- [ ] **Step 6: Run cloud verification**

Run: `npm --prefix cloudfunctions/inventory-api run verify`

Expected: all cloud tests, TypeScript, and build pass.

- [ ] **Step 7: Commit cloud deletion**

```bash
git add cloudfunctions/inventory-api/src cloudfunctions/inventory-api/test
git commit -m "feat(cloud): 添加停用物品级联删除"
```

### Task 5: 个人中心、停用内容页与外观设置页

**Files:**

- Modify: `miniprogram/app.json`
- Modify: `miniprogram/pages/profile/index.ts`
- Modify: `miniprogram/pages/profile/index.json`
- Modify: `miniprogram/pages/profile/index.wxml`
- Modify: `miniprogram/pages/profile/index.wxss`
- Create: `miniprogram/pages/disabled-content/index.ts`
- Create: `miniprogram/pages/disabled-content/index.json`
- Create: `miniprogram/pages/disabled-content/index.wxml`
- Create: `miniprogram/pages/disabled-content/index.wxss`
- Create: `miniprogram/pages/disabled-content/disabled-state.ts`
- Create: `miniprogram/pages/appearance/index.ts`
- Create: `miniprogram/pages/appearance/index.json`
- Create: `miniprogram/pages/appearance/index.wxml`
- Create: `miniprogram/pages/appearance/index.wxss`
- Modify: `tests/profile-state.test.ts`
- Create: `tests/profile-template.test.ts`
- Create: `tests/disabled-content.test.ts`
- Create: `tests/appearance-template.test.ts`

- [ ] **Step 1: Write failing page/state contract tests**

Tests must assert:

```ts
expect(profileTemplate).toContain('<t-avatar');
expect(profileTemplate).toContain('管理员');
expect(profileTemplate).toContain('bind:click="openDisabledContent"');
expect(profileTemplate).toContain('bind:click="openAppearance"');
expect(profileTemplate).not.toContain('wx:for="{{disabledRoots}}"');
expect(disabledTemplate).toContain('bind:tap="restoreCategory"');
expect(disabledTemplate).toContain('bind:tap="openDeleteCategory"');
expect(disabledTemplate).toContain('bind:tap="openDeleteItem"');
expect(disabledTemplate).toContain('<t-dialog');
expect(appearanceTemplate).toContain('<t-color-picker');
expect(appearanceTemplate).toContain('value="{{settings.density}}"');
expect(appearanceTemplate).toContain('bind:tap="resetAppearance"');
```

Controller tests mock `callApi` and prove category deletion calls `categories.delete`, item deletion calls `items.delete`, both carry `expectedVersion`, and successful responses reload the list.

- [ ] **Step 2: Run focused tests and verify RED**

Run: `npx vitest run tests/profile-template.test.ts tests/disabled-content.test.ts tests/appearance-template.test.ts`

Expected: FAIL because the new pages and profile entry structure do not exist.

- [ ] **Step 3: Refactor profile into an entry page**

Keep bootstrap/category/item loading so the profile can show authorization and disabled total. Replace inline restore lists with:

- TDesign Avatar using `/assets/QiyuantongCommunications.png`;
- `管理员` identity and TDesign Tag for authorization;
- TDesign CellGroups for disabled content, appearance, cloud status, and about;
- `openDisabledContent()` and `openAppearance()` using `wx.navigateTo`;
- appearance summary refreshed in `onShow`.

- [ ] **Step 4: Implement disabled content state and page**

Move restore operations into the new page. Add pending delete state with `{ kind: 'category' | 'item'; id; version; name }`, a danger TDesign Dialog, and separate open handlers. `confirmDelete()` dispatches `categories.delete` or `items.delete`, clears pending state, shows success toast, and reloads. The Dialog text for items explicitly says devices and stock history are deleted together.

- [ ] **Step 5: Implement appearance settings page**

Register TDesign ColorPicker, RadioGroup/Radio, CellGroup/Cell, Button, and Dialog. Load `readAppearance()` into `settings`; on each change call `writeAppearance()`, rebuild presentation, set root `appearanceStyle`, and call `wx.setNavigationBarColor()` for this non-Tab page. Provide swatches `['#0756c7', '#00897b', '#5b4bdb', '#d97706', '#c9353e']`. Reset uses a danger-neutral confirmation and writes `DEFAULT_APPEARANCE`.

- [ ] **Step 6: Register page routes and run focused tests**

Add `pages/disabled-content/index` and `pages/appearance/index` before detail/form routes in `app.json` while keeping the first page as home. Run:

`npx vitest run tests/profile-state.test.ts tests/profile-template.test.ts tests/disabled-content.test.ts tests/appearance-template.test.ts tests/navigation.test.ts && npm run typecheck`

Expected: all focused tests and TypeScript pass.

- [ ] **Step 7: Commit the personal center**

```bash
git add miniprogram/app.json miniprogram/pages/profile miniprogram/pages/disabled-content miniprogram/pages/appearance tests/profile-state.test.ts tests/profile-template.test.ts tests/disabled-content.test.ts tests/appearance-template.test.ts tests/navigation.test.ts
git commit -m "feat(profile): 添加个人中心与外观设置"
```

### Task 6: 全页面尺寸与颜色令牌收敛

**Files:**

- Modify: `miniprogram/pages/index/index.wxss`
- Modify: `miniprogram/pages/categories/index.wxss`
- Modify: `miniprogram/pages/profile/index.wxss`
- Modify: `miniprogram/pages/disabled-content/index.wxss`
- Modify: `miniprogram/pages/appearance/index.wxss`
- Modify: `miniprogram/pages/items/index.wxss`
- Modify: `miniprogram/pages/item-detail/index.wxss`
- Modify: `miniprogram/pages/item-form/index.wxss`
- Modify: `miniprogram/pages/stock/index.wxss`
- Modify: `miniprogram/custom-tab-bar/index.wxss`
- Modify: `docs/tdesign-component-constraints.md`
- Create: `tests/design-token-contract.test.ts`

- [ ] **Step 1: Write token contract tests**

Read every page WXSS and assert it uses `--qyt-body-size` / `--qyt-small-size` for ordinary text, `--qyt-card-radius` for cards, `--qyt-surface` instead of standalone `#fff` containers, and contains no duplicate local page-title sizes. Allow explicit numeric font sizes only for inventory emphasis numbers and intentionally tiny English kickers, documented in the test allowlist.

- [ ] **Step 2: Run token tests and verify RED**

Run: `npx vitest run tests/design-token-contract.test.ts`

Expected: FAIL and list current hardcoded container/title/body styles.

- [ ] **Step 3: Replace page-level magic sizes with semantic tokens**

For every listed WXSS file:

- cards use `var(--qyt-card-padding)`, `var(--qyt-card-radius)`, and `var(--qyt-surface)`;
- page/identity titles use `var(--qyt-title-size)`;
- section headings use `var(--qyt-section-size)`;
- ordinary labels use `var(--qyt-body-size)`;
- descriptions/meta use `var(--qyt-small-size)`;
- input and custom button heights use `var(--qyt-control-height)`;
- recurring gaps use `--qyt-space-sm/md/lg`;
- dark-compatible containers use `--qyt-surface` or `--qyt-surface-muted` instead of `#fff` / `#f9fbfd`.

Do not override TDesign internal classes. Keep specialized stock number sizes as `--qyt-number-lg` and `--qyt-number-xl` tokens.

- [ ] **Step 4: Update component constraints**

Document TDesign Popover for compact category management, Avatar/Tag/Cell for profile, ColorPicker/Radio for appearance, and the rule that new page CSS consumes semantic size/color tokens.

- [ ] **Step 5: Run style, token, and full tests**

Run: `npx vitest run tests/design-token-contract.test.ts && npm run lint:style && npm run verify`

Expected: token contract, Stylelint, all miniprogram tests, cloud tests, TypeScript, formatting, and cloud build pass.

- [ ] **Step 6: Commit UI consistency**

```bash
git add miniprogram/styles miniprogram/app.wxss miniprogram/pages miniprogram/custom-tab-bar docs/tdesign-component-constraints.md tests/design-token-contract.test.ts
git commit -m "refactor(ui): 统一页面尺寸与颜色令牌"
```

### Task 7: Runtime verification and completion audit

**Files:**

- Modify only if verification reveals a defect.

- [ ] **Step 1: Run fresh repository verification**

Run: `npm run verify && git diff --check && git status --short --branch`

Expected: all checks exit 0 and no unstaged/untracked implementation files remain after commits.

- [ ] **Step 2: Build npm and compile in WeChat DevTools**

In WeChat DevTools for `/Users/Apple/Projects/QiyuantongCommunications`, run “工具 → 构建 npm”, then “普通编译”. Expected: Problems panel has 0 errors and 0 warnings caused by this change.

- [ ] **Step 3: Inspect runtime screens**

Verify on the simulator:

1. Home has no native title, capsule is unobstructed, compact blue brand strip renders, and stock board appears higher.
2. Category has no duplicate title, search starts below the safe area, view Segmented is on the same row as the root name, and the management Popover opens.
3. List and grid show only image/name/stock controls; item tap opens details and quantity controls do not navigate.
4. Profile shows identity and Cell entries rather than inline disabled lists.
5. Appearance color, dark/light, and density changes immediately affect pages and floating TabBar; reopening the app retains them; reset restores defaults.
6. Disabled content can restore entries, category delete displays dependency errors, and item delete displays the cascade warning. Do not execute a permanent delete against non-test business data merely for visual verification.

- [ ] **Step 4: Audit every explicit requirement**

Compare the implementation against all bullets in `docs/superpowers/specs/2026-08-23-main-pages-appearance-and-disabled-content-design.md` plus the existing category anchor design. Record any missing requirement as incomplete and fix it before completion.

- [ ] **Step 5: Verify final Git state**

Run: `git log -8 --oneline --decorate && git status --short --branch`

Expected: `main` contains the design, appearance, page layout, cloud deletion, profile, and UI consistency commits; worktree is clean.

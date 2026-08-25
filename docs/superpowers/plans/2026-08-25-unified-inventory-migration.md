# Unified Inventory Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将所有历史“单件管理”和“数量管理”物品迁移为唯一的可增减整数库存模型。

**Architecture:** 新增管理员专用迁移服务，先预览再按物品事务迁移；旧单件物品以在库档案数写入 `item.quantity`，随后删除活动单件档案。迁移完成后领域模型、查询、扫码、库存操作和新版备份均只使用数量库存，旧备份在导入边界完成一次性规范化。

**Tech Stack:** TypeScript、Vitest、微信云开发 CloudBase、TDesign Miniprogram

---

### Task 1: 建立可重试的历史库存迁移服务

**Files:**
- Create: `cloudfunctions/inventory-api/src/services/inventory-migration-service.ts`
- Create: `cloudfunctions/inventory-api/test/inventory-migration-service.test.ts`
- Modify: `cloudfunctions/inventory-api/src/index.ts`

- [ ] **Step 1: 写迁移预览失败测试**

测试仓库包含一个 `trackingMode: 'serialized'` 物品、两个 `in_stock` 档案和一个 `out_of_stock` 档案，预览必须返回 `targetQuantity: 2`、`instanceCount: 3`，且仓库数据不变。

- [ ] **Step 2: 运行测试确认失败**

Run: `npm --prefix cloudfunctions/inventory-api test -- inventory-migration-service.test.ts`

Expected: FAIL，因为迁移服务尚不存在。

- [ ] **Step 3: 实现预览和事务迁移**

服务公开以下接口：

```ts
export interface InventoryMigrationPreview {
  legacyItemCount: number;
  instanceCount: number;
  items: Array<{
    itemId: string;
    name: string;
    currentQuantity: number;
    targetQuantity: number;
    instanceCount: number;
    promotedBarcode?: string;
  }>;
}

export class InventoryMigrationService {
  constructor(private readonly repository: InventoryRepository) {}
  preview(): Promise<InventoryMigrationPreview>;
  migrate(): Promise<{ migratedItemCount: number; deletedInstanceCount: number }>;
}
```

`migrate()` 对每个旧物品单独开启事务；事务内重新读取物品和档案，仅当仍为 `serialized` 时写回数量、提升唯一无冲突条码、递增版本并删除全部档案。同一事务写入文档数超过 90 时拒绝该物品，不执行部分修改。

- [ ] **Step 4: 覆盖 0、1、多个、重复执行和事务失败**

测试必须验证：0 个在库档案得到 0、1 个得到 1、多个得到对应数量；第二次执行迁移计数为 0；事务异常后物品和档案都保持原状；多个旧条码不会随意选取。

- [ ] **Step 5: 注册管理员动作**

在路由动作表加入：

```ts
'maintenance.inventoryMigrationPreview': () => migration.preview(),
'maintenance.inventoryMigrationRun': () => migration.migrate()
```

路由现有 `ADMIN_OPENID` 鉴权继续保护这两个动作。

### Task 2: 将运行时库存逻辑收敛到 quantity

**Files:**
- Modify: `cloudfunctions/inventory-api/src/domain/types.ts`
- Modify: `cloudfunctions/inventory-api/src/services/catalog-service.ts`
- Modify: `cloudfunctions/inventory-api/src/services/stock-service.ts`
- Modify: `cloudfunctions/inventory-api/src/services/query-service.ts`
- Modify: `cloudfunctions/inventory-api/src/services/serializers.ts`
- Modify: `cloudfunctions/inventory-api/src/index.ts`
- Delete: `cloudfunctions/inventory-api/src/services/unified-inventory.ts`
- Modify: `cloudfunctions/inventory-api/test/catalog-service.test.ts`
- Modify: `cloudfunctions/inventory-api/test/query-service.test.ts`
- Modify: `cloudfunctions/inventory-api/test/stock-service.test.ts`

- [ ] **Step 1: 添加唯一数量模型契约测试**

测试源码不得出现活动分支 `item.trackingMode === 'serialized'`，查询结果、详情和看板库存均直接使用 `item.quantity`，路由不得注册 `devices.add`、`devices.move`、`devices.update`。

- [ ] **Step 2: 运行后端测试确认旧逻辑触发失败**

Run: `npm --prefix cloudfunctions/inventory-api test`

Expected: FAIL，指向旧 `trackingMode`、单件查询或设备动作。

- [ ] **Step 3: 删除活动双模式字段和分支**

领域 `Item` 只保留：

```ts
export interface Item {
  id: string;
  name: string;
  iconName?: string;
  categoryId: string;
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
```

创建物品仍从 0 开始；修改物品保留现有数量。单项和批量库存操作仅以 `item.quantity` 计算前后库存，不读取单件档案。

- [ ] **Step 4: 删除设备运行时入口和单件查询依赖**

查询列表、详情和看板不再加载 `item_instances`；扫码只匹配物品编号或物品条码；详情响应不再返回活动单件档案；删除路由中的三个 `devices.*` 动作。

- [ ] **Step 5: 运行后端单元测试和类型检查**

Run: `npm --prefix cloudfunctions/inventory-api run typecheck && npm --prefix cloudfunctions/inventory-api test`

Expected: PASS。

### Task 3: 让备份导入兼容旧数据但只输出新模型

**Files:**
- Modify: `cloudfunctions/inventory-api/src/services/backup-service.ts`
- Modify: `cloudfunctions/inventory-api/test/backup-service.test.ts`
- Modify: `miniprogram/models/api.ts`
- Modify: `miniprogram/pages/data-backup/index.ts`
- Modify: `miniprogram/pages/data-backup/index.wxml`
- Modify: `tests/data-backup-behavior.test.ts`
- Modify: `tests/data-backup-page.test.ts`

- [ ] **Step 1: 写旧备份规范化测试**

旧备份中 `serialized` 物品和三个档案导入后，目标物品必须为数量 2，活动数据库不再保存这些档案；原数量物品保持原数量。

- [ ] **Step 2: 写新版导出测试**

新版导出中的物品不包含 `trackingMode`，活动 `instances` 数组为空；历史流水仍完整保留。

- [ ] **Step 3: 实现导入边界规范化**

解析旧备份时按 `in_stock` 档案数覆盖旧单件物品数量；解析新备份时直接使用 `quantity`。比较与恢复使用规范化后的新模型，不把旧档案写回活动集合。

- [ ] **Step 4: 更新前端备份类型和说明**

删除前端 `TrackingMode` 和活动 `ItemInstance` 依赖；备份页说明旧备份会自动转为统一数量库存。

- [ ] **Step 5: 运行备份相关测试**

Run: `npm test -- data-backup && npm --prefix cloudfunctions/inventory-api test -- backup-service.test.ts`

Expected: PASS。

### Task 4: 清理小程序中的单件概念

**Files:**
- Modify: `miniprogram/models/api.ts`
- Modify: `miniprogram/pages/item-detail/index.ts`
- Modify: `miniprogram/pages/item-detail/index.wxml`
- Modify: `miniprogram/pages/index/index.wxml`
- Modify: `miniprogram/utils/scan.ts`
- Modify: `tests/item-detail-layout.test.ts`
- Modify: `tests/unified-inventory-ui.test.ts`
- Modify: `tests/scan.test.ts`（若当前工作树中已删除，则由现有扫码契约测试承接）

- [ ] **Step 1: 写前端唯一数量语义测试**

详情页不得渲染单件档案；首页不得显示“已建单件”；扫码结果只接受 `kind: 'item'`；客户端 `Item` 不包含 `trackingMode`。

- [ ] **Step 2: 运行测试确认失败**

Run: `npm test -- item-detail unified-inventory scan`

Expected: FAIL，指向残留单件语义。

- [ ] **Step 3: 清理页面和类型**

详情页仅显示物品图片、名称、数量、入库/出库、简介和识别信息；首页统计使用库存总数与物品种类，不展示单件档案数量；扫码仅导航物品详情。

- [ ] **Step 4: 运行前端测试和类型检查**

Run: `npm run typecheck && npm test`

Expected: PASS。

### Task 5: 文档、构建与迁移验收

**Files:**
- Modify: `README.md`
- Modify: `docs/cloud-setup.md`
- Modify: `docs/superpowers/plans/2026-08-25-unified-inventory-migration.md`

- [ ] **Step 1: 记录安全迁移顺序**

文档明确：先在设置中导出 JSON 备份，再部署 `inventory-api`，调用预览动作核对数量，最后调用执行动作；未部署不能声称真实云数据已迁移。

- [ ] **Step 2: 构建并运行完整验证**

Run: `npm run verify && git diff --check`

Expected: 前后端测试、TypeScript、ESLint、Stylelint、Prettier 和云函数构建全部通过，且无空白错误。

- [ ] **Step 3: 核对残留双模式代码**

Run:

```bash
rg -n "TrackingMode|trackingMode|serialized|devices\.add|devices\.move|devices\.update" \
  miniprogram cloudfunctions/inventory-api/src tests cloudfunctions/inventory-api/test
```

Expected: 仅允许迁移器和旧备份解析边界出现 `serialized`；运行时领域、页面、查询和库存服务均无双模式分支。

- [ ] **Step 4: 报告部署边界**

只报告本地代码与测试状态；实际云数据只有在用户部署云函数并执行管理员迁移动作后才算迁移完成。未经用户明确要求不提交、不推送、不部署。

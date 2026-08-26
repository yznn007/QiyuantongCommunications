# InvenTree 小程序前端整体重构实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (- [ ]) syntax for tracking.

**Goal:** 以已确认的 InvenTree 风格设计整体替换小程序页面，并把 CloudBase 核心库存读模型补齐为可直接驱动移动端的前端契约。

**Architecture:** 先补齐后端读查询、允许动作和追溯分页，再建立类型化客户端、会话分流、路由和共享组件，最后按实体工作区逐页替换旧 UI。所有数量展示和编辑都使用服务端 QuantityDto.value 字符串；所有写入动作携带一次生成的 requestId 和 expectedVersion。新前端只调用核心 API，最终删除旧页面、旧 DTO、旧备份和对应测试。

**Tech Stack:** 原生微信小程序 + TypeScript、TDesign Miniprogram 1.16.0、CloudBase 云函数、Vitest、ESLint、Stylelint、Prettier。

---

## 执行边界

- 工作目录固定为 /Users/Apple/Projects/QiyuantongCommunications/.worktrees/codex/inventree-cloudbase-core。
- 用户未跟踪文件 docs/superpowers/plans/2026-08-25-inventree-cloudbase-core-backend.md 必须保留且不得提交。
- 页面信息架构、字段和交互以 docs/superpowers/specs/2026-08-26-inventree-miniprogram-frontend-rebuild-design.md 为准；本计划不引入采购、销售或 BOM 入口。
- 本地组件命名空间必须是 qyt-；TDesign 只能从 tdesign-miniprogram/... 注册。
- 每个任务先写失败测试，再实现，再运行该任务命令，最后路径级提交。

| 最终职责 | 路径 |
| --- | --- |
| 后端详情、追踪、仪表盘读模型 | cloudfunctions/inventory-api/src/services/core-query-service.ts、core-serializers.ts、src/index.ts |
| 核心客户端 DTO 与唯一 API 包装 | miniprogram/models/core-api.ts、miniprogram/services/core-inventory-api.ts |
| 会话与导航原语 | miniprogram/state/session.ts、utils/{quantity,routes,scan,tab-bar}.ts、custom-tab-bar/* |
| 共享展示组件 | miniprogram/components/{entity-card,quantity-field,permission-actions,tracking-timeline,hierarchy-path,empty-state}/* |
| 新页面树 | 设计文档 §3.2 列出的 17 个页面 |
| 最终切换 | miniprogram/app.json、app.ts、旧页面/DTO/测试删除 |

### Task 1: 补齐 StockTracking 读模型

**Files:**

- Modify: cloudfunctions/inventory-api/src/services/core-query-service.ts
- Modify: cloudfunctions/inventory-api/src/services/core-serializers.ts
- Modify: cloudfunctions/inventory-api/src/index.ts
- Test: cloudfunctions/inventory-api/test/core-query-service.test.ts

- [ ] **Step 1: 写失败测试**

在 CoreQueryService 测试中插入两条 stockTracking 记录：track-2 的 occurredAt 比 track-1 晚一秒。断言按库存实体查询时 id 顺序为 ["track-2", "track-1"]，每条日期都是 ISO 字符串，deltaAtomic/beforeAtomic/afterAtomic 保持精确整数。再断言同时传 stockItemId 与 partId 抛出 VALIDATION_FAILED，两个都不传也抛出 VALIDATION_FAILED。

    const query = new CoreQueryService(repository);
    const result = await query.listStockTracking(ownerActor, { stockItemId: 'stock-1' });
    expect(result.items.map((item) => item.id)).toEqual(['track-2', 'track-1']);

- [ ] **Step 2: 运行失败**

Run: npm --prefix cloudfunctions/inventory-api run test -- test/core-query-service.test.ts  
Expected: FAIL，提示 listStockTracking 不存在。

- [ ] **Step 3: 实现分页查询**

新增 ListStockTrackingInput：stockItemId?、partId?、limit?。范围必须互斥且必选其一；默认 limit 为 20，最小 1，最大 50。查询 where 只包含一个范围字段，orderBy 为 occurredAt desc 和 id desc。导出 serializeStockTracking，将 createdAt、updatedAt、occurredAt 统一 toISOString。在 src/index.ts 注册 stockTracking.list，权限为 stockItem.view。

- [ ] **Step 4: 运行通过**

Run: npm --prefix cloudfunctions/inventory-api run test -- test/core-query-service.test.ts && npm --prefix cloudfunctions/inventory-api run typecheck  
Expected: PASS。

- [ ] **Step 5: 提交**

    git add cloudfunctions/inventory-api/test/core-query-service.test.ts cloudfunctions/inventory-api/src/services/core-query-service.ts cloudfunctions/inventory-api/src/services/core-serializers.ts cloudfunctions/inventory-api/src/index.ts
    git commit -m "feat(stock): 添加库存追溯查询"

### Task 2: 库位详情、最近追溯与允许动作

**Files:**

- Modify: cloudfunctions/inventory-api/src/services/core-query-service.ts
- Modify: cloudfunctions/inventory-api/src/auth/core-authorization.ts（仅在需要公开只读判断时）
- Modify: cloudfunctions/inventory-api/src/index.ts
- Test: cloudfunctions/inventory-api/test/core-query-service.test.ts

- [ ] **Step 1: 写失败测试**

准备父库位、子库位、Part、StockStatus 和 StockItem。断言 getStockLocation 返回当前库位、祖先路径、直接子库位和直接 StockItem 摘要。断言 getDashboard 在现有字段外返回 topLocations 和 recentTracking。断言 owner 的 Part 详情 allowedActions 包含 add/change/delete；只读角色只包含 view。归档库位可读取但 allowedActions 不含写动作。

- [ ] **Step 2: 运行失败**

Run: npm --prefix cloudfunctions/inventory-api run test -- test/core-query-service.test.ts  
Expected: FAIL，提示 getStockLocation 不存在或缺少 topLocations/recentTracking/allowedActions。

- [ ] **Step 3: 实现读模型**

新增私有 allowedActionsFor(actor)，基于 CoreAuthorization 的既有权限合并逻辑返回 CrudPermission 数组；不得复制权限并集算法。getStockLocation 使用 repository.list 组装祖先链、直接子和直接库存项；发现 parentId 循环时抛 STATE_CONFLICT。getDashboard 增加 parentId 为空的最多 8 个活动顶级库位和最多 10 条最近追溯。注册 stockLocations.get，权限为 stockLocation.view。

- [ ] **Step 4: 运行通过**

Run: npm --prefix cloudfunctions/inventory-api run test -- test/core-query-service.test.ts && npm run verify:cloud  
Expected: PASS。

- [ ] **Step 5: 提交**

    git add cloudfunctions/inventory-api/src cloudfunctions/inventory-api/test/core-query-service.test.ts
    git commit -m "feat(stock): 添加库位详情与动作元数据"

### Task 3: 核心客户端 DTO 与 API 包装

**Files:**

- Create: miniprogram/models/core-api.ts
- Create: miniprogram/services/core-inventory-api.ts
- Modify: miniprogram/services/cloud-api.ts
- Test: tests/core-inventory-api.test.ts

- [ ] **Step 1: 写失败测试**

用 vi.stubGlobal 模拟 wx.cloud.callFunction。断言 bootstrap 发送 action:'bootstrap'；receive 自动生成 requestId；调用两次传入同一 requestId 时云函数收到相同值；网络异常映射 NETWORK_ERROR；后端错误码原样保留。

    await api.receive({ requestId, payload });
    await api.receive({ requestId, payload });
    expect(callFunction.mock.calls[0][0].data.requestId).toBe(requestId);
    expect(callFunction.mock.calls[1][0].data.requestId).toBe(requestId);

- [ ] **Step 2: 运行失败**

Run: npx vitest run tests/core-inventory-api.test.ts  
Expected: FAIL，模块不存在。

- [ ] **Step 3: 定义并实现契约**

models/core-api.ts 定义 ApiError、ApiResult、QuantityDto、TrackingMode、CrudPermission、PartSummaryDto、PartDetailDto、StockLocationDto、StockLocationDetailDto、StockItemDto、StockItemDetailDto、StockTrackingDto、DashboardDto、BootstrapResultDto、七种库存命令输入、盘点输入和管理输入。日期只用 ISO 字符串，数量编辑值只用字符串。

cloud-api.ts 改为核心错误联合：NETWORK_ERROR、AUTH_FORBIDDEN、AUTH_PENDING_INVITE、VALIDATION_FAILED、NOT_FOUND、IDENTITY_CONFLICT、STOCK_INSUFFICIENT、STATE_CONFLICT、TRACKING_RULE_VIOLATION、ARCHIVE_CONFLICT、INTERNAL_ERROR。core-inventory-api.ts 为每个后端动作提供显式方法；页面不得访问通用 call(action,payload)。写入方法签名统一为 method(input:{requestId?:string,payload:...})，缺省用 createRequestId()，成功返回 {requestId,data}。

- [ ] **Step 4: 运行通过**

Run: npm run typecheck && npx vitest run tests/core-inventory-api.test.ts  
Expected: PASS。

- [ ] **Step 5: 提交**

    git add miniprogram/models/core-api.ts miniprogram/services/cloud-api.ts miniprogram/services/core-inventory-api.ts tests/core-inventory-api.test.ts
    git commit -m "feat(miniprogram): 添加核心库存客户端"

### Task 4: 会话、路由、数量和三项 TabBar

**Files:**

- Create: miniprogram/state/session.ts
- Modify: miniprogram/utils/quantity.ts、routes.ts、scan.ts、tab-bar.ts
- Modify: miniprogram/app.json、miniprogram/custom-tab-bar/*
- Test: tests/session-state.test.ts、tests/navigation.test.ts

- [ ] **Step 1: 写失败状态测试**

覆盖三种 bootstrap 分流：ready 进入主界面；pendingInvite 进入访问页；error 保持可重试。覆盖 formatQuantityInput('1.00',2) 等于 '1.00'、超过精度拒绝、负数拒绝；routes.part('p1') 返回 '/pages/part/index?id=p1'；scan 结果分别生成 StockItem、Part、库位和物料分类路径。

- [ ] **Step 2: 运行失败**

Run: npx vitest run tests/session-state.test.ts tests/navigation.test.ts  
Expected: FAIL。

- [ ] **Step 3: 实现**

session.ts 只保存 status:'loading'|'ready'|'pendingInvite'|'error'、bootstrap 结果和刷新 Promise；不保存 OpenID。quantity.ts 只做字符串正则与精度校验，不做浮点运算。tab-bar.ts 导出 TabPath 和 TAB_ITEMS：

    export type TabPath =
      | '/pages/stock/index'
      | '/pages/parts/index'
      | '/pages/profile/index';
    export const TAB_ITEMS = [
      { value: '/pages/stock/index', label: '库存', icon: 'shop' },
      { value: '/pages/parts/index', label: '物料', icon: 'app' },
      { value: '/pages/profile/index', label: '我的', icon: 'user' }
    ] as const;

自定义 TabBar 渲染三个 TDesign 项和一个中央扫码按钮；扫码按钮执行 wx.navigateTo('/pages/scan/index')。app.json 先追加全部新页面，同时保留旧页面直到 Task 12 删除。

- [ ] **Step 4: 运行通过**

Run: npm run typecheck && npx vitest run tests/session-state.test.ts tests/navigation.test.ts tests/tdesign-registration.test.ts  
Expected: PASS。

- [ ] **Step 5: 提交**

    git add miniprogram/state miniprogram/utils miniprogram/app.json miniprogram/custom-tab-bar tests/session-state.test.ts tests/navigation.test.ts
    git commit -m "feat(app): 搭建核心会话与导航基座"

### Task 5: 共享组件

**Files:**

- Create: miniprogram/components/entity-card/*
- Create: miniprogram/components/quantity-field/*
- Create: miniprogram/components/permission-actions/*
- Create: miniprogram/components/tracking-timeline/*
- Create: miniprogram/components/hierarchy-path/*
- Create: miniprogram/components/empty-state/*
- Test: tests/shared-components.test.ts

- [ ] **Step 1: 写失败模板与属性测试**

每个组件必须存在 ts/json/wxml/wxss 四件套。断言 entity-card properties 有 title/subtitle/metadata/actions/archived；permission-actions 有 actions/disabled 并触发 action；hierarchy-path 有 path 并触发 select；empty-state 支持 empty、forbidden、archived、error 和 retry。

- [ ] **Step 2: 运行失败**

Run: npx vitest run tests/shared-components.test.ts tests/tdesign-registration.test.ts  
Expected: FAIL。

- [ ] **Step 3: 实现**

六个组件只做展示与事件，不导入服务层。quantity-field 的 value 是字符串，change 事件输出字符串；tracking-timeline 渲染后端 StockTrackingDto；hierarchy-path 支持祖先点击；样式使用 Material 3 token、白卡、16rpx 圆角和至少 88rpx 可触达高度。

- [ ] **Step 4: 运行通过**

Run: npm run typecheck && npx vitest run tests/shared-components.test.ts tests/tdesign-registration.test.ts  
Expected: PASS。

- [ ] **Step 5: 提交**

    git add miniprogram/components tests/shared-components.test.ts
    git commit -m "feat(ui): 添加库存共享组件"

### Task 6: 访问页与库存工作台

**Files:**

- Create: miniprogram/pages/access/*
- Create: miniprogram/pages/stock/stock-state.ts
- Modify: miniprogram/pages/stock/*
- Test: tests/stock-workspace-state.test.ts

- [ ] **Step 1: 写失败 view-model 测试**

覆盖 pendingInvite 文案与重试、dashboard 单位分组、顶级库位卡、最近追溯、无权限隐藏新建库位和发起盘点。

- [ ] **Step 2: 运行失败**

Run: npx vitest run tests/stock-workspace-state.test.ts  
Expected: FAIL。

- [ ] **Step 3: 实现**

access 只有等待邀请、重新检查和无原始 OpenID 提示。stock.onShow 先 syncCustomTabBar 再加载 dashboard；成功渲染单位组、实体计数、顶级库位和最近追溯；失败渲染 empty-state 并重试；快捷动作根据 allowedActions 跳转库位编辑器或盘点页。

- [ ] **Step 4: 运行通过**

Run: npm run typecheck && npx vitest run tests/stock-workspace-state.test.ts tests/navigation.test.ts tests/tdesign-registration.test.ts  
Expected: PASS。

- [ ] **Step 5: 提交**

    git add miniprogram/pages/access miniprogram/pages/stock tests/stock-workspace-state.test.ts
    git commit -m "feat(stock): 实现库存概览工作台"

### Task 7: 库位层级与详情

**Files:**

- Create: miniprogram/pages/stock-location/location-view-model.ts
- Modify: miniprogram/pages/stock-location/*
- Test: tests/stock-location-view-model.test.ts

- [ ] **Step 1: 写失败测试**

覆盖祖先路径点击、子库位排序、直接库存项格式化数量、结构库位没有收货按钮、外部库位标签、归档库位只读。

- [ ] **Step 2: 运行失败**

Run: npx vitest run tests/stock-location-view-model.test.ts  
Expected: FAIL。

- [ ] **Step 3: 实现**

页面读取 id，调用 stockLocations.get(id)；用 hierarchy-path 渲染祖先，用两个列表段渲染子库位和库存项。非结构库位且拥有 stockItem.add 时跳转 /pages/stock-command/index?kind=receive&locationId=<id>。

- [ ] **Step 4: 运行通过**

Run: npm run typecheck && npx vitest run tests/stock-location-view-model.test.ts tests/tdesign-registration.test.ts  
Expected: PASS。

- [ ] **Step 5: 提交**

    git add miniprogram/pages/stock-location tests/stock-location-view-model.test.ts
    git commit -m "feat(stock): 实现库位详情"

### Task 8: 物料工作区与分类/物料编辑

**Files:**

- Create: miniprogram/pages/parts/parts-view-model.ts
- Create: miniprogram/pages/part-editor/part-form-state.ts
- Create: miniprogram/pages/part-category-editor/category-form-state.ts
- Modify: 对应三组页面四件套
- Test: tests/parts-workspace-state.test.ts

- [ ] **Step 1: 写失败测试**

覆盖关键词过滤、分类路径选择、Part 卡片字段、none/batch/serial 表单差异、十进制精度校验、分类不能把自己设为父级、归档确认文案和原因必填。

- [ ] **Step 2: 运行失败**

Run: npx vitest run tests/parts-workspace-state.test.ts  
Expected: FAIL。

- [ ] **Step 3: 实现**

物料页组合 partCategories.list 和 parts.list；Part 编辑提交 parts.save，新建不传 expectedVersion，编辑必须传；分类编辑提交 partCategories.save/reparent/archive；所有归档先二次确认。

- [ ] **Step 4: 运行通过**

Run: npm run typecheck && npx vitest run tests/parts-workspace-state.test.ts tests/tdesign-registration.test.ts  
Expected: PASS。

- [ ] **Step 5: 提交**

    git add miniprogram/pages/parts miniprogram/pages/part-editor miniprogram/pages/part-category-editor tests/parts-workspace-state.test.ts
    git commit -m "feat(parts): 实现物料维护工作区"

### Task 9: 物料详情四视图

**Files:**

- Create: miniprogram/pages/part/part-view-model.ts
- Modify: miniprogram/pages/part/*
- Test: tests/part-detail-view-model.test.ts

- [ ] **Step 1: 写失败测试**

覆盖 overview/stockItems/history/parameters 四个 Tab、聚合库存只读、历史懒加载、参数布尔值展示、未来 BOM 无入口。

- [ ] **Step 2: 运行失败**

Run: npx vitest run tests/part-detail-view-model.test.ts  
Expected: FAIL。

- [ ] **Step 3: 实现**

首次加载 parts.get；切到 history 才调用 stockTracking.list({partId});库存项跳转 StockItem；有 stockItem.add 权限时显示收货入口。

- [ ] **Step 4: 运行通过**

Run: npm run typecheck && npx vitest run tests/part-detail-view-model.test.ts tests/tdesign-registration.test.ts  
Expected: PASS。

- [ ] **Step 5: 提交**

    git add miniprogram/pages/part tests/part-detail-view-model.test.ts
    git commit -m "feat(parts): 实现物料详情视图"

### Task 10: StockItem 详情与七种命令表单

**Files:**

- Create: miniprogram/pages/stock-item/item-view-model.ts
- Create: miniprogram/pages/stock-command/command-view-model.ts
- Modify: 两组页面四件套
- Test: tests/stock-item-view-model.test.ts、tests/stock-command-view-model.test.ts

- [ ] **Step 1: 写失败表单矩阵测试**

对每种 kind 断言字段、必填和请求体：

    fieldsFor('none','adjust') equals ['quantity','reason'];
    fieldsFor('batch','receive') equals ['locationId','statusCode','quantity','batchCode'];
    fieldsFor('serial','receive') equals ['locationId','statusCode','quantity','serialNumber'];
    serialQuantityLocked('serial') is true;

另测 remove/transfer 数量不足提示、adjust 空原因拒绝、merge 多来源版本、count 使用盘点行 expectedVersion、网络重试复用同一 requestId。

- [ ] **Step 2: 运行失败**

Run: npx vitest run tests/stock-command-view-model.test.ts tests/stock-item-view-model.test.ts  
Expected: FAIL。

- [ ] **Step 3: 实现**

StockItem 页调用 stockItems.get，history 视图按需调用 stockTracking.list({stockItemId})。操作栏由后端 allowedActions 加本地追踪规则共同控制。命令页由 URL kind 驱动 receive/add/remove/transfer/adjust/merge/count，成功后跳转返回的 StockItem 或盘点会话。

- [ ] **Step 4: 运行通过**

Run: npm run typecheck && npx vitest run tests/stock-command-view-model.test.ts tests/stock-item-view-model.test.ts tests/tdesign-registration.test.ts  
Expected: PASS。

- [ ] **Step 5: 提交**

    git add miniprogram/pages/stock-item miniprogram/pages/stock-command tests/stock-command-view-model.test.ts tests/stock-item-view-model.test.ts
    git commit -m "feat(stock): 实现库存命令中心"

### Task 11: 盘点、扫码、我的和管理

**Files:**

- Create: miniprogram/pages/stocktake/stocktake-view-model.ts
- Create: miniprogram/pages/scan/scan-view-model.ts
- Create: miniprogram/pages/profile/profile-view-model.ts
- Create: 各 admin 页面的 view-model
- Modify: stocktake、scan、profile、admin、admin-groups、admin-invites、admin-stock-statuses、admin-parameters 页面
- Test: tests/operations-pages-state.test.ts

- [ ] **Step 1: 写失败状态测试**

覆盖盘点 preparing/open/closed、逐行实盘、关闭前置条件；扫码返回 StockItem、Part、NOT_FOUND、AUTH_FORBIDDEN 四种结果；profile 权限入口；管理页的动作可见性和提交状态。

- [ ] **Step 2: 运行失败**

Run: npx vitest run tests/operations-pages-state.test.ts  
Expected: FAIL。

- [ ] **Step 3: 实现**

盘点页绑定 stocktakes.open/resumeOpen/get/createLine/count/close；扫码页优先 wx.scanCode，失败提供手工码输入，解析后只跳转实体详情；五个管理页分别绑定 groups、invites、users、stockStatuses、parameters API。前端可以隐藏无权限入口，但始终以服务端授权为准。

- [ ] **Step 4: 运行通过**

Run: npm run typecheck && npx vitest run tests/operations-pages-state.test.ts tests/tdesign-registration.test.ts  
Expected: PASS。

- [ ] **Step 5: 提交**

    git add miniprogram/pages/stocktake miniprogram/pages/scan miniprogram/pages/profile miniprogram/pages/admin miniprogram/pages/admin-groups miniprogram/pages/admin-invites miniprogram/pages/admin-stock-statuses miniprogram/pages/admin-parameters tests/operations-pages-state.test.ts
    git commit -m "feat(admin): 实现盘点扫码与管理"

### Task 12: 删除旧前端并完成切换

**Files:**

- Delete: miniprogram/pages/index/**、pages/categories/**、pages/items/**、pages/item-form/**、pages/item-detail/**、pages/data-backup/**、pages/appearance/**、pages/settings/**、pages/about/**、pages/disabled-content/**
- Delete: miniprogram/models/api.ts、miniprogram/utils/stock-csv.ts
- Delete: 只属于上述旧运行时的 tests 文件
- Modify: miniprogram/app.json、miniprogram/app.ts、仍引用旧符号的源码
- Test: tests/cutover.test.ts

- [ ] **Step 1: 写失败切换测试**

断言 app.json.pages 只包含设计文档 §3.2 的 17 个新页面；源代码不再引用 pages/categories、pages/items、models/api、stock-csv 或 backup 导入；TabBar 是三项加中央扫码按钮。

- [ ] **Step 2: 运行失败**

Run: npx vitest run tests/cutover.test.ts  
Expected: FAIL。

- [ ] **Step 3: 删除并修正引用**

只删除旧运行时文件与其专属测试；不改无关文档。更新所有 import 到 models/core-api.ts。旧资产仅在仍被新 UI 使用时保留，否则删除引用。

- [ ] **Step 4: 运行通过**

Run: npx vitest run tests/cutover.test.ts && npm run verify  
Expected: PASS。若 verify 失败，修复后必须重跑完整 verify。

- [ ] **Step 5: 提交**

    git add -A miniprogram tests docs/superpowers/plans/2026-08-26-inventree-miniprogram-frontend-rebuild.md
    git commit -m "refactor(miniprogram)!: 切换核心库存前端"

### Task 13: 发布前验收清单

**Files:**

- Modify: docs/cloud-setup.md

- [ ] **Step 1: 更新部署顺序**

写明：先部署 inventory-api，再在开发者工具执行构建 npm，再上传体验版；自动化验证不能替代真机验收。

- [ ] **Step 2: 运行格式化与全量校验**

Run: npm run format && npm run verify  
Expected: PASS。

- [ ] **Step 3: 记录未验证边界**

明确以下内容未经自动化验证：云环境部署、构建 npm、真机相机、弱网幂等、真实 CloudBase 事务冲突、微信授权行为。

- [ ] **Step 4: 提交**

    git add docs/cloud-setup.md
    git commit -m "docs(cloud): 说明小程序发布验收"

## Self-review

- 规格 §4–§7 已映射到 Tasks 1–12；Task 13 覆盖部署与未验证边界。
- 无 TBD、TODO 或“以后补充”；每个任务都有目标文件、关键行为、验证命令和提交命令。
- StockTrackingDto、listStockTracking、getStockLocation、allowedActions、QuantityDto.value 和 requestId 在前后端任务间保持同名。

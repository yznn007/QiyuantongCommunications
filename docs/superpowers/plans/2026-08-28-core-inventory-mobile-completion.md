# 核心库存移动端补全实施计划

> 日期：2026-08-28
> 分支：`codex/inventree-cloudbase-core`
> 设计基线：`docs/superpowers/specs/2026-08-26-inventree-miniprogram-frontend-rebuild-design.md`

## 目标

在不照搬 InvenTree 全部业务模块的前提下，完成本小程序设计规范内的核心库存闭环，并让分类、零件、库存位置、库存项等页面采用参考移动端的页面结构：顶部标题/标签页、单一摘要卡、扁平信息行、底部主操作和动作面板。

明确不新增采购、销售、供应商、BOM、生产、订阅零件、价格货币、独立附件系统和硬删除能力。

## 实施原则

- 业务范围以本项目设计规范为准；参考项目只提供移动端信息架构与交互样式。
- 继续使用 TDesign 小程序组件，不引入另一套组件库。
- 保留当前 17 页路由结构；位置新建/编辑复用库存位置页。
- 每个功能先补失败测试，再实现，再运行针对性测试。
- 不提交、不推送、不部署；本轮只修改当前工作树并完成静态验证。

## 任务 1：修复路由与动作上下文

**涉及文件**

- 修改：`miniprogram/utils/routes.ts`
- 修改：`miniprogram/pages/stock/index.ts`
- 修改：`miniprogram/pages/stock-item/item-view-model.ts`
- 修改：`miniprogram/pages/stock-item/index.ts`
- 新增或修改：`tests/stock-workspace-state.test.ts`
- 新增或修改：`tests/stock-item-view-model.test.ts`

**步骤**

1. 为位置新建/编辑、零件新建/编辑、盘点预选库存项建立统一路由函数。
2. 将“新建位置”从伪造 `id=new` 改为明确 `mode=new`。
3. 将库存项详情的“盘点”动作改为进入盘点工作区并携带 `stockItemId`，不再直接打开缺少盘点行上下文的命令页。
4. 用测试锁定生成的 URL 和允许出现的动作。

## 任务 2：补全库存位置新建、编辑和归档

**涉及文件**

- 新增：`miniprogram/pages/stock-location/location-form-state.ts`
- 修改：`miniprogram/pages/stock-location/index.ts`
- 修改：`miniprogram/pages/stock-location/index.wxml`
- 修改：`miniprogram/pages/stock-location/index.wxss`
- 修改：`miniprogram/pages/stock-location/index.json`
- 新增：`tests/stock-location-form-state.test.ts`

**步骤**

1. 增加 `new / view / edit` 三种页面模式，避免把新建状态当作真实位置 ID 查询。
2. 表单只包含规范内字段：名称、描述、父位置；编辑时支持移动父位置。
3. 接入 `saveLocation`、`reparentLocation`、`archiveLocation`，归档必须填写原因并二次确认。
4. 详情态保留“详情 / 库存项”标签页、摘要卡与扁平库存项列表；有权限时显示编辑入口。
5. 增加名称校验、父位置循环保护和请求载荷测试。

## 任务 3：补全分类与零件的创建/编辑入口

**涉及文件**

- 修改：`miniprogram/pages/parts/index.ts`
- 修改：`miniprogram/pages/parts/index.wxml`
- 修改：`miniprogram/pages/part/index.ts`
- 修改：`miniprogram/pages/part/index.wxml`
- 修改：`miniprogram/pages/part-category/index.ts`
- 修改：`miniprogram/pages/part-category/index.wxml`
- 修改：相关页面状态测试

**步骤**

1. 零件工作区提供“新建零件”和“新建分类”，并按写权限显示。
2. 零件详情顶部增加编辑入口，传递真实零件 ID 到现有编辑器。
3. 分类列表行提供编辑入口；当前分类筛选下提供新建子分类入口并预填父分类，不新增设计规范之外的分类详情页。
4. 未授权用户仍可查看，但看不到写操作。

## 任务 4：闭合库存项盘点流程

**涉及文件**

- 修改：`miniprogram/pages/stocktake/index.ts`
- 修改：`miniprogram/pages/stocktake/index.wxml`
- 新增或修改：`miniprogram/pages/stocktake/stocktake-state.ts`
- 新增或修改：`tests/stocktake-state.test.ts`

**步骤**

1. 盘点页接收可选 `stockItemId`。
2. 页面恢复或创建盘点会话后，自动定位已有盘点行；不存在时将该库存项加入本次盘点。
3. 计数仍通过盘点行进入库存命令页，并始终携带 `stocktakeId` 与 `stocktakeLineId`。
4. 覆盖重复加入、无权限、会话未就绪和正常计数路径。

## 任务 5：增加确定性分页与“加载更多”

**涉及文件**

- 修改：`cloudfunctions/inventory-api/src/services/core-query-service.ts`
- 修改：`cloudfunctions/inventory-api/src/actions/core-query-actions.ts`
- 修改：`miniprogram/services/core-inventory-api.ts`
- 修改：`miniprogram/pages/parts/index.ts`
- 修改：`miniprogram/pages/parts/index.wxml`
- 修改：`miniprogram/pages/stock/index.ts`
- 修改：`miniprogram/pages/stock/index.wxml`
- 修改：`miniprogram/pages/part/index.ts`
- 修改：`miniprogram/pages/stock-item/index.ts`
- 修改：查询服务与页面状态测试

**步骤**

1. 为零件、库存项和库存流水统一返回 `{ items, nextCursor }`，游标包含稳定排序键。
2. 服务端限制单页数量并拒绝无效游标，避免前端一次拉取全量数据。
3. 工作区和详情页维护 `loadingMore / nextCursor`，使用 TDesign 按钮或加载状态明确呈现“加载更多”。
4. 搜索、筛选或切换分类/位置时重置游标，避免结果串页。
5. 测试第一页、末页、游标续页和筛选重置。

## 任务 6：按参考移动端整理规范内页面

**涉及文件**

- 修改：`miniprogram/pages/parts/index.wxml`
- 修改：`miniprogram/pages/parts/index.wxss`
- 修改：`miniprogram/pages/part/index.wxml`
- 修改：`miniprogram/pages/part/index.wxss`
- 修改：`miniprogram/pages/stock-location/index.wxml`
- 修改：`miniprogram/pages/stock-location/index.wxss`
- 修改：`miniprogram/pages/stock-item/index.wxml`
- 修改：`miniprogram/pages/stock-item/index.wxss`
- 修改：相关结构契约测试

**步骤**

1. 每个详情页只保留一个摘要卡，下面使用紧凑的 `t-cell` 信息行。
2. 分类仍按设计规范在“分类 / 物料”工作区逐级筛选；零件采用“详情 / 库存 / 参数 / 历史”，位置采用“详情 / 库存项”。
3. 库存项使用顶部编辑入口、底部主动作和 TDesign 动作面板；只展示规范允许的动作。
4. 统一手机窄屏留白、行高、图标、数量右对齐和安全区，不复制参考项目的旧配色或无关字段。

## 任务 7：验证与交付说明

**命令**

```bash
npm test -- --runInBand
npm run verify
git diff --check
```

**验收**

1. 核心页面结构测试、查询服务测试、类型检查和格式检查全部通过。
2. 静态验证结果与微信开发者工具/真机/云环境验证分开陈述。
3. 如果本机无法完成开发者工具或云端验证，明确列出未验证项，不将静态通过表述为整体完成。

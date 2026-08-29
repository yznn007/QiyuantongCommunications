import { describe, expect, it } from 'vitest';
import { routes } from '../miniprogram/utils/routes';

describe('核心库存页面路由', () => {
  it('使用明确模式打开库位新建与编辑，不伪造实体 ID', () => {
    expect(routes.stockLocationEditor()).toBe('/pages/stock-location/index?mode=new');
    expect(routes.stockLocationEditor('location/a')).toBe(
      '/pages/stock-location/index?id=location%2Fa&mode=edit'
    );
  });

  it('物料编辑和库存项盘点均携带真实业务上下文', () => {
    expect(routes.partEditor('part/1')).toBe('/pages/part-editor/index?id=part%2F1');
    expect(routes.stocktake({ stockItemId: 'stock/1' })).toBe(
      '/pages/stocktake/index?stockItemId=stock%2F1'
    );
  });
});

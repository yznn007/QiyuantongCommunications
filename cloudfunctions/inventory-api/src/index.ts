import cloud from 'wx-server-sdk';
import { createRouter } from './api/router';
import type { ApiEvent } from './api/contracts';
import { CloudbaseInventoryRepository } from './repositories/cloudbase-inventory-repository';
import { CatalogService } from './services/catalog-service';
import { QueryService } from './services/query-service';
import { StockService } from './services/stock-service';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });

const repository = new CloudbaseInventoryRepository(cloud.database() as never);
const catalog = new CatalogService(repository);
const query = new QueryService(repository);
const stock = new StockService(repository);

const router = createRouter(
  () => cloud.getWXContext().OPENID ?? '',
  () => process.env.ADMIN_OPENID,
  {
    'categories.list': (payload) => catalog.listCategories(payload),
    'categories.save': (payload) => catalog.saveCategory(payload),
    'categories.toggle': (payload) => catalog.toggleCategory(payload),
    'categories.delete': (payload) => catalog.deleteCategory(payload),
    'categories.reparentMany': (payload) => catalog.reparentCategories(payload),
    'items.list': (payload) => query.listItems(payload),
    'items.get': (payload) => query.getItemDetail(payload),
    'items.save': (payload) => catalog.saveItem(payload),
    'items.toggle': (payload) => catalog.toggleItem(payload),
    'items.delete': async (payload) => {
      const { fileIds, ...result } = await catalog.deleteItem(payload);
      if (fileIds.length > 0) {
        try {
          await cloud.deleteFile({ fileList: fileIds });
        } catch (error) {
          console.error('物品已删除，但云存储图片清理失败', { itemId: result.id, error });
        }
      }
      return result;
    },
    'stock.quantity': (payload, requestId) => stock.changeQuantity(payload, requestId),
    'devices.add': (payload, requestId) => stock.addDevice(payload, requestId),
    'devices.move': (payload, requestId) => stock.moveDevice(payload, requestId),
    'devices.update': (payload) => stock.updateDevice(payload),
    'scan.resolve': (payload) => query.resolveScan(payload),
    'dashboard.summary': () => query.getDashboard()
  }
);

export async function main(event: ApiEvent) {
  return router(event);
}

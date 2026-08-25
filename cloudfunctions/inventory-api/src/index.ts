import cloud from 'wx-server-sdk';
import { createRouter } from './api/router';
import type { ApiEvent } from './api/contracts';
import { CloudbaseInventoryRepository } from './repositories/cloudbase-inventory-repository';
import { CatalogService } from './services/catalog-service';
import { QueryService } from './services/query-service';
import { StockService } from './services/stock-service';
import { cleanupCloudFiles } from './services/cloud-file-cleanup';
import { BackupService } from './services/backup-service';
import { InventoryMigrationService } from './services/inventory-migration-service';

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV as unknown as string });

const repository = new CloudbaseInventoryRepository(cloud.database() as never);
const catalog = new CatalogService(repository);
const query = new QueryService(repository);
const stock = new StockService(repository);
const backup = new BackupService(repository);
const migration = new InventoryMigrationService(repository);

const router = createRouter(
  () => cloud.getWXContext().OPENID ?? '',
  () => process.env.ADMIN_OPENID,
  {
    'categories.list': (payload) => catalog.listCategories(payload),
    'categories.save': (payload) => catalog.saveCategory(payload),
    'categories.toggle': (payload) => catalog.toggleCategory(payload),
    'categories.delete': (payload) => catalog.deleteCategory(payload),
    'categories.deleteMany': (payload) => catalog.deleteCategories(payload),
    'categories.reparentMany': (payload) => catalog.reparentCategories(payload),
    'items.list': (payload) => query.listItems(payload),
    'items.get': (payload) => query.getItemDetail(payload),
    'items.save': (payload) => catalog.saveItem(payload),
    'items.toggle': (payload) => catalog.toggleItem(payload),
    'items.delete': async (payload) => {
      const { fileIds, ...result } = await catalog.deleteItem(payload);
      if (fileIds.length > 0) {
        await cleanupCloudFiles(fileIds, async (fileList) => {
          const request = cloud.deleteFile({ fileList });
          if (!request) throw new Error('云存储删除接口未返回 Promise');
          return request;
        });
      }
      return result;
    },
    'stock.quantity': (payload, requestId) => stock.changeQuantity(payload, requestId),
    'stock.batchQuantity': (payload, requestId) => stock.changeBatchQuantity(payload, requestId),
    'scan.resolve': (payload) => query.resolveScan(payload),
    'dashboard.summary': () => query.getDashboard(),
    'backup.export': () => backup.exportBackup(),
    'backup.compare': (payload) => backup.compareBackup(payload),
    'backup.import': (payload) => backup.importBackup(payload),
    'maintenance.inventoryMigrationPreview': () => migration.preview(),
    'maintenance.inventoryMigrationRun': () => migration.migrate()
  }
);

export async function main(event: ApiEvent) {
  return router(event);
}

import type { Part, StockItem, StockLocation, StockStatus } from '../../src/domain/core-types';
import { CoreAuthorization } from '../../src/auth/core-authorization';
import { BootstrapService } from '../../src/services/bootstrap-service';
import { InMemoryCoreRepository } from './in-memory-core-repository';

export const NOW = new Date('2026-08-25T00:00:00.000Z');

const AUDIT_DEFAULTS = {
  version: 1,
  createdAt: NOW,
  createdByUserId: 'user-owner',
  updatedAt: NOW,
  updatedByUserId: 'user-owner'
} as const;

export function partFixture(id: string, patch: Partial<Part> = {}): Part {
  return {
    id,
    ipn: `PART-${id.toUpperCase()}`,
    name: '测试物料',
    description: '',
    revision: '',
    unit: '个',
    quantityPrecision: 2,
    trackingMode: 'none',
    activeStockItemCount: 0,
    activeVariantCount: 0,
    flags: {
      active: true,
      locked: false,
      virtual: false,
      template: false,
      assembly: false,
      component: false,
      testable: false,
      purchaseable: true,
      salable: true,
      consumable: false
    },
    ...AUDIT_DEFAULTS,
    ...patch
  };
}

export function stockItemFixture(id: string, patch: Partial<StockItem> = {}): StockItem {
  return {
    id,
    partId: 'part-1',
    locationId: 'location-1',
    statusCode: 'available',
    quantityAtomic: 200,
    note: '',
    ...AUDIT_DEFAULTS,
    ...patch
  };
}

export function stockStatusFixture(code: string, patch: Partial<StockStatus> = {}): StockStatus {
  return {
    id: code,
    code,
    name: code,
    color: '#2E7D32',
    isAvailable: true,
    isDefault: code === 'available',
    activeStockItemCount: 0,
    ...AUDIT_DEFAULTS,
    ...patch
  };
}

export function locationFixture(id: string, patch: Partial<StockLocation> = {}): StockLocation {
  return {
    id,
    name: '测试库位',
    description: '',
    isExternal: false,
    isStructural: false,
    activeChildCount: 0,
    activeStockItemCount: 0,
    ...AUDIT_DEFAULTS,
    ...patch
  };
}

export async function createOwnerFixture() {
  const repository = new InMemoryCoreRepository();
  const bootstrap = new BootstrapService(repository, 'owner-openid');
  await bootstrap.bootstrap('owner-openid');
  const authorization = new CoreAuthorization(repository);
  const ownerActor = await authorization.require('owner-openid', 'admin', 'add');
  return { repository, authorization, ownerActor };
}

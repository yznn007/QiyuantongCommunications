import { describe, expect, it } from 'vitest';
import { PartCatalogService, type SavePartInput } from '../src/services/part-catalog-service';
import { createIdentityClaimId } from '../src/domain/identity';
import { createOwnerFixture, partFixture } from './support/core-fixtures';

function partInput(id: string | undefined, patch: Partial<SavePartInput> = {}): SavePartInput {
  return {
    ...(id === undefined ? {} : { id }),
    ipn: `PART-${(id ?? 'NEW').toUpperCase()}`,
    name: '测试物料',
    description: '',
    revision: '',
    unit: '个',
    quantityPrecision: 2,
    trackingMode: 'none',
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
    ...patch
  };
}

describe('PartCatalogService 分类层级', () => {
  it('用同一请求 ID 重放分类和物料创建且拒绝不同载荷复用', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const catalog = new PartCatalogService(repository);

    const categoryInput = { requestId: 'create-category-1', name: '连接器' };
    const category = await catalog.saveCategory(ownerActor, categoryInput);
    const replayedCategory = await catalog.saveCategory(ownerActor, categoryInput);
    expect(replayedCategory.id).toBe(category.id);
    await expect(
      catalog.saveCategory(ownerActor, { ...categoryInput, name: '不同分类' })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });

    const createPartInput = partInput(undefined, {
      requestId: 'create-part-1',
      categoryId: category.id
    });
    const part = await catalog.savePart(ownerActor, createPartInput);
    const replayedPart = await catalog.savePart(ownerActor, createPartInput);
    expect(replayedPart.id).toBe(part.id);
    await expect(repository.list('parts', {})).resolves.toHaveLength(1);
    await expect(
      catalog.savePart(ownerActor, { ...createPartInput, name: '不同物料' })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
  });

  it('支持任意深度分类树，并拒绝重挂到自身后代', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const catalog = new PartCatalogService(repository);

    const root = await catalog.saveCategory(ownerActor, { id: 'hardware', name: '器材' });
    const child = await catalog.saveCategory(ownerActor, {
      id: 'network',
      name: '网线',
      parentId: root.id
    });
    const grandchild = await catalog.saveCategory(ownerActor, {
      id: 'cat6',
      name: '超六类',
      parentId: child.id
    });

    const currentRoot = await repository.get('partCategories', root.id);
    if (!currentRoot) throw new Error('根分类缺失');
    await expect(
      catalog.reparentCategory(ownerActor, root.id, grandchild.id, currentRoot.version)
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    await expect(repository.get('partCategories', root.id)).resolves.toMatchObject({
      activeChildCount: 1
    });
    await expect(repository.get('partCategories', child.id)).resolves.toMatchObject({
      activeChildCount: 1
    });
  });

  it('有活动库存时拒绝变更追踪模式或归档物料', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const catalog = new PartCatalogService(repository);
    const part = partFixture('part-1', { trackingMode: 'batch', activeStockItemCount: 1 });
    await repository.runTransaction(async (transaction) => {
      await transaction.set('parts', part.id, part);
    });

    await expect(
      catalog.savePart(ownerActor, {
        id: part.id,
        ipn: part.ipn,
        name: part.name,
        description: part.description,
        revision: part.revision,
        unit: part.unit,
        quantityPrecision: part.quantityPrecision,
        trackingMode: 'serial',
        flags: part.flags,
        expectedVersion: part.version
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    await expect(
      catalog.archivePart(ownerActor, part.id, part.version, '停用')
    ).rejects.toMatchObject({ code: 'ARCHIVE_CONFLICT' });
  });

  it('创建物料时规范化并声明 IPN，同时维护直接分类计数', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const catalog = new PartCatalogService(repository);
    const category = await catalog.saveCategory(ownerActor, { id: 'cables', name: '线材' });
    const part = await catalog.savePart(
      ownerActor,
      partInput('cable-001', { ipn: ' cable-001 ', categoryId: category.id })
    );

    expect(part.ipn).toBe('CABLE-001');
    await expect(repository.get('partCategories', category.id)).resolves.toMatchObject({
      activePartCount: 1
    });
    await expect(
      repository.get('identityClaims', createIdentityClaimId('part-ipn', 'global', 'CABLE-001'))
    ).resolves.toMatchObject({ ownerId: part.id, normalizedValue: 'CABLE-001' });
    await expect(
      catalog.savePart(ownerActor, partInput('cable-002', { ipn: 'CABLE-001' }))
    ).rejects.toMatchObject({ code: 'IDENTITY_CONFLICT' });
  });

  it('变体只能指向活动模板物料', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const catalog = new PartCatalogService(repository);
    const ordinary = await catalog.savePart(ownerActor, partInput('ordinary'));

    await expect(
      catalog.savePart(ownerActor, partInput('invalid-variant', { variantOfPartId: ordinary.id }))
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });

    const template = await catalog.savePart(
      ownerActor,
      partInput('template', {
        flags: { ...ordinary.flags, template: true }
      })
    );
    await expect(
      catalog.savePart(ownerActor, partInput('valid-variant', { variantOfPartId: template.id }))
    ).resolves.toMatchObject({ variantOfPartId: template.id });
  });

  it('活动变体存在时，模板不能降级或归档', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const catalog = new PartCatalogService(repository);
    const template = await catalog.savePart(
      ownerActor,
      partInput('locked-template', {
        flags: {
          ...partInput('flags-only').flags,
          template: true
        }
      })
    );
    await catalog.savePart(
      ownerActor,
      partInput('locked-template-variant', { variantOfPartId: template.id })
    );
    const currentTemplate = await repository.get('parts', template.id);
    if (!currentTemplate) throw new Error('模板物料缺失');

    await expect(
      catalog.savePart(
        ownerActor,
        partInput(currentTemplate.id, {
          ipn: currentTemplate.ipn,
          flags: { ...currentTemplate.flags, template: false },
          expectedVersion: currentTemplate.version
        })
      )
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    await expect(
      catalog.archivePart(ownerActor, currentTemplate.id, currentTemplate.version, '停用模板')
    ).rejects.toMatchObject({ code: 'ARCHIVE_CONFLICT' });
  });

  it('IPN 和条码声明后不可改写，条码在全局唯一', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const catalog = new PartCatalogService(repository);
    const part = await catalog.savePart(
      ownerActor,
      partInput('barcode-part', { barcode: ' barcode-001 ' })
    );

    expect(part.barcode).toBe('BARCODE-001');
    if (!part.barcode) throw new Error('物料条码缺失');
    await expect(
      catalog.savePart(ownerActor, partInput('other-barcode-part', { barcode: 'BARCODE-001' }))
    ).rejects.toMatchObject({ code: 'IDENTITY_CONFLICT' });

    await expect(
      catalog.savePart(
        ownerActor,
        partInput(part.id, {
          ipn: 'CHANGED-IPN',
          barcode: part.barcode,
          expectedVersion: part.version
        })
      )
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    await expect(
      catalog.savePart(
        ownerActor,
        partInput(part.id, {
          ipn: part.ipn,
          barcode: 'CHANGED-BARCODE',
          expectedVersion: part.version
        })
      )
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });

    await expect(
      repository.get(
        'identityClaims',
        createIdentityClaimId('part-barcode', 'global', 'BARCODE-001')
      )
    ).resolves.toMatchObject({ ownerId: part.id, kind: 'part-barcode' });

    const noBarcodePart = await catalog.savePart(ownerActor, partInput('later-barcode-part'));
    await expect(
      catalog.savePart(
        ownerActor,
        partInput(noBarcodePart.id, {
          ipn: noBarcodePart.ipn,
          barcode: 'LATER-BARCODE',
          expectedVersion: noBarcodePart.version
        })
      )
    ).resolves.toMatchObject({ barcode: 'LATER-BARCODE' });
  });
});

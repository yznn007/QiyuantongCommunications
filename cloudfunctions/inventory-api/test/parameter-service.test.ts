import { describe, expect, it } from 'vitest';
import { ParameterService, partParameterId } from '../src/services/parameter-service';
import { PartCatalogService } from '../src/services/part-catalog-service';
import { createOwnerFixture } from './support/core-fixtures';

describe('ParameterService 模板', () => {
  it('创建选择值模板，并拒绝复选框同时定义选择值', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const parameters = new ParameterService(repository);

    await expect(
      parameters.saveTemplate(ownerActor, {
        id: 'color',
        name: '颜色',
        choices: ['黑', '白'],
        uniqueScope: 'none'
      })
    ).resolves.toMatchObject({ id: 'color', choices: ['黑', '白'], isCheckbox: false });
    await expect(
      parameters.saveTemplate(ownerActor, {
        id: 'is-calibrated',
        name: '已校准',
        isCheckbox: true,
        choices: ['是'],
        uniqueScope: 'none'
      })
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('保存分类默认值时按模板 choices 校验取值', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const parameters = new ParameterService(repository);
    const catalog = new PartCatalogService(repository);
    const category = await catalog.saveCategory(ownerActor, { id: 'cables', name: '线材' });
    const template = await parameters.saveTemplate(ownerActor, {
      id: 'color',
      name: '颜色',
      choices: ['黑', '白'],
      uniqueScope: 'none'
    });

    await expect(
      parameters.saveCategoryDefault(ownerActor, {
        categoryId: category.id,
        templateId: template.id,
        defaultValue: '红'
      })
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(
      parameters.saveCategoryDefault(ownerActor, {
        categoryId: category.id,
        templateId: template.id,
        defaultValue: '黑'
      })
    ).resolves.toMatchObject({
      categoryId: category.id,
      templateId: template.id,
      defaultValue: '黑'
    });
  });

  it('按模板校验并保存 Part 参数，然后只列出活动参数', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const parameters = new ParameterService(repository);
    const catalog = new PartCatalogService(repository);
    const part = await catalog.savePart(ownerActor, {
      id: 'cable-001',
      ipn: 'CABLE-001',
      name: '网线',
      description: '',
      revision: '',
      unit: '根',
      quantityPrecision: 0,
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
      }
    });
    const template = await parameters.saveTemplate(ownerActor, {
      id: 'color',
      name: '颜色',
      choices: ['黑', '白'],
      uniqueScope: 'none'
    });

    await expect(
      parameters.savePartParameter(ownerActor, {
        partId: part.id,
        templateId: template.id,
        value: '红'
      })
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(
      parameters.savePartParameter(ownerActor, {
        partId: part.id,
        templateId: template.id,
        value: '黑'
      })
    ).resolves.toMatchObject({ partId: part.id, templateId: template.id, value: '黑' });
    await expect(parameters.listPartParameters(ownerActor, part.id)).resolves.toEqual([
      expect.objectContaining({ partId: part.id, templateId: template.id, value: '黑' })
    ]);
  });

  it('模型唯一参数值不能被两个 Part 重复占用', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const parameters = new ParameterService(repository);
    const catalog = new PartCatalogService(repository);
    const template = await parameters.saveTemplate(ownerActor, {
      id: 'asset-no',
      name: '资产号',
      uniqueScope: 'model'
    });
    const baseInput = {
      name: '测试物料',
      description: '',
      revision: '',
      unit: '个',
      quantityPrecision: 0,
      trackingMode: 'none' as const,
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
      }
    };
    const first = await catalog.savePart(ownerActor, {
      ...baseInput,
      id: 'asset-part-1',
      ipn: 'ASSET-PART-1'
    });
    const second = await catalog.savePart(ownerActor, {
      ...baseInput,
      id: 'asset-part-2',
      ipn: 'ASSET-PART-2'
    });

    await parameters.savePartParameter(ownerActor, {
      partId: first.id,
      templateId: template.id,
      value: ' asset-001 '
    });
    const currentParameter = await repository.get(
      'partParameters',
      partParameterId(first.id, template.id)
    );
    if (!currentParameter) throw new Error('模型唯一参数缺失');
    await expect(
      parameters.savePartParameter(ownerActor, {
        partId: first.id,
        templateId: template.id,
        value: 'ASSET-002',
        expectedVersion: currentParameter.version
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    await expect(
      parameters.savePartParameter(ownerActor, {
        partId: second.id,
        templateId: template.id,
        value: 'ASSET-001'
      })
    ).rejects.toMatchObject({ code: 'IDENTITY_CONFLICT' });
  });

  it('参数模板有活动默认值或物料参数时不能归档', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const parameters = new ParameterService(repository);
    const catalog = new PartCatalogService(repository, parameters);
    const category = await catalog.saveCategory(ownerActor, { id: 'hardware', name: '器材' });
    const part = await catalog.savePart(ownerActor, {
      id: 'hardware-001',
      ipn: 'HARDWARE-001',
      name: '设备',
      description: '',
      revision: '',
      unit: '个',
      quantityPrecision: 0,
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
      }
    });
    const template = await parameters.saveTemplate(ownerActor, {
      id: 'voltage',
      name: '电压',
      uniqueScope: 'none'
    });
    const parameterDefault = await parameters.saveCategoryDefault(ownerActor, {
      categoryId: category.id,
      templateId: template.id,
      defaultValue: '24V'
    });
    const parameter = await parameters.savePartParameter(ownerActor, {
      partId: part.id,
      templateId: template.id,
      value: '24V'
    });
    const referencedTemplate = await repository.get('parameterTemplates', template.id);
    if (!referencedTemplate) throw new Error('参数模板缺失');

    await expect(
      parameters.archiveTemplate(ownerActor, template.id, referencedTemplate.version, '停用模板')
    ).rejects.toMatchObject({ code: 'ARCHIVE_CONFLICT' });
    await parameters.archiveCategoryDefault(
      ownerActor,
      parameterDefault.id,
      parameterDefault.version,
      '清理默认值'
    );
    await parameters.archivePartParameter(ownerActor, parameter.id, parameter.version, '清理参数');
    const unreferencedTemplate = await repository.get('parameterTemplates', template.id);
    if (!unreferencedTemplate) throw new Error('参数模板缺失');
    const archivedTemplate = await parameters.archiveTemplate(
      ownerActor,
      template.id,
      unreferencedTemplate.version,
      '停用模板'
    );
    expect(archivedTemplate.archivedAt).toBeInstanceOf(Date);
  });

  it('分类有活动参数默认值时不能归档', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const parameters = new ParameterService(repository);
    const catalog = new PartCatalogService(repository, parameters);
    const category = await catalog.saveCategory(ownerActor, { id: 'tools', name: '工具' });
    const template = await parameters.saveTemplate(ownerActor, {
      id: 'material',
      name: '材质',
      uniqueScope: 'none'
    });
    const parameterDefault = await parameters.saveCategoryDefault(ownerActor, {
      categoryId: category.id,
      templateId: template.id,
      defaultValue: '钢'
    });
    const referencedCategory = await repository.get('partCategories', category.id);
    if (!referencedCategory) throw new Error('分类缺失');

    await expect(
      catalog.archiveCategory(ownerActor, category.id, referencedCategory.version, '停用分类')
    ).rejects.toMatchObject({ code: 'ARCHIVE_CONFLICT' });
    await parameters.archiveCategoryDefault(
      ownerActor,
      parameterDefault.id,
      parameterDefault.version,
      '清理默认值'
    );
    const unreferencedCategory = await repository.get('partCategories', category.id);
    if (!unreferencedCategory) throw new Error('分类缺失');
    const archivedCategory = await catalog.archiveCategory(
      ownerActor,
      category.id,
      unreferencedCategory.version,
      '停用分类'
    );
    expect(archivedCategory.archivedAt).toBeInstanceOf(Date);
  });

  it('默认值计划会拒绝分类或默认值在执行前发生变化', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const parameters = new ParameterService(repository);
    const catalog = new PartCatalogService(repository, parameters);
    const category = await catalog.saveCategory(ownerActor, { id: 'cables', name: '线材' });
    const template = await parameters.saveTemplate(ownerActor, {
      id: 'color',
      name: '颜色',
      choices: ['黑', '白'],
      uniqueScope: 'none'
    });
    const parameterDefault = await parameters.saveCategoryDefault(ownerActor, {
      categoryId: category.id,
      templateId: template.id,
      defaultValue: '黑'
    });
    const plan = await parameters.prepareDefaultsForNewPart(category.id);
    await parameters.saveCategoryDefault(ownerActor, {
      categoryId: category.id,
      templateId: template.id,
      defaultValue: '白',
      expectedVersion: parameterDefault.version
    });

    await expect(
      repository.runTransaction((transaction) =>
        parameters.applyDefaultsForNewPart(transaction, {
          partId: 'planned-part',
          categoryId: category.id,
          actorUserId: ownerActor.userId,
          now: new Date(),
          plan
        })
      )
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
  });

  it('新建 Part 按祖先到子分类继承默认值，但跳过模型唯一模板', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const parameters = new ParameterService(repository);
    const catalog = new PartCatalogService(repository, parameters);
    const root = await catalog.saveCategory(ownerActor, { id: 'hardware', name: '器材' });
    const category = await catalog.saveCategory(ownerActor, {
      id: 'cables',
      name: '线材',
      parentId: root.id
    });
    const color = await parameters.saveTemplate(ownerActor, {
      id: 'color',
      name: '颜色',
      choices: ['黑', '白'],
      uniqueScope: 'none'
    });
    const assetNo = await parameters.saveTemplate(ownerActor, {
      id: 'asset-no',
      name: '资产号',
      uniqueScope: 'model'
    });
    await parameters.saveCategoryDefault(ownerActor, {
      categoryId: root.id,
      templateId: color.id,
      defaultValue: '黑'
    });
    await parameters.saveCategoryDefault(ownerActor, {
      categoryId: category.id,
      templateId: color.id,
      defaultValue: '白'
    });
    await parameters.saveCategoryDefault(ownerActor, {
      categoryId: category.id,
      templateId: assetNo.id,
      defaultValue: 'DEFAULT-ASSET'
    });

    const part = await catalog.savePart(ownerActor, {
      id: 'cable-002',
      ipn: 'CABLE-002',
      name: '六类网线',
      description: '',
      revision: '',
      categoryId: category.id,
      unit: '根',
      quantityPrecision: 0,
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
      }
    });

    await expect(parameters.listPartParameters(ownerActor, part.id)).resolves.toEqual([
      expect.objectContaining({ templateId: color.id, value: '白' })
    ]);
  });

  it('已有模板和分类默认值必须带版本，并保留归档审计', async () => {
    const { repository, ownerActor } = await createOwnerFixture();
    const parameters = new ParameterService(repository);
    const catalog = new PartCatalogService(repository);
    const category = await catalog.saveCategory(ownerActor, { id: 'hardware', name: '器材' });
    const template = await parameters.saveTemplate(ownerActor, {
      id: 'voltage',
      name: '电压',
      uniqueScope: 'none'
    });
    const parameterDefault = await parameters.saveCategoryDefault(ownerActor, {
      categoryId: category.id,
      templateId: template.id,
      defaultValue: '24V'
    });
    const templateAfterDefault = await repository.get('parameterTemplates', template.id);
    if (!templateAfterDefault) throw new Error('参数模板缺失');

    await expect(
      parameters.saveTemplate(ownerActor, {
        id: template.id,
        name: '额定电压',
        uniqueScope: 'none'
      })
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    const updatedTemplate = await parameters.saveTemplate(ownerActor, {
      id: template.id,
      name: '额定电压',
      uniqueScope: 'none',
      expectedVersion: templateAfterDefault.version
    });
    await expect(
      parameters.archiveCategoryDefault(
        ownerActor,
        parameterDefault.id,
        parameterDefault.version,
        '废弃默认值'
      )
    ).resolves.toMatchObject({ archiveReason: '废弃默认值', archivedByUserId: ownerActor.userId });
    const templateAfterDefaultArchive = await repository.get('parameterTemplates', template.id);
    if (!templateAfterDefaultArchive) throw new Error('参数模板缺失');
    await expect(
      parameters.archiveTemplate(
        ownerActor,
        updatedTemplate.id,
        templateAfterDefaultArchive.version,
        '停用模板'
      )
    ).resolves.toMatchObject({ archiveReason: '停用模板', archivedByUserId: ownerActor.userId });
  });
});

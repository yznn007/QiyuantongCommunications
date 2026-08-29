import type {
  PartCategoryDto,
  PartParameterDto,
  ParameterTemplateDto
} from '../../models/core-api';
import type { CategoryParameterDefaultDto } from '../../models/core-api';
import { hasAdminPermission, type AdminRoles } from '../admin/admin-view-model';

export interface TemplateFormState {
  name: string;
  description: string;
  unit: string;
  choicesText: string;
  isCheckbox: boolean;
  uniqueScope: 'none' | 'model';
}

export interface DefaultFormState {
  categoryId: string;
  templateId: string;
  defaultValue: string;
}

export interface TemplateCard {
  id: string;
  title: string;
  subtitle: string;
  metadata: Array<{ label: string; value: string }>;
  archived: boolean;
  canEdit: boolean;
  version: number;
}

export interface DefaultCard {
  id: string;
  title: string;
  subtitle: string;
  value: string;
  archived: boolean;
  canEdit: boolean;
  version: number;
}

export interface ParametersViewState {
  templates: TemplateCard[];
  defaults: DefaultCard[];
  canCreateTemplate: boolean;
  canCreateDefault: boolean;
  canEditTemplate: boolean;
  canEditDefault: boolean;
}

export function initializeTemplateForm(template: ParameterTemplateDto | null): TemplateFormState {
  return {
    name: template?.name ?? '',
    description: template?.description ?? '',
    unit: template?.unit ?? '',
    choicesText: template?.choices?.join(', ') ?? '',
    isCheckbox: template?.isCheckbox ?? false,
    uniqueScope: template?.uniqueScope ?? 'none'
  };
}

export function buildTemplateSavePayload(
  form: TemplateFormState,
  editingTemplate: ParameterTemplateDto | null
):
  | {
      ok: true;
      payload: {
        id?: string;
        name: string;
        modelType: 'part';
        description: string;
        unit?: string;
        choices?: string[];
        isCheckbox: boolean;
        uniqueScope: 'none' | 'model';
        expectedVersion?: number;
      };
    }
  | { ok: false; errors: Record<string, string> } {
  const name = form.name.trim();
  if (!name) return { ok: false, errors: { name: '请填写参数名称' } };
  const choices = form.choicesText
    .split(',')
    .map((choice) => choice.trim())
    .filter(Boolean);
  return {
    ok: true,
    payload: {
      ...(editingTemplate ? { id: editingTemplate.id } : {}),
      name,
      modelType: 'part',
      description: form.description.trim(),
      ...(form.unit.trim() ? { unit: form.unit.trim() } : {}),
      ...(choices.length > 0 ? { choices } : {}),
      isCheckbox: form.isCheckbox,
      uniqueScope: form.uniqueScope,
      ...(editingTemplate ? { expectedVersion: editingTemplate.version } : {})
    }
  };
}

export function buildDefaultSavePayload(
  form: DefaultFormState,
  editingDefault?: CategoryParameterDefaultDto | null
):
  | {
      ok: true;
      payload: {
        categoryId: string;
        templateId: string;
        defaultValue: string;
        expectedVersion?: number;
      };
    }
  | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!form.categoryId.trim()) errors.categoryId = '请选择分类';
  if (!form.templateId.trim()) errors.templateId = '请选择参数模板';
  if (!form.defaultValue.trim()) errors.defaultValue = '请填写默认值';
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    payload: {
      categoryId: form.categoryId.trim(),
      templateId: form.templateId.trim(),
      defaultValue: form.defaultValue.trim(),
      ...(editingDefault ? { expectedVersion: editingDefault.version } : {})
    }
  };
}

export function createParametersViewState(
  templates: ParameterTemplateDto[],
  defaults: CategoryParameterDefaultDto[],
  categories: PartCategoryDto[],
  partParameters: PartParameterDto[] = [],
  roles: AdminRoles = {}
): ParametersViewState {
  const templateNames = new Map(templates.map((template) => [template.id, template.name]));
  const categoryNames = new Map(categories.map((category) => [category.id, category.name]));
  const partParameterCounts = new Map<string, number>();
  for (const parameter of partParameters) {
    partParameterCounts.set(
      parameter.templateId,
      (partParameterCounts.get(parameter.templateId) ?? 0) + 1
    );
  }
  const canEdit = hasAdminPermission(roles, 'parameter', 'change');
  return {
    templates: templates.map((template) => ({
      id: template.id,
      title: template.name,
      subtitle: template.isCheckbox ? '复选参数' : '文本参数',
      metadata: [
        { label: '单位', value: template.unit ?? '—' },
        { label: '选择项', value: String(template.choices?.length ?? 0) },
        {
          label: '使用物料',
          value: String(partParameterCounts.get(template.id) ?? template.activePartParameterCount)
        }
      ],
      archived: template.archivedAt !== undefined,
      canEdit: canEdit && template.archivedAt === undefined,
      version: template.version
    })),
    defaults: defaults.map((item) => ({
      id: item.id,
      title: categoryNames.get(item.categoryId) ?? '未知分类',
      subtitle: templateNames.get(item.templateId) ?? '未知参数模板',
      value: String(item.defaultValue),
      archived: item.archivedAt !== undefined,
      canEdit: canEdit && item.archivedAt === undefined,
      version: item.version
    })),
    canCreateTemplate: hasAdminPermission(roles, 'parameter', 'add'),
    canCreateDefault: hasAdminPermission(roles, 'parameter', 'add'),
    canEditTemplate: canEdit,
    canEditDefault: canEdit
  };
}

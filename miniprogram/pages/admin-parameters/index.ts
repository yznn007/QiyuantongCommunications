import type { PartCategoryDto, ParameterTemplateDto } from '../../models/core-api';
import type { CategoryParameterDefaultDto } from '../../models/core-api';
import { coreInventoryApi } from '../../services/core-inventory-api';
import { currentAppearancePresentation, syncAppearance } from '../../utils/appearance';
import {
  buildDefaultSavePayload,
  buildTemplateSavePayload,
  createParametersViewState,
  initializeTemplateForm,
  type DefaultFormState,
  type ParametersViewState,
  type TemplateFormState
} from './parameters-view-model';

const initialAppearance = currentAppearancePresentation();

interface TextInputEvent {
  currentTarget: { dataset: { field?: string } };
  detail: { value: string };
}

interface PickerFieldChangeEvent {
  detail: { value: string; label: string };
}

Page({
  data: {
    appearanceStyle: initialAppearance.style,
    loading: true,
    saving: false,
    errorMessage: '',
    templates: [] as ParameterTemplateDto[],
    defaults: [] as CategoryParameterDefaultDto[],
    categories: [] as PartCategoryDto[],
    view: null as ParametersViewState | null,
    templateForm: null as TemplateFormState | null,
    defaultForm: null as DefaultFormState | null,
    editingTemplateId: '',
    editingDefaultId: '',
    uniqueScopes: [
      { value: 'none', label: '不限制' },
      { value: 'model', label: '同一物料唯一' }
    ],
    uniqueScopeIndex: 0,
    categoryIndex: 0,
    templateIndex: 0,
    requestId: ''
  },

  onShow() {
    syncAppearance(this);
    void this.load();
  },

  async load() {
    this.setData({ loading: true, errorMessage: '' });
    const [templatesResult, defaultsResult, categoriesResult, bootstrapResult] = await Promise.all([
      coreInventoryApi.listParameterTemplates({ includeArchived: true }),
      coreInventoryApi.listCategoryDefaults({ includeArchived: true }),
      coreInventoryApi.listCategories({}),
      coreInventoryApi.bootstrap()
    ]);
    if (!templatesResult.ok) {
      this.setData({ loading: false, errorMessage: templatesResult.error.message });
      return;
    }
    if (!defaultsResult.ok) {
      this.setData({ loading: false, errorMessage: defaultsResult.error.message });
      return;
    }
    if (!categoriesResult.ok) {
      this.setData({ loading: false, errorMessage: categoriesResult.error.message });
      return;
    }
    if (!bootstrapResult.ok) {
      this.setData({ loading: false, errorMessage: bootstrapResult.error.message });
      return;
    }
    if (bootstrapResult.data.state === 'pendingInvite') {
      void wx.redirectTo({ url: '/pages/access/index' });
      return;
    }
    this.setData({
      loading: false,
      templates: templatesResult.data,
      defaults: defaultsResult.data,
      categories: categoriesResult.data,
      view: createParametersViewState(
        templatesResult.data,
        defaultsResult.data,
        categoriesResult.data,
        [],
        bootstrapResult.data.roles
      ),
      templateForm: null,
      defaultForm: null,
      editingTemplateId: '',
      editingDefaultId: ''
    });
  },

  openTemplateCreate() {
    if (!this.data.view?.canCreateTemplate) return;
    this.setData({
      templateForm: initializeTemplateForm(null),
      defaultForm: null,
      editingTemplateId: '',
      uniqueScopeIndex: 0,
      requestId: ''
    });
  },

  openTemplateEdit(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const id = String(event.currentTarget.dataset.templateId ?? '');
    const template = this.data.templates.find((item) => item.id === id);
    const card = this.data.view?.templates.find((item) => item.id === id);
    if (!template || !card?.canEdit) return;
    this.setData({
      templateForm: initializeTemplateForm(template),
      defaultForm: null,
      editingTemplateId: id,
      uniqueScopeIndex: template.uniqueScope === 'model' ? 1 : 0,
      requestId: ''
    });
  },

  openDefaultCreate() {
    if (!this.data.view?.canCreateDefault) return;
    const category = this.data.categories[0];
    const template = this.data.templates[0];
    this.setData({
      templateForm: null,
      defaultForm: {
        categoryId: category?.id ?? '',
        templateId: template?.id ?? '',
        defaultValue: ''
      },
      editingDefaultId: '',
      categoryIndex: 0,
      templateIndex: 0,
      requestId: ''
    });
  },

  openDefaultEdit(event: WechatMiniprogram.CustomEvent<Record<string, never>>) {
    const id = String(event.currentTarget.dataset.defaultId ?? '');
    const current = this.data.defaults.find((item) => item.id === id);
    const card = this.data.view?.defaults.find((item) => item.id === id);
    if (!current || !card?.canEdit) return;
    const categoryIndex = this.data.categories.findIndex((item) => item.id === current.categoryId);
    const templateIndex = this.data.templates.findIndex((item) => item.id === current.templateId);
    this.setData({
      templateForm: null,
      defaultForm: {
        categoryId: current.categoryId,
        templateId: current.templateId,
        defaultValue: String(current.defaultValue)
      },
      editingDefaultId: id,
      categoryIndex: Math.max(categoryIndex, 0),
      templateIndex: Math.max(templateIndex, 0),
      requestId: ''
    });
  },

  closeForms() {
    if (!this.data.saving) {
      this.setData({
        templateForm: null,
        defaultForm: null,
        editingTemplateId: '',
        editingDefaultId: ''
      });
    }
  },

  setTemplateField(event: TextInputEvent) {
    const form = this.data.templateForm;
    if (!form) return;
    const field = event.currentTarget.dataset.field ?? '';
    if (!['name', 'description', 'unit', 'choicesText'].includes(field)) return;
    this.setData({ templateForm: { ...form, [field]: event.detail.value } });
  },

  setTemplateBoolean(event: WechatMiniprogram.SwitchChange) {
    const form = this.data.templateForm;
    if (!form || String(event.currentTarget.dataset.field ?? '') !== 'isCheckbox') return;
    this.setData({ templateForm: { ...form, isCheckbox: event.detail.value } });
  },

  onUniqueScopeChange(event: PickerFieldChangeEvent) {
    const form = this.data.templateForm;
    if (!form) return;
    const index = this.data.uniqueScopes.findIndex((option) => option.value === event.detail.value);
    const option = this.data.uniqueScopes[index];
    if (!option) return;
    this.setData({
      templateForm: { ...form, uniqueScope: option.value as 'none' | 'model' },
      uniqueScopeIndex: index
    });
  },

  onCategoryChange(event: PickerFieldChangeEvent) {
    const form = this.data.defaultForm;
    if (!form) return;
    const index = this.data.categories.findIndex((item) => item.id === event.detail.value);
    const category = this.data.categories[index];
    if (category)
      this.setData({ defaultForm: { ...form, categoryId: category.id }, categoryIndex: index });
  },

  onTemplateChange(event: PickerFieldChangeEvent) {
    const form = this.data.defaultForm;
    if (!form) return;
    const index = this.data.templates.findIndex((item) => item.id === event.detail.value);
    const template = this.data.templates[index];
    if (template)
      this.setData({ defaultForm: { ...form, templateId: template.id }, templateIndex: index });
  },

  setDefaultValue(event: TextInputEvent) {
    const form = this.data.defaultForm;
    if (form) this.setData({ defaultForm: { ...form, defaultValue: event.detail.value } });
  },

  async submitTemplate() {
    const form = this.data.templateForm;
    if (!form || this.data.saving) return;
    const editing =
      this.data.templates.find((item) => item.id === this.data.editingTemplateId) ?? null;
    const built = buildTemplateSavePayload(form, editing);
    if (!built.ok) {
      await wx.showToast({ title: Object.values(built.errors)[0] ?? '表单无效', icon: 'none' });
      return;
    }
    this.setData({ saving: true });
    const result = await coreInventoryApi.saveParameterTemplate({
      ...(this.data.requestId ? { requestId: this.data.requestId } : {}),
      payload: built.payload
    });
    if (!result.ok) {
      this.setData({ saving: false, requestId: result.requestId });
      await wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    await wx.showToast({ title: '参数模板已保存', icon: 'success' });
    this.setData({ saving: false, requestId: '', templateForm: null, editingTemplateId: '' });
    void this.load();
  },

  async submitDefault() {
    const form = this.data.defaultForm;
    if (!form || this.data.saving) return;
    const editing =
      this.data.defaults.find((item) => item.id === this.data.editingDefaultId) ?? null;
    const built = buildDefaultSavePayload(form, editing);
    if (!built.ok) {
      await wx.showToast({ title: Object.values(built.errors)[0] ?? '表单无效', icon: 'none' });
      return;
    }
    this.setData({ saving: true });
    const result = await coreInventoryApi.saveCategoryDefault({
      ...(this.data.requestId ? { requestId: this.data.requestId } : {}),
      payload: built.payload
    });
    if (!result.ok) {
      this.setData({ saving: false, requestId: result.requestId });
      await wx.showToast({ title: result.error.message, icon: 'none' });
      return;
    }
    await wx.showToast({ title: '分类默认值已保存', icon: 'success' });
    this.setData({ saving: false, requestId: '', defaultForm: null, editingDefaultId: '' });
    void this.load();
  },

  onRetry() {
    void this.load();
  }
});

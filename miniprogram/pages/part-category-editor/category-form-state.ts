import type { PartCategoryDto } from '../../models/core-api';

interface CategoryFormState {
  id: string;
  version: number;
  name: string;
  description: string;
  parentId: string;
}

export function initializeCategoryForm(
  category: PartCategoryDto | null,
  defaultParentId: string
): CategoryFormState {
  return {
    id: category?.id ?? '',
    version: category?.version ?? 0,
    name: category?.name ?? '',
    description: category?.description ?? '',
    parentId: category?.parentId ?? defaultParentId
  };
}

function isDescendant(
  candidateParentId: string,
  currentId: string,
  categories: PartCategoryDto[]
): boolean {
  const childrenByParent = new Map<string, string[]>();
  for (const category of categories) {
    if (!category.parentId) continue;
    const children = childrenByParent.get(category.parentId) ?? [];
    children.push(category.id);
    childrenByParent.set(category.parentId, children);
  }

  let pending = [candidateParentId];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === currentId) return true;
    if (!current) continue;
    pending = [...pending, ...(childrenByParent.get(current) ?? [])];
  }
  return false;
}

export function validateCategoryParent(
  form: CategoryFormState,
  categories: PartCategoryDto[]
): string {
  if (!form.parentId) return '';
  if (form.parentId === form.id) return '不能选择自己作为父分类';
  if (isDescendant(form.id, form.parentId, categories)) return '不能选择下级分类作为父分类';
  return '';
}

export function validateArchiveReason(
  reason: string
): { ok: true; reason: string } | { ok: false; error: string } {
  const normalized = reason.trim();
  if (!normalized) return { ok: false, error: '请填写归档原因' };
  return { ok: true, reason: normalized };
}

export function buildArchiveConfirmation(name: string): {
  title: string;
  message: string;
  confirmText: string;
  requireReason: boolean;
} {
  return {
    title: '归档分类',
    message: '将归档“' + name + '”。归档不是删除，可在需要时恢复。',
    confirmText: '确认归档',
    requireReason: true
  };
}

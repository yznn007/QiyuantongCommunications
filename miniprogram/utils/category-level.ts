import type { Category } from '../models/api';

export type CategoryLevel = 1 | 2;

export function categoryLevel(category: Pick<Category, 'level' | 'parentId'>): CategoryLevel {
  return category.level ?? (category.parentId ? 2 : 1);
}

export function isRootCategory(category: Pick<Category, 'level' | 'parentId'>): boolean {
  return categoryLevel(category) === 1;
}

export function isChildCategory(category: Pick<Category, 'level' | 'parentId'>): boolean {
  return categoryLevel(category) === 2;
}

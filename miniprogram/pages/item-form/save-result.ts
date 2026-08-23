export interface SavedItemIcon {
  iconName?: string;
}

export function itemIconWasPersisted(selectedIconName: string, savedItem: SavedItemIcon): boolean {
  return savedItem.iconName === selectedIconName;
}

type RouteQuery = Record<string, string | number | boolean | undefined>;

function page(path: string, query: RouteQuery = {}): string {
  const params = Object.entries(query)
    .filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined)
    .map(([key, value]) => [key, encodeURIComponent(String(value))] as const);
  if (params.length === 0) return path;
  return path + '?' + params.map(([key, value]) => key + '=' + value).join('&');
}

export const routes = {
  stockItem(id: string): string {
    return page('/pages/stock-item/index', { id });
  },
  stockLocation(id: string): string {
    return page('/pages/stock-location/index', { id });
  },
  part(id: string): string {
    return page('/pages/part/index', { id });
  },
  partCategoryEditor(id?: string, query: { parentId?: string } = {}): string {
    return page('/pages/part-category-editor/index', { id, ...query });
  }
};

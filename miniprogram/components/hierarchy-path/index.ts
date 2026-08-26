type HierarchyPathItem = {
  id: string;
  label: string;
};

Component({
  properties: {
    path: {
      type: Array,
      value: [] as HierarchyPathItem[]
    }
  },
  methods: {
    onSelect(event: WechatMiniprogram.CustomEvent) {
      const itemId = String(event.currentTarget.dataset.itemId ?? '');
      if (itemId) this.triggerEvent('select', { id: itemId });
    }
  }
});

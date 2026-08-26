type PermissionAction = {
  id: string;
  label: string;
};

Component({
  properties: {
    actions: {
      type: Array,
      value: [] as PermissionAction[]
    },
    disabled: {
      type: Boolean,
      value: false
    }
  },
  methods: {
    onAction(event: WechatMiniprogram.CustomEvent) {
      const actionId = String(event.currentTarget.dataset.actionId ?? '');
      if (!this.data.disabled && actionId) this.triggerEvent('action', { id: actionId });
    }
  }
});

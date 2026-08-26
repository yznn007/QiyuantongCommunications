type EntityCardMetadata = {
  label: string;
  value: string;
};

Component({
  properties: {
    title: {
      type: String,
      value: ''
    },
    subtitle: {
      type: String,
      value: ''
    },
    metadata: {
      type: Array,
      value: [] as EntityCardMetadata[]
    },
    actions: {
      type: Array,
      value: [] as Array<{ id: string; label: string }>
    },
    archived: {
      type: Boolean,
      value: false
    }
  },
  methods: {
    onTap() {
      this.triggerEvent('tap');
    },
    onAction(event: WechatMiniprogram.CustomEvent) {
      const actionId = String(event.currentTarget.dataset.actionId ?? '');
      if (actionId) this.triggerEvent('action', { id: actionId });
    }
  }
});

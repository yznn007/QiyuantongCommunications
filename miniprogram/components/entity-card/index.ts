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
    image: {
      type: String,
      value: ''
    },
    icon: {
      type: String,
      value: 'app'
    },
    value: {
      type: String,
      value: ''
    },
    valueTone: {
      type: String,
      value: 'default'
    },
    status: {
      type: String,
      value: ''
    },
    arrow: {
      type: Boolean,
      value: true
    },
    metadata: {
      type: Array,
      value: [] as EntityCardMetadata[]
    },
    actions: {
      type: Array,
      value: [] as Array<{ id: string; label: string }>
    },
    showSingleAction: {
      type: Boolean,
      value: false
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

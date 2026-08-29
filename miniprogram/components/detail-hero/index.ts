Component({
  properties: {
    title: { type: String, value: '' },
    subtitle: { type: String, value: '' },
    description: { type: String, value: '' },
    image: { type: String, value: '' },
    icon: { type: String, value: 'app' },
    status: { type: String, value: '' },
    statusTheme: { type: String, value: 'default' },
    archived: { type: Boolean, value: false },
    tappable: { type: Boolean, value: false }
  },
  methods: {
    onTap() {
      if (this.data.tappable) this.triggerEvent('tap');
    }
  }
});

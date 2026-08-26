Component({
  properties: {
    state: {
      type: String,
      value: 'empty'
    },
    title: {
      type: String,
      value: ''
    },
    description: {
      type: String,
      value: ''
    },
    retryText: {
      type: String,
      value: '重试'
    }
  },
  methods: {
    onRetry() {
      this.triggerEvent('retry');
    }
  }
});

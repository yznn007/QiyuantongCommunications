interface PickerConfirmEvent {
  detail: {
    value: Array<string | number>;
    label: string[];
  };
}

Component({
  properties: {
    title: { type: String, value: '' },
    note: { type: String, value: '' },
    description: { type: String, value: '' },
    icon: { type: String, value: '' },
    value: { type: String, value: '' },
    options: { type: Array, value: [] },
    labelKey: { type: String, value: 'label' },
    valueKey: { type: String, value: 'value' },
    pickerTitle: { type: String, value: '' },
    required: { type: Boolean, value: false },
    disabled: { type: Boolean, value: false }
  },

  data: {
    visible: false,
    pickerValue: [] as string[],
    pickerKeys: { label: 'label', value: 'value' }
  },

  observers: {
    value(value: string) {
      this.setData({ pickerValue: [value] });
    },
    'labelKey, valueKey'(labelKey: string, valueKey: string) {
      this.setData({
        pickerKeys: {
          label: labelKey || 'label',
          value: valueKey || 'value'
        }
      });
    }
  },

  methods: {
    openPicker() {
      if (this.data.disabled || this.data.options.length === 0) return;
      this.setData({ visible: true, pickerValue: [this.data.value] });
    },

    onConfirm(event: PickerConfirmEvent) {
      const value = String(event.detail.value[0] ?? '');
      const label = event.detail.label[0] ?? '';
      this.setData({ visible: false, pickerValue: [value] });
      this.triggerEvent('change', { value, label });
    },

    onCancel() {
      this.setData({ visible: false, pickerValue: [this.data.value] });
    },

    onVisibleChange(event: WechatMiniprogram.CustomEvent<{ visible: boolean }>) {
      if (!event.detail.visible) this.onCancel();
    }
  }
});

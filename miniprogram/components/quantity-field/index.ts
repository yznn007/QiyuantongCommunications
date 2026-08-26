import { validateQuantityInput } from '../../utils/quantity';

type QuantityEmitDetail = {
  value?: string;
  reason?: 'format' | 'precision' | 'precision-limit';
};

Component({
  properties: {
    value: {
      type: String,
      value: ''
    },
    precision: {
      type: Number,
      value: 6
    },
    disabled: {
      type: Boolean,
      value: false
    }
  },
  data: {
    errorText: ''
  },
  methods: {
    onInput(event: WechatMiniprogram.Input) {
      const emit = (name: 'change' | 'invalid', detail: QuantityEmitDetail) => {
        this.triggerEvent(name, detail);
      };
      const result = validateQuantityInput(event.detail.value, this.data.precision);

      if (!result.ok) {
        const messages = {
          empty: '',
          format: '请输入不小于零的数量',
          precision: '小数位超出精度限制',
          'precision-limit': '精度配置无效'
        } as const;
        this.setData({ errorText: messages[result.reason] });
        if (result.reason !== 'empty') emit('invalid', { reason: result.reason });
        return;
      }

      this.setData({ errorText: '' });
      emit('change', { value: result.value });
    }
  }
});

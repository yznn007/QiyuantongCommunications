import type { StockTrackingDto } from '../../models/core-api';

Component({
  properties: {
    items: {
      type: Array,
      value: [] as StockTrackingDto[]
    }
  }
});

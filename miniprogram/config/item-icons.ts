export const DEFAULT_ITEM_ICON_NAME = 'layers';
export const DEFAULT_ITEM_ICON_GROUP_VALUE = 'common';

export interface ItemIconOption {
  name: string;
  label: string;
}

export interface ItemIconGroup {
  value: string;
  label: string;
  icons: readonly ItemIconOption[];
}

export const ITEM_ICON_GROUPS: readonly ItemIconGroup[] = [
  {
    value: 'common',
    label: '常用',
    icons: [
      { name: 'layers', label: '通用' },
      { name: 'tag', label: '标签' },
      { name: 'folder', label: '文件夹' },
      { name: 'store', label: '门店' },
      { name: 'shop', label: '商铺' },
      { name: 'cart', label: '商品' },
      { name: 'gift', label: '礼品' },
      { name: 'bookmark', label: '收藏' },
      { name: 'star', label: '星标' },
      { name: 'heart', label: '关注' },
      { name: 'home', label: '家居' },
      { name: 'building', label: '建筑' }
    ]
  },
  {
    value: 'digital',
    label: '数码',
    icons: [
      { name: 'desktop', label: '电脑' },
      { name: 'laptop', label: '笔记本' },
      { name: 'mobile', label: '手机' },
      { name: 'camera', label: '相机' },
      { name: 'keyboard', label: '键盘' },
      { name: 'mouse', label: '鼠标' },
      { name: 'router-wave', label: '路由器' },
      { name: 'server', label: '服务器' },
      { name: 'hard-disk-storage', label: '硬盘' },
      { name: 'usb', label: 'USB' },
      { name: 'battery', label: '电池' },
      { name: 'bluetooth', label: '蓝牙' }
    ]
  },
  {
    value: 'office',
    label: '办公',
    icons: [
      { name: 'file', label: '文件' },
      { name: 'file-word', label: 'Word' },
      { name: 'file-excel', label: 'Excel' },
      { name: 'file-pdf', label: 'PDF' },
      { name: 'file-image', label: '图片' },
      { name: 'book', label: '书籍' },
      { name: 'book-open', label: '打开书籍' },
      { name: 'calculator', label: '计算器' },
      { name: 'calendar', label: '日历' },
      { name: 'print', label: '打印' },
      { name: 'pen', label: '笔' },
      { name: 'edit-1', label: '编辑' }
    ]
  },
  {
    value: 'storage',
    label: '仓储',
    icons: [
      { name: 'scan', label: '扫码' },
      { name: 'barcode', label: '条码' },
      { name: 'qrcode', label: '二维码' },
      { name: 'vehicle', label: '车辆' },
      { name: 'undertake-delivery', label: '配送' },
      { name: 'tools', label: '工具' },
      { name: 'control-platform', label: '控制台' },
      { name: 'dashboard', label: '仪表盘' },
      { name: 'lock-on', label: '上锁' },
      { name: 'location', label: '位置' },
      { name: 'map', label: '地图' },
      { name: 'pin', label: '定位' }
    ]
  },
  {
    value: 'life',
    label: '生活',
    icons: [
      { name: 'watch', label: '手表' },
      { name: 'lightbulb', label: '照明' },
      { name: 'wifi', label: '无线' },
      { name: 'gamepad', label: '游戏' },
      { name: 'audio', label: '音频' },
      { name: 'loudspeaker', label: '扩音器' },
      { name: 'apple', label: '食品' },
      { name: 'service', label: '服务' },
      { name: 'cloud', label: '云端' },
      { name: 'money', label: '金额' },
      { name: 'wallet', label: '钱包' },
      { name: 'key', label: '钥匙' }
    ]
  }
] as const;

export const ITEM_ICON_OPTIONS: readonly ItemIconOption[] = ITEM_ICON_GROUPS.flatMap(
  (group) => group.icons
);

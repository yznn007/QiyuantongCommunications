export default {
  extends: ['stylelint-config-standard'],
  ignoreFiles: ['miniprogram/miniprogram_npm/**/*.wxss'],
  rules: {
    'selector-type-no-unknown': null,
    'unit-no-unknown': [true, { ignoreUnits: ['rpx'] }],
    'declaration-property-value-no-unknown': null,
    'declaration-block-single-line-max-declarations': null,
    'font-family-name-quotes': null,
    'import-notation': null,
    'custom-property-empty-line-before': null,
    'declaration-empty-line-before': null
  }
};

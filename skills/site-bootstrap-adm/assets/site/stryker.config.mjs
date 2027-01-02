// Pages are left to the browser tests.
export default {
  mutate: ['src/**/*.ts'],
  testRunner: 'vitest',
  plugins: ['@stryker-mutator/vitest-runner'],
  reporters: ['clear-text'],
  thresholds: { high: 90, low: 80, break: 80 },
};

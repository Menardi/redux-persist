import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts', 'src/integration/react.ts'],
  platform: 'neutral',
  target: 'es2018',
  dts: true,
  deps: {
    neverBundle: ['react'],
  },
  publint: true,
  failOnWarn: true,
});

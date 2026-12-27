import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Phaser本体だけで1MBを超えるため、警告のしきい値を実態に合わせる。
  build: { chunkSizeWarningLimit: 1600 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});

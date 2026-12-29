import { defineConfig } from 'vitest/config';

export default defineConfig({
  // どのサブパスに置いても動くように、ファイルの場所を相対パスで書く（GitHub Pagesはリポジトリ名の下で配信される）。
  base: './',
  // Phaser本体だけで1MBを超えるため、警告のしきい値を実態に合わせる。
  build: { chunkSizeWarningLimit: 1600 },
  // GitHub Actionsは回によって約2倍遅く、重いテストが初期値の5秒を超えるので、余裕を持たせる。
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 30_000 },
});

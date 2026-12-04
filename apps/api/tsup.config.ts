import { defineConfig } from 'tsup';

export default defineConfig({
  entry: [
    'src/server.ts',
    'src/db/migrate.ts',
    'src/cli/create-user.ts',
    'src/cli/vapid-keys.ts',
    'src/cli/demo-reset.ts',
  ],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  outDir: 'dist',
  clean: true,
  // 공유 패키지는 TS 소스라 번들에 포함한다
  noExternal: ['@hc/shared'],
});

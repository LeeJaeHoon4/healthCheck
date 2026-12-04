import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // 통합 테스트가 같은 DB를 비우고 채우므로 파일을 하나씩 돌린다
    fileParallelism: false,
  },
});

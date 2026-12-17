import { defineConfig } from 'vitest/config';

// 单元测试走 node 环境跑纯函数；e2e 由 scripts/e2e.sh 驱动 wrangler dev + 真实 HTTP 断言
export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.ts'],
    environment: 'node',
  },
});

import { defineConfig, loadEnv } from "vite";
import path from "node:path";

export default defineConfig(({ mode }) => {
  // 读取 .env（不限 VITE_ 前缀），CI 里直接用环境变量
  const fileEnv = loadEnv(mode, process.cwd(), "");
  return {
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "src"),
        "server-only": path.resolve(import.meta.dirname, "tests/stubs/server-only.ts"),
      },
    },
    test: {
      include: ["tests/**/*.test.ts"],
      // 集成测试共用同一个测试库，串行执行
      fileParallelism: false,
      env: {
        TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? fileEnv.TEST_DATABASE_URL ?? "",
        TZ: "UTC", // 故意用 UTC 跑，确保代码不依赖进程时区
      },
    },
  };
});

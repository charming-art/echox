import {defineConfig} from "vitest/config";

export default defineConfig({
  root: "./test",
  test: {
    environment: "jsdom",
  },
});

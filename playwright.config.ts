import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
const dev = process.env.E2E_DEV === "1";
const baseURL = dev ? "http://localhost:5197" : "http://localhost:5199";
export default defineConfig({
  testDir: "tests",
  use: {
    baseURL,
    serviceWorkers: "block",
    launchOptions: {
      args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"],
    },
    channel: existsSync("/Applications/Google Chrome.app")
      ? "chrome"
      : undefined,
  },
  webServer: {
    command: dev
      ? 'concurrently -k "npm run dev -w apps/server" "npm run dev -w apps/web -- --bypass-lock"'
      : "npm start",
    url: baseURL + "/api/health",
    env: {
      WEB_PORT: "5197",
      API_PORT: dev ? "5198" : "5199",
      ANNOTA_DATA_DIR: resolve("test-results", "db-" + process.pid),
    },
  },
});

/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In local development the Vite server proxies every API path to the FastAPI
// backend on localhost:8000, so the browser still sees a single origin. In
// production FastAPI serves the built files itself (no CORS, no hard-coded host).
const API = "http://localhost:8000";
const apiPaths = ["/login", "/me", "/classes", "/instructor", "/openapi.json", "/docs"];

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: Object.fromEntries(apiPaths.map((p) => [p, API])),
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    css: false,
  },
});

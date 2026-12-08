import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";

export default tseslint.config(
  { ignores: ["dist", "node_modules", "src/api/schema.d.ts", "_ds"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  jsxA11y.flatConfigs.recommended,
  reactHooks.configs.flat.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    rules: {
      // src/api/client.ts is the only code that calls fetch.
      "no-restricted-globals": ["error", 
        { name: "fetch", message: "Call the API through src/api/client.ts." },
        { name: "localStorage", message: "The token lives in memory and sessionStorage only (src/auth/session.ts)." },
      ],
      // The token lives in memory and sessionStorage only.
      "no-restricted-properties": [
        "error",
        { object: "window", property: "localStorage", message: "Use sessionStorage via src/auth/session.ts." },
        { object: "globalThis", property: "localStorage", message: "Use sessionStorage via src/auth/session.ts." },
      ],
    },
  },
  {
    files: ["src/api/client.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "localStorage", message: "The token lives in memory and sessionStorage only (src/auth/session.ts)." },
      ],
    },
  },
  {
    // The light or dark choice is not a credential, so it may sit in localStorage and survive a closed tab.
    files: ["src/theme.ts", "src/test/themeToggle.test.tsx"],
    rules: {
      "no-restricted-globals": ["error", { name: "fetch", message: "Call the API through src/api/client.ts." }],
    },
  },
  {
    // Tests assert that nothing reaches localStorage, so they may read it.
    files: ["src/test/**"],
    rules: { "no-restricted-properties": "off" },
  },
  {
    files: ["scripts/**/*.mjs", "*.config.{js,ts}"],
    languageOptions: { globals: globals.node },
  },
);

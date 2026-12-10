// Lint rules: the recommended JavaScript and TypeScript sets, React's rules of hooks, and the
// refresh rule that keeps hot reload working. Generated chart code from the Bklit registry is
// third-party and excluded.
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";

export default tseslint.config(
  // Registry components (Bklit charts, shadcn/ui, Motion Primitives, Kokonut UI) are vendored as published.
  { ignores: ["dist", "node_modules", "client/src/components/charts/**", "client/src/components/ui/**", "client/src/components/motion-primitives/**", "client/src/components/kokonutui/**", "migrations", ".data", "*.config.*"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: { ecmaVersion: 2022, globals: { ...globals.browser, ...globals.node } },
    plugins: { "react-hooks": reactHooks, "react-refresh": reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  // These modules deliberately keep small helpers beside their components; hot reload falls back
  // to a full reload for them, which is fine.
  {
    files: ["client/src/components/methods/**", "client/src/components/mentor/**"],
    rules: { "react-refresh/only-export-components": "off" },
  },
);

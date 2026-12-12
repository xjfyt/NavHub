// ESLint 扁平配置(ESLint 10 / flat config)。
// 仅负责代码质量类规则(TS、React Hooks、可访问性);
// 代码格式交由 Prettier 处理,两者职责不重叠。
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import jsxA11y from "eslint-plugin-jsx-a11y-x";
import globals from "globals";

export default tseslint.config(
  // 不参与 lint 的产物 / 依赖目录。
  {
    ignores: [
      "dist",
      "dist-demo",
      "node_modules",
      "coverage",
      "**/*.tsbuildinfo",
    ],
  },

  // 基础 JS + TypeScript 推荐规则。
  js.configs.recommended,
  ...tseslint.configs.recommended,

  jsxA11y.configs.recommended,
  // 应用源码:浏览器全局 + React Hooks + a11y。
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: {
        ...globals.browser,
        __APP_VERSION__: "readonly",
      },
    },
    plugins: {
      "react-hooks": reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // npm run lint:eslint also rejects all warnings.
      // 允许有意为之的空 catch(best-effort 操作,失败即忽略)。
      "no-empty": ["error", { allowEmptyCatch: true }],

      // 允许以下划线前缀显式标记“有意未使用”的变量 / 参数 / 捕获错误。
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
    },
  },

  // 测试文件:放开少量在测试里常见且无害的限制。
  {
    files: ["src/**/*.test.{ts,tsx}", "src/**/__tests__/**/*.{ts,tsx}"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-non-null-assertion": "off",
    },
  },
);

import js from "@eslint/js";
import nextPlugin from "@next/eslint-plugin-next";
import eslintConfigPrettier from "eslint-config-prettier";
import reactHooksPlugin from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";
export default [js.configs.recommended,eslintConfigPrettier,...tseslint.configs.recommended,{languageOptions:{globals:globals.serviceworker}},{plugins:{"@next/next":nextPlugin},rules:{...nextPlugin.configs.recommended.rules,...nextPlugin.configs["core-web-vitals"].rules}},{plugins:{"react-hooks":reactHooksPlugin},rules:{"react-hooks/rules-of-hooks":"error","react-hooks/exhaustive-deps":"warn"}},{ignores:[".next/**","build/**","dist/**","out/**"]}];

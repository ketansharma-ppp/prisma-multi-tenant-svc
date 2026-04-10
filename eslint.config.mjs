import { defineConfig } from 'eslint/config';
import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import importPlugin from 'eslint-plugin-import-x';
import promisePlugin from 'eslint-plugin-promise';
import securityPlugin from 'eslint-plugin-security';
import nodePlugin from 'eslint-plugin-n';
import unicornPlugin from 'eslint-plugin-unicorn';
import prismaPlugin from '@v2nic/eslint-plugin-prisma';
import eslintConfigPrettier from 'eslint-config-prettier';
import globals from 'globals';

export default defineConfig([
  {
    // 1. Global Ignores
    ignores: ['dist/**', 'node_modules/**', '*.config.mjs', 'prisma.config.ts', 'src/generated/**', 'src/scripts/**/*load-test*.ts'],
  },

  // 2. Base ESLint + TypeScript Configs
  eslint.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,

  // 3. Unicorn Recommended (100+ rules for best practices)
  unicornPlugin.configs.recommended,

  // 4. Security Recommended
  securityPlugin.configs.recommended,

  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
      globals: {
        ...globals.node,
        ...globals.es2025,
      },
    },
    settings: {
      'import/resolver': {
        typescript: { project: './tsconfig.json' },
      },
    },
    plugins: {
      // Mapping plugins correctly for Flat Config compatibility
      import: importPlugin,
      promise: promisePlugin,
      security: securityPlugin,
      n: nodePlugin,
      prisma: prismaPlugin,
      unicorn: unicornPlugin,
      '@typescript-eslint': tseslint.plugin,
    },
    rules: {
      // --- Integration & Base Rules ---
      ...eslintConfigPrettier.rules,
      ...nodePlugin.configs['flat/recommended-module'].rules,
      ...prismaPlugin.configs.recommended.rules,
      'security/detect-non-literal-fs-filename': 'off',

      // --- Node 24 / ESM Best Practices ---
      'n/no-missing-import': 'off', // TypeScript handles this via NodeNext
      'n/prefer-node-protocol': 'error',

      // --- Unicorn Overrides (only essential exceptions) ---
      'unicorn/no-process-exit': 'off', // Handled via file-specific overrides below
      'unicorn/prevent-abbreviations': 'off', // Too noisy for existing codebase (db, id, env, etc.)
      'unicorn/no-null': 'off', // Prisma and many external APIs use null

      // --- Strict Type Safety ---
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': ['error', { ignoreVoid: true }],
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { arguments: false, attributes: false } }],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],

      // --- Production Safety & Cleanup ---
      'no-restricted-syntax': [
        'error',
        {
          selector: 'MemberExpression[object.name="process"][property.name="env"]',
          message: 'Secure your secrets! Use the central config/process-env.ts instead.',
        },
      ],
      'import/no-cycle': 'error',
      'no-console': ['error', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
    },
  },

  // 3. Context-Specific Overrides
  {
    files: ['**/process-env.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    files: ['**/server.ts', '**/index.ts', '**/main.ts'],
    rules: {
      'n/no-process-exit': 'off',
      'unicorn/no-process-exit': 'off',
    },
  },
]);

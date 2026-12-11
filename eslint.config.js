import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import prettier from 'eslint-config-prettier/flat'
import reactHooks from 'eslint-plugin-react-hooks'
import sonarjs from 'eslint-plugin-sonarjs'
import globals from 'globals'
import tseslint from 'typescript-eslint'

import { tailwindPlugin } from './scripts/eslint-tailwind.js'

export default defineConfig(
  globalIgnores(['dist', 'web/dist', 'web/preview-dist', 'test-results', '**/node_modules', 'playwright-report', 'coverage', '.claude']),
  js.configs.recommended,
  {
    files: ['**/*.{js,cjs,mjs}'],
    ignores: ['web/public/sw.js'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['web/public/sw.js'],
    languageOptions: { globals: globals.serviceworker },
  },
  {
    files: ['src/**/*.ts', 'scripts/**/*.ts', 'tests/**/*.ts', 'playwright.config.ts', 'vitest.config.ts'],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: { parserOptions: { project: './tsconfig.json', tsconfigRootDir: import.meta.dirname } },
  },
  {
    files: ['web/**/*.{ts,tsx}'],
    extends: [tseslint.configs.strictTypeChecked, reactHooks.configs.flat.recommended],
    languageOptions: { parserOptions: { project: './web/tsconfig.json', tsconfigRootDir: import.meta.dirname } },
  },
  {
    files: ['web/src/**/*.{ts,tsx}'],
    ignores: ['web/src/components/ui/dropdown-menu.tsx', 'web/src/**/*.test.ts'],
    plugins: { moxy: tailwindPlugin },
    rules: {
      'moxy/no-arbitrary-tailwind': 'error',
    },
  },
  {
    plugins: { sonarjs },
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      // Adapted from airport-simulator/eslint.config.ts.
      'max-lines': ['error', { max: 300, skipBlankLines: true, skipComments: true }],
      'max-params': ['error', 3],
      'max-depth': ['error', 3],
      'no-nested-ternary': 'error',
      'sonarjs/cognitive-complexity': ['error', 15],
      'sonarjs/no-identical-functions': 'error',
      'sonarjs/no-collapsible-if': 'error',
      'sonarjs/no-redundant-jump': 'error',
      'sonarjs/no-redundant-boolean': 'error',
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      // Promise-based adapters and test doubles deliberately use async for synchronous implementations.
      '@typescript-eslint/require-await': 'off',
      // Numbers in template literals are standard JS/TS; keep rejecting objects, nullish, and unknown values.
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // Concise void-returning arrow callbacks (onClick, setTimeout, Promise resolve) are idiomatic here.
      '@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }],
    },
  },
  {
    files: ['src/shared/errors.ts'],
    rules: {
      // Error summaries intentionally coerce unknown payload values to strings.
      '@typescript-eslint/no-base-to-string': 'off',
    },
  },
  {
    files: ['src/mcp/**/*.ts', 'src/web/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'node:sqlite', message: 'mcp/ and web/ must call services only, never SQL.' }],
          patterns: [
            { group: ['../db/*', '**/db/*'], message: 'mcp/ and web/ must call services only, never db/.' },
            { group: ['**/store.js', '**/store'], message: 'mcp/ and web/ must call services only, never stores.' },
          ],
        },
      ],
    },
  },
  {
    files: [
      'src/orchestrator/**/*.ts',
      'src/workers/**/*.ts',
      'src/tasks/**/*.ts',
      'src/recall/**/*.ts',
      'src/engines/**/*.ts',
      'src/repos/**/*.ts',
      'src/learn/**/*.ts',
      'src/db/**/*.ts',
      'src/shared/**/*.ts',
      'src/contracts/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['../mcp/*', '**/mcp/*'], message: 'Domain folders must not import mcp/.' },
            { group: ['../web/*', '**/web/*'], message: 'Domain folders must not import web/.' },
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: ['src/engines/adapters/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: '@agentclientprotocol/sdk', message: 'Only engines/adapters/* may import the ACP SDK.' }],
          patterns: [
            {
              group: ['**/adapters/claw/client*', '**/adapters/claw/process*', '**/adapters/claw/adapter*', '**/adapters/claw/runtime*'],
              message: 'Only engines/adapters/* may import the Claw client or runtime.',
            },
          ],
        },
      ],
    },
  },
  prettier,
)

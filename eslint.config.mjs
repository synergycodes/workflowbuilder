import pluginJs from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import pluginUnicorn from 'eslint-plugin-unicorn';
import globals from 'globals';
import pluginTypescript from 'typescript-eslint';

/** @type {import('eslint').Linter.RulesRecord} */
const rules = {
  'func-style': ['error', 'declaration', { allowArrowFunctions: true }],
  'unicorn/filename-case': ['error', { case: 'kebabCase' }],
  'unicorn/no-null': 'off', // Disabled for now, but worth considering - https://github.com/sindresorhus/meta/discussions/7
  'unicorn/no-array-callback-reference': 'off',
  'unicorn/no-array-reduce': 'off',
  'unicorn/no-nested-ternary': 'off',
  'unicorn/prevent-abbreviations': [
    'error',
    {
      allowList: {
        Props: true,
        props: true,
        Ref: true,
        ref: true,
        Env: true,
        env: true,
        Fn: true,
        fn: true,
        Params: true,
        params: true,
        utils: true,
        Utils: true,
      },
    },
  ],
};

const productNodeTypeMessage =
  'A product node type name: find the node by data on it instead (apps/backend/decision-request.decision-log.md, decision 1).';

// On everywhere, so a new workspace is covered; off only where AI Studio's own node types live. `\x2F` is `/`,
// which esquery's regex syntax cannot escape.
/** @type {import('eslint').Linter.Config} */
const noProductNodeTypeNames = {
  rules: {
    'no-restricted-syntax': [
      'error',
      { selector: String.raw`Literal[value=/^ai-studio\x2F/]`, message: productNodeTypeMessage },
      {
        selector: String.raw`TemplateLiteral[quasis.0.value.cooked=/^ai-studio\x2F/]`,
        message: productNodeTypeMessage,
      },
    ],
  },
};

/** @type {import('eslint').Linter.Config[]} */
export default [
  { files: ['**/*.{ts}'] },
  { ignores: ['tools/**/*.mjs'], languageOptions: { globals: globals.browser } },
  { files: ['tools/**/*.mjs'], languageOptions: { globals: globals.node } },
  { ignores: ['**/node_modules/', '.git/', '**/dist/'] },
  pluginJs.configs.recommended,
  eslintConfigPrettier,
  ...pluginTypescript.configs.recommended,
  pluginUnicorn.configs.recommended,
  {
    rules,
  },
  noProductNodeTypeNames,
  { files: ['apps/ai-studio/**'], rules: { 'no-restricted-syntax': 'off' } },
];

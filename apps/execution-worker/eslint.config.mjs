import base from '../../eslint.config.mjs';

// The worker registers AI Studio's executors under their type names.
/** @type {import('eslint').Linter.Config[]} */
export default [...base, { rules: { 'no-restricted-syntax': 'off' } }];

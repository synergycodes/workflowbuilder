// Selectors written by hand with a prefix head, which the plugin must leave alone and the checker accept.
export const HAND_WRITTEN_FORMS = [
  { name: 'in the descendant form', selector: (head: string) => `${head} :where(svg[fill='currentColor'])` },
  { name: 'glued to the shell class', selector: (head: string) => `${head}.workflow-builder-root-shell` },
  { name: 'glued to the popup container class', selector: (head: string) => `${head}.wb-portal` },
  { name: 'glued to an attribute', selector: (head: string) => `${head}[data-wb-theme='dark']` },
  { name: 'glued to :where()', selector: (head: string) => `${head}:where(.workflow-builder-root)` },
];

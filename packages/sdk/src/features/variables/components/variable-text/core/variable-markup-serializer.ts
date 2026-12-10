import type { MentionSerializer } from 'react-mentions-ts';

// The library's '{{__id__}}' regex lets an id contain '{{', so '{{' typed before a variable merges with it.
const VARIABLE_MARKUP_REGEX = /\{\{([^{}]+?)\}\}/g;

export const variableMarkupSerializer: MentionSerializer = {
  id: '{{__id__}}',
  insert: ({ id }) => `{{${id}}}`,
  findAll: (value) =>
    [...value.matchAll(VARIABLE_MARKUP_REGEX)].map((match) => ({
      markup: match[0],
      index: match.index,
      id: match[1] ?? '',
    })),
};

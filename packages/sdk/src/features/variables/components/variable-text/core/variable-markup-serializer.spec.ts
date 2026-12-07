import { describe, expect, it } from 'vitest';

import { variableMarkupSerializer } from './variable-markup-serializer';

const found = (value: string) => variableMarkupSerializer.findAll(value).map(({ id, index }) => ({ id, index }));

describe('variableMarkupSerializer', () => {
  it.each([
    ['{{\n\nasd {{nodes.a.b}}', [{ id: 'nodes.a.b', index: 8 }]],
    ['{{{nodes.a.b}}', [{ id: 'nodes.a.b', index: 1 }]],
    ['x {{variables.tenantId}} y', [{ id: 'variables.tenantId', index: 2 }]],
    ["{{nodes.x.label | default:'a b'}}", [{ id: "nodes.x.label | default:'a b'", index: 0 }]],
    [
      'a {{n.a}} b {{n.b}}',
      [
        { id: 'n.a', index: 2 },
        { id: 'n.b', index: 12 },
      ],
    ],
    ['{{a{b}}', []],
    ['{{}}', []],
  ])('findAll(%j)', (value, expected) => {
    expect(found(value)).toEqual(expected);
  });
});

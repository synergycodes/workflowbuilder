/** Authored under `data.properties.delay` in the editor snapshot and lifted to `BaseNode.delay`. */
export type NodeDelay = {
  /**
   * A duration, a number followed by `ms`, `s`, `m`, `h` or `d` such as `'30s'` or `'3d'`, or a
   * template resolved when the node runs.
   */
  after: string;
};

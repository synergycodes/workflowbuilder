/** The period a Delay step waits, nobody acting on it. */
export type NodeDelay = {
  /** A duration such as `30s`, `5m` or `2d`, or a template that resolves to one. */
  after: string;
};

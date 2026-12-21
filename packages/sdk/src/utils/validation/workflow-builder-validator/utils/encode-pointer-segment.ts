// Same encoding as @cfworker/json-schema (not exported), so `mapOutputToErrorObjects` decodes both alike.
export const encodePointerSegment = (segment: string) => encodeURI(segment.replaceAll('~', '~0').replaceAll('/', '~1'));

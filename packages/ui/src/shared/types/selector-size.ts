import type { Size } from '@ui/shared/types/size';

export const SELECTOR_SIZES = ['m', 's', 'xs'] as const satisfies readonly Size[];

/**
 * Size of a selection control (`Checkbox`, `Radio`, `Switch`).
 *
 * @category Shared
 */
export type SelectorSize = (typeof SELECTOR_SIZES)[number];

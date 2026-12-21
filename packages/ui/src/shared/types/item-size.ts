import type { Size } from './size';

export const ITEM_SIZES = ['l', 'm', 's'] as const satisfies readonly Size[];

/**
 * Size of `Menu` and `Select` rows, the `Select` trigger and the `DatePicker` input.
 *
 * @category Shared
 */
export type ItemSize = (typeof ITEM_SIZES)[number];

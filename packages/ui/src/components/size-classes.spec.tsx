import { ITEM_SIZES } from '@ui/shared/types/item-size';
import { SELECTOR_SIZES } from '@ui/shared/types/selector-size';
import { type ReactElement, act } from 'react';
import { type Root, createRoot } from 'react-dom/client';

import { Avatar } from './avatar/avatar';
import { Checkbox } from './checkbox/checkbox';
import { DatePicker } from './date-picker/date-picker';
import { EdgeLabel } from './edge/edge-label/edge-label';
import { Menu } from './menu/menu';
import { Modal } from './modal/modal';
import { Radio } from './radio-button/radio';
import { SegmentPicker } from './segment-picker/segment-picker';
import { Select } from './select/select';
import { Switch } from './switch/switch';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function classesOf(element: ReactElement, selector: string) {
  act(() => root.render(element));
  const found = container.querySelector(selector) ?? document.body.querySelector(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found.className
    .toString()
    .split(/\s+/)
    .map((name) => name.replace(/^_(.+)_[^_]+$/, '$1'));
}

type Case = [string, readonly string[], (size: string) => ReactElement, string];

const cases: Case[] = [
  ['Checkbox', SELECTOR_SIZES, (s) => <Checkbox size={s as never} />, 'input'],
  ['Radio', SELECTOR_SIZES, (s) => <Radio size={s as never} name="r" value="a" />, 'input'],
  ['Switch', SELECTOR_SIZES, (s) => <Switch size={s as never} />, '[role="switch"]'],
  ['Select', ITEM_SIZES, (s) => <Select size={s as never} items={[]} />, 'button'],
  ['DatePicker', ITEM_SIZES, (s) => <DatePicker size={s as never} />, 'button'],
  ['Avatar', ['s', 'm', 'l', 'xl'], (s) => <Avatar size={s as never} username="Ada" />, 'div'],
  ['EdgeLabel', ['xs', 's', 'm'], (s) => <EdgeLabel size={s as never}>Label</EdgeLabel>, 'div'],
  [
    'SegmentPicker',
    ['xxxs', 'xxs', 'xs', 's', 'm', 'l', 'xl'],
    (s) => (
      <SegmentPicker defaultValue="a" size={s as never}>
        <SegmentPicker.Item value="a">First</SegmentPicker.Item>
        <SegmentPicker.Item value="b">Second</SegmentPicker.Item>
      </SegmentPicker>
    ),
    'button',
  ],
  [
    'Modal',
    ['m', 'l'],
    (s) => (
      <Modal open size={s as never} title="T" onClose={() => {}}>
        Body
      </Modal>
    ),
    '[role="dialog"]',
  ],
  [
    'Menu row',
    ['s', 'm', 'l'],
    (s) => (
      <Menu open size={s as never} items={[{ label: 'A' }]}>
        <button>t</button>
      </Menu>
    ),
    '[role="menuitem"]',
  ],
];

describe.each(cases)('%s', (_name, sizes, render, selector) => {
  it.each(sizes)('size %s has its own class', (size) => {
    const classes = classesOf(render(size), selector);
    const hasSizeClass = classes.some((name) => name === size || name === `size-${size}` || name.endsWith(`-${size}`));
    expect({ size, classes, hasSizeClass }).toMatchObject({ hasSizeClass: true });
  });
});

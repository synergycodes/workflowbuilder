---
title: Form controls
description: Every built-in control element accepted by a node's uischema, with props and an example for each.
sidebar:
  order: 4
---

Controls are leaf elements that bind to a property in a node's `schema.ts` via `scope`. The control type decides how the editor renders that property in the property panel — text input, select, switch, date picker, and so on.

Every control accepts:

| Prop                    | Type           | Required | Notes                                                                                                                                                                             |
| ----------------------- | -------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `type`                  | string literal | yes      | One of the values listed below.                                                                                                                                                   |
| `scope`                 | string         | yes      | JsonPointer-style path into `schema.ts`. Use [`getScope`](/api/forms/getscope/) to build it from a typed dot-path.                                                                |
| `label`                 | string         | no       | Caption shown above the field, with a `*` when the property is required. Without it the field has no caption: the property name is not used.                                      |
| `disabled`              | boolean        | no       | `true` disables the field. Read-only mode disables every field regardless.                                                                                                        |
| `rule`                  | object         | no       | Conditional show/hide/enable/disable. JsonForms [rule shape](https://jsonforms.io/docs/uischema/rules/). See [Conditional fields](/guides/add-a-custom-node/#conditional-fields). |
| `errorIndicatorEnabled` | boolean        | no       | Default `true`. Set to `false` to suppress the per-field error icon.                                                                                                              |

`DynamicConditions`, `DecisionBranches` and `AiTools` ignore `label`.

Type-specific props are listed under each control below.

## `Text`

Single-line text input, bound to a `string` property.

| Prop          | Type   | Required | Notes             |
| ------------- | ------ | -------- | ----------------- |
| `placeholder` | string | no       | Empty-state hint. |

```ts
{ type: 'Text', scope: '#/properties/label', label: 'Title', placeholder: 'Node title' }
```

## `TextArea`

Multi-line text input, bound to a `string` property.

| Prop          | Type   | Required | Notes                                       |
| ------------- | ------ | -------- | ------------------------------------------- |
| `placeholder` | string | no       | Empty-state hint.                           |
| `minRows`     | number | no       | Minimum visible rows before scroll appears. |

```ts
{ type: 'TextArea', scope: '#/properties/description', label: 'Description', minRows: 3 }
```

## `Switch`

On/off toggle, bound to a `boolean` property.

```ts
{ type: 'Switch', scope: '#/properties/retryOnFailure', label: 'Retry on failure' }
```

## `Select`

Dropdown picker, bound to a `string` property. Options come from the property's `options` array in `schema.ts`:

```ts
// schema.ts
{
  method: {
    type: 'string',
    options: [
      { label: 'GET', value: 'GET' },
      { label: 'POST', value: 'POST' },
    ],
  },
}
```

```ts
// uischema.ts
{ type: 'Select', scope: '#/properties/method', label: 'Method' }
```

## `DatePicker`

Calendar picker, bound to a `type: 'string'` property. It stores the picked day as the string that `Date#toString()` returns in the browser's time zone, for example `'Thu Nov 12 2026 00:00:00 GMT+0100 (Central European Standard Time)'`. A `type: 'date'` property rejects that string.

For a date that other code reads, use [`VariableDynamic`](#variabledynamic) with `variableType: 'date'` instead: it stores `YYYY-MM-DD`.

```ts
{ type: 'DatePicker', scope: '#/properties/scheduledFor', label: 'Scheduled for' }
```

## `DynamicConditions`

Composer for an array of comparison rows — used in nodes that branch on upstream values. Each row is a [`DynamicCondition`](/api/forms/dynamiccondition/) with two operands, a `ComparisonOperator`, and a logical join (`'AND'` / `'OR'`).

The `x` and `y` operands accept literal strings or `{{nodes.<id>.<output>}}` placeholders that resolve against upstream node outputs at runtime.

The dialog offers operators by the type of the left operand.

**Since 4.1.** A saved condition whose operator does not fit that type, such as `contains` on a number, or that has no operator, opens with the operator marked and a message, and Confirm stays blocked until you pick one that fits. A variable whose type the editor cannot resolve, such as a `{{trigger.…}}` field, is not checked.

```ts
// schema.ts
{
  conditions: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        x: { type: 'string' },
        y: { type: 'string' },
        comparisonOperator: { type: 'string' },
        logicalOperator: { type: 'string' },
      },
    },
  },
}
```

```ts
// uischema.ts
{ type: 'DynamicConditions', scope: '#/properties/conditions' }
```

## `DecisionBranches`

Composer for an array of named branches - used by decision-style nodes. Each branch has its own label, source handle, and a list of [`DynamicCondition`](/api/forms/dynamiccondition/) rows. Renders one card per branch with a label field, an edit button that opens the conditions editor, and a remove button, plus a button that adds a branch.

```ts
{ type: 'DecisionBranches', scope: '#/properties/branches' }
```

## `AiTools`

Repeater control for the `tools` array on AI-agent nodes — each row is `{ id, sourceHandle, tool, description, apiKey }`. Surface specific to the demo's AI-agent node; only relevant if you ship a similarly-shaped node type.

```ts
{ type: 'AiTools', scope: '#/properties/tools' }
```

## `VariableText`

Single-line text input that **also accepts `{{nodes.<id>.<output>}}` placeholders**. Renders an inline picker that suggests upstream node outputs as the user types `{{`. Bound to a `string` property.

| Prop                 | Type             | Required | Notes                                                                                                                                                                                                                                                                                                        |
| -------------------- | ---------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `placeholder`        | string           | no       | Empty-state hint.                                                                                                                                                                                                                                                                                            |
| `variablesTypes`     | `VariableType[]` | no       | Variable types the picker offers. Default: every type except `object`, `array` and `boolean`; a property with `type: 'number'` in the schema defaults to `number` only.                                                                                                                                      |
| `spaceAfterVariable` | boolean          | no       | Whether a variable picked from the suggestions is followed by a space. Default: `true`. Set `false` when a reference must be followed directly by other text, as in `{{nodes.<id>.baseUrl}}/users`. The suggestions open where `{{` starts the field or follows a space. Values already saved do not change. |

```ts
{ type: 'VariableText', scope: '#/properties/url', label: 'URL', placeholder: 'https://...' }
{ type: 'VariableText', scope: '#/properties/deadline', variablesTypes: ['date', 'datetime'] }
{ type: 'VariableText', scope: '#/properties/path', spaceAfterVariable: false }
```

## `VariableTextArea`

Multi-line variant of `VariableText`. Same `{{...}}` placeholder behaviour.

| Prop                 | Type             | Required | Notes                                                                                    |
| -------------------- | ---------------- | -------- | ---------------------------------------------------------------------------------------- |
| `placeholder`        | string           | no       | Empty-state hint.                                                                        |
| `minRows`            | number           | no       | Rows the field shows before it scrolls. The field does not grow with its content.        |
| `variablesTypes`     | `VariableType[]` | no       | Variable types the picker offers, as in `VariableText`.                                  |
| `spaceAfterVariable` | boolean          | no       | Whether a picked variable is followed by a space, as in `VariableText`. Default: `true`. |

```ts
{ type: 'VariableTextArea', scope: '#/properties/messageBody', label: 'Message', minRows: 4 }
```

## `VariableDynamic`

Typed input that lets the user **either type a literal value or pick a single upstream variable**. A toggle button in the field switches between the two modes: the variable mode shows a select listing only upstream outputs compatible with `variableType`, the manual mode shows a widget picked from `variableType`:

| `variableType`         | Manual widget                                | Compatible upstream types                      | Saved value                                      |
| ---------------------- | -------------------------------------------- | ---------------------------------------------- | ------------------------------------------------ |
| `'string'`             | Text input that accepts `{{...}}` references | `string`, `number`, `date`, `datetime`, `time` | trimmed `string`, or `undefined` when empty      |
| `'number'`             | Text input with numeric validation           | `number`                                       | `number`, or `undefined` when not a valid number |
| `'boolean'`            | True / False select                          | `boolean`                                      | `boolean`, or `undefined` when unset             |
| `'date'`, `'datetime'` | Date picker (+ time for `datetime`)          | `date`, `datetime`                             | `YYYY-MM-DD` / `YYYY-MM-DDTHH:mm` `string`       |
| `'time'`               | `HH:mm` input                                | `time`, `datetime`                             | `HH:mm` `string`, or `undefined` when empty      |

Compatibility is deliberately wider than an exact type match. A `'string'` field accepts any primitive that can be rendered as text, so a number or a date output can be picked where text is expected; the reference is still stored as a `string` and the value resolves to its text form at execution. `'date'` and `'datetime'` accept each other, and `'time'` also accepts a `datetime` output. `'number'` and `'boolean'` accept only their own type.

For every type except `'string'`, the stored value is either a typed literal or exactly one variable reference: `{{nodes.<id>.<output>}}` for an upstream node output or `{{global.<id>}}` for a global variable. A `'string'` field also keeps text with references inside it, as `VariableText` does. The reference is always stored as a `string`, even when `variableType` is `'number'` or `'boolean'`. The variable toggle is hidden when no upstream output of a compatible type exists.

| Prop           | Type                                                                  | Required | Notes                                                                                                                                                 |
| -------------- | --------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `variableType` | `'string' \| 'number' \| 'boolean' \| 'date' \| 'datetime' \| 'time'` | yes      | Drives the manual widget, the value coercion on blur, and which upstream outputs are suggested (see the compatibility column above).                  |
| `placeholder`  | string                                                                | no       | Empty-state hint for the `string`, `number`, `date` and `time` widgets. A `string` field with compatible upstream outputs shows its own hint instead. |

```ts
// schema.ts
{
  retries: { type: 'number' },
  untilDate: { type: 'string' },
}
```

```ts
// uischema.ts
{ type: 'VariableDynamic', scope: '#/properties/retries', label: 'Retries', variableType: 'number' }
{ type: 'VariableDynamic', scope: '#/properties/untilDate', label: 'Until', variableType: 'date' }
```

## `MessageOnError`

Inline message that surfaces when a node-level validation error matches the `scope`. Renders nothing if there's no error on that property — useful for context-specific guidance ("A custom error message") next to the affected field.

| Prop   | Type   | Required | Notes                                                                                                 |
| ------ | ------ | -------- | ----------------------------------------------------------------------------------------------------- |
| `text` | string | no       | Override the auto-derived error text. If omitted, the message comes from the validation error itself. |

```ts
{
  type: 'MessageOnError',
  scope: '#/properties/customError',
  text: 'A custom error message.',
}
```

## See also

- [Form overview](/node-schemas/form-overview/) — overview that pairs the UI layer with the data-schema layer
- [Form layouts](/node-schemas/form-layouts/) — containers that group these controls into a layout
- [Add a custom node](/guides/add-a-custom-node/) — full walk-through of authoring `schema.ts` + `uischema.ts`
- [Custom JsonForms control](/guides/custom-jsonforms-control/) — how to add element types not on this page
- [`UISchema`](/api/types/uischema/), [`getScope`](/api/forms/getscope/) — auto-generated type reference

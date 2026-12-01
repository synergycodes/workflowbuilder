### Title: The Run toolbar looks like the editor header, with 6 px padding

### Proposed by: Ewa Zymeła

### Date: 01.12.2026

## Context

The toolbar that holds Run, Stop and Reset floats over the canvas. The design system's floating toolbar has a 4 px padding (`--wb-ds-space-50`), a 6 px gap, a 1 px `--wb-ds-ui-stroke-subtle` stroke, the small elevation shadow and an 8 px radius. The editor header and the two side panels around the canvas have no shadow, a 1 px `--wb-ds-ui-stroke-default` stroke and a 12 px radius. The designer compared 4, 6 and 8 px padding, and the toolbar with and without shadow and stroke, on screenshots of the running app.

## Decision

The Run toolbar uses the editor header's surface (`--wb-sdk-app-bar-background`, `--wb-sdk-app-bar-border-color`, `--wb-sdk-app-bar-border-radius`): no shadow, the same stroke and radius as the header and the side panels. Inside it, the padding is 6 px (`--wb-ds-space-75`) and the gap 4 px (`--wb-ds-space-50`).

## Alternative Options Considered

- **The design system's floating toolbar** (shadow, subtle stroke, 8 px radius, 4 px padding). Built and compared; the designer chose the look of the header and the side panels, so the elements around the canvas share one style.
- **Shadow without a stroke, 6 px padding.** Built and compared; not chosen for the same reason.
- **4 or 8 px padding.** Compared on screenshots; the designer chose 6 px.

## Consequences

- The Run toolbar follows the header: a change to `--wb-sdk-app-bar-*` restyles both.
- It differs from the design system's floating toolbar until the design system decides which of the two looks floating controls over the canvas should have.
- In Light the stroke has the canvas colour, so the toolbar's edge comes from the fill difference alone (1.15:1, measured on 01.12.2026), the same as the header and the side panels.

## Status

Accepted.

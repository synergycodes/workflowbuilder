import { type Locator, expect, test } from '@playwright/test';
import path from 'node:path';

import {
  canvasNode,
  decisionField,
  executionLog,
  logRow,
  pickTemplate,
  propertiesPanel,
  runButton,
  runStatus,
} from '../src/studio';
import { CAMERA_FPS, type Rect, type Viewport, flowRect, framing, moveCamera, toScreen } from './camera';
import { type Point, glidingMouse, showCursor } from './cursor';
import { startRecording } from './recorder';

// Review, not Human decision: only the Review preset has the Escalated output the template's escalation path needs.
const PALETTE_ITEM = 'Review';
const CORRECTED_AMOUNT = '39';
const DEADLINE = '5m';
// The README GIF is dark; `DEMO_THEME=light` records a light one.
const THEME = process.env['DEMO_THEME'] ?? 'dark';
if (THEME !== 'dark' && THEME !== 'light') throw new Error(`DEMO_THEME must be dark or light, not ${THEME}.`);
const OUTPUT = path.resolve(import.meta.dirname, `../test-results/demo/${THEME}`);
// shortcut: page areas measured at 1280x720 (right of the palette, below Run, left of the open properties panel);
// remeasure on layout changes.
const BESIDE_PANEL: Rect = { x: 360, y: 150, width: 560, height: 500 };
const FULL_WIDTH: Rect = { x: 360, y: 150, width: 890, height: 540 };
const CAMERA_MS = 450;
const PAN_MS = 650;
// The SDK's fit view animation (FIT_VIEW_DURATION_TIME) plus a margin.
const FIT_MS = 900;
// How long the effect of a key action stays on screen before the pointer moves on.
const ACTION_MS = 600;
// How long a step stays running on screen before the wait for its result is cut.
const RUNNING_MS = 1000;

const handle = (from: Locator, id: string) => from.locator(`.react-flow__handle[data-handleid="${id}"]`);

test('README GIF: a Review step added to Refund Review, a run that waits, a corrected amount approved', async ({
  page,
}) => {
  // The SDK takes its theme from this key only, not from prefers-color-scheme.
  await page.addInitScript((theme) => {
    localStorage.setItem('ai-studio:disclaimer-acknowledged-v2', 'true');
    localStorage.setItem('wb-theme', theme);
  }, THEME);
  await showCursor(page);
  await page.goto('/');
  const mouse = glidingMouse(page);
  const beat = (ms: number) => page.waitForTimeout(ms);
  const panel = propertiesPanel(page);
  const node = (id: string) => canvasNode(page, id);
  // Deselecting collapses the properties panel; the canvas just above a node is empty.
  const clickAbove = async (target: Locator) => {
    const box = (await target.boundingBox())!;
    await mouse.moveTo({ x: box.x + box.width / 2, y: box.y - 50 });
    await page.mouse.down();
    await page.mouse.up();
    // A camera move during the collapse animation stutters.
    const panelHandle = await panel.elementHandle();
    await panelHandle?.waitForElementState('stable');
  };

  // Off camera: the template without its review step, so the gap is visible.
  await pickTemplate(page, 'Refund Review');
  const review = node('review-1');
  const reviewHandle = await review.elementHandle();
  await reviewHandle?.waitForElementState('stable');
  const gap = await flowRect(page, review);
  await review.click();
  await page.keyboard.press('Delete');
  const confirm = page.getByRole('dialog', { name: 'Delete Selection?' });
  if (await confirm.isVisible()) await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(confirm).toBeHidden();
  await expect(review).toHaveCount(0);
  // Where the last frame leaves the pointer, off any node, so the GIF loops without a jump.
  await mouse.moveTo({ x: 800, y: 600 });
  // Closing the template dialog returns focus to its button, which would show a focus ring in the first frame.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  // The first frame is the fit Reset ends on, so the GIF loops without a jump.
  await page.keyboard.press('Shift+Digit1');
  await beat(FIT_MS);
  const [draft, send, escalate, rejected, expired] = await Promise.all(
    ['draft-1', 'send-1', 'escalate-1', 'rejected-1', 'expired-1'].map((id) => flowRect(page, node(id))),
  );

  const recording = await startRecording(page, OUTPUT);
  // Captured frame by frame: the live screencast drops frames while the whole canvas repaints.
  const camera = async (to: Viewport, ms: number) => {
    recording.cutStart();
    await moveCamera(page, to, ms, () => recording.capture(1 / CAMERA_FPS));
    recording.cutEnd();
  };
  const frame = async (rects: Rect[], area: Rect, ms = CAMERA_MS) => camera(await framing(page, rects, area), ms);
  // Drags too: a stall in the page would otherwise freeze the cursor mid-glide and then jump it.
  const drag = async (from: Point, to: Point) => {
    recording.cutStart();
    await mouse.drag(from, to, () => recording.capture(1 / CAMERA_FPS));
    recording.cutEnd();
  };
  await beat(250);

  // 1. Close in on the gap and drag the step into it. A dropped node lands with its top-left corner at the cursor.
  await frame([draft!, gap], BESIDE_PANEL);
  const nodeIds = () =>
    page.locator('.react-flow__node').evaluateAll((nodes) => nodes.map((each) => (each as HTMLElement).dataset['id']));
  const before = await nodeIds();
  const item = page.locator('[draggable="true"]').filter({ has: page.getByText(PALETTE_ITEM, { exact: true }) });
  await drag(await mouse.centerOf(item), await toScreen(page, gap));
  await expect.poll(nodeIds).toHaveLength(before.length + 1);
  await beat(ACTION_MS);
  const after = await nodeIds();
  const addedId = after.find((id) => id !== undefined && !before.includes(id))!;
  const added = node(addedId);

  // 2. Give it a deadline while the panel still fits the field: the step draws its Expired output.
  const expiresAfter = panel.getByLabel('Expires after');
  await mouse.click(expiresAfter);
  await page.keyboard.type(DEADLINE, { delay: 120 });
  // The field is written on blur; a click elsewhere would select something.
  await expiresAfter.blur();
  await expect(handle(added, 'source:inner:expired')).toBeVisible();
  await beat(ACTION_MS);

  // 3. Connect the draft in: the step now offers the draft's fields, and the decider may correct the amount.
  const wire = async (from: Locator, port: string, to: Locator) => {
    const [start, end] = await Promise.all([mouse.centerOf(handle(from, port)), mouse.centerOf(handle(to, 'target'))]);
    await drag(start, end);
    await beat(ACTION_MS);
  };
  await wire(node('draft-1'), 'source', added);
  const amountMode = panel.locator('[data-output-field="refundAmount"]').getByRole('combobox');
  await mouse.click(amountMode);
  await mouse.click(page.getByRole('option', { name: 'Editable', exact: true }));
  await beat(800);

  // 4. Wire the three outcomes and Expired with the panel out of the way.
  await clickAbove(added);
  // Mostly a pan, which reads as a jump at 12 fps unless it is slower than a zoom.
  await frame([gap, send!, escalate!, rejected!, expired!], FULL_WIDTH, PAN_MS);
  await beat(300);
  await wire(added, 'source:inner:approved', node('send-1'));
  await wire(added, 'source:inner:escalated', node('escalate-1'));
  await wire(added, 'source:inner:rejected', node('rejected-1'));
  await wire(added, 'source:inner:expired', node('expired-1'));

  // 5. Run. Waits for the backend and the model are cut; each new state stays on screen briefly.
  const step = async (state: Locator, hold: number) => {
    recording.cutStart();
    await expect(state).toBeVisible();
    recording.cutEnd();
    await beat(hold);
  };
  // Run collapses the panels and fits the whole diagram on its own, once the backend has started the run.
  await mouse.click(runButton(page));
  recording.cutStart();
  await expect(page.getByRole('button', { name: 'Open palette' })).toBeVisible();
  recording.cutEnd();
  await recording.follow(FIT_MS);
  await beat(500);
  // The pointer goes to each node before its state is shown, so cause and effect stay in one place.
  const pointAt = async (target: Locator) => {
    const box = (await target.boundingBox())!;
    await mouse.moveTo({ x: box.x + box.width / 2, y: box.y + box.height + 12 });
  };
  await pointAt(node('trigger-1'));
  await step(logRow(page, 'trigger-1', 'Completed'), 800);
  await pointAt(node('draft-1'));
  await step(logRow(page, 'draft-1', 'Started'), RUNNING_MS);
  // The notice steps aside while the waiting node is selected, which is why the step was deselected.
  const decide = page.getByRole('button', { name: 'Decide', exact: true });
  await step(decide, 0);
  await pointAt(added);
  await beat(1000);

  // 6. Open the decision from the notice, correct the amount, approve.
  await mouse.click(decide);
  const amount = decisionField(panel.getByRole('group', { name: 'Decision' }), 'Refund amount');
  await mouse.click(amount);
  await amount.selectText();
  await page.keyboard.type(CORRECTED_AMOUNT, { delay: 120 });
  await beat(700);
  await mouse.click(panel.getByRole('button', { name: 'Approve', exact: true }));
  // Deselecting while the run still reports the wait would bring the Decide notice back.
  await step(logRow(page, addedId, 'Completed'), 800);

  // 7. Follow the run to the result on the diagram the run fitted.
  await clickAbove(node('draft-1'));
  // Opening the decision scrolled the log to the step's row, so it stopped following new rows; at the bottom it follows
  // again and ends on the result.
  await executionLog(page).evaluate((log) => {
    // The scrolling list that holds the rows; a row's output box scrolls too, so it is found from a row upwards.
    let body = log.querySelector('[data-node-id]')?.parentElement;
    while (body && !['auto', 'scroll'].includes(getComputedStyle(body).overflowY)) body = body.parentElement;
    body?.scrollTo({ top: body.scrollHeight });
  });
  await beat(300);
  await pointAt(node('send-1'));
  await step(logRow(page, 'send-1', 'Started'), RUNNING_MS);
  await step(logRow(page, 'send-1', 'Completed'), 800);
  await pointAt(node('done-1'));
  await step(logRow(page, 'done-1', 'Completed'), 800);
  await pointAt(node('delay-1'));
  await step(logRow(page, 'delay-1', /^Waiting until/), RUNNING_MS);
  await pointAt(node('follow-up-1'));
  await step(logRow(page, 'follow-up-1', 'Started'), RUNNING_MS);
  await pointAt(node('follow-up-view-1'));
  recording.cutStart();
  await expect(runStatus(page)).toHaveText('Completed');
  recording.cutEnd();
  await beat(1200);

  // 8. Reset clears the run, brings the palette back and fits again, so the last frame leads back into the first one.
  await mouse.click(page.getByRole('button', { name: 'Reset', exact: true }));
  // Away from the button, so its tooltip does not stay in the last frame.
  await mouse.moveTo({ x: 800, y: 600 });
  await recording.follow(FIT_MS);

  const { seconds, megabytes, gif } = await recording.stop();
  console.log(`${gif}: ${seconds.toFixed(1)} s, ${megabytes.toFixed(2)} MB (target 12-14 s, under 5 MB)`);
});

import { expect, test, type Locator, type Page } from '@playwright/test';

const scene = (page: Page) => page.evaluate(() => (window as any).__drawingFixture.inspect());
const artwork = async (page: Page) => (await scene(page)).shapes.filter((shape: any) => shape.id.startsWith('shape:corel-')).sort((a: any, b: any) => a.id.localeCompare(b.id));
const screenPoint = (page: Page, point: { x: number; y: number }) => page.evaluate(point => (window as any).__drawingFixture.pagePoint(point), point);
async function center(locator: Locator) {
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error('Missing drawing control');
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}
async function pick(page: Page) {
  // This point stays outside the Order form, which begins at page x=24.
  const point = await page.evaluate(() => (window as any).__drawingFixture.point('shape:corel-a', .05, .2));
  await page.mouse.click(point.x, point.y);
  await expect.poll(async () => (await scene(page)).selected).toEqual(['shape:corel-a']);
}
async function load(page: Page, mode: string) {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`/drawing-workspace.html?mode=${mode}&corel-editing=1`);
  await page.getByTestId('drawing-tool-select').waitFor();
  await page.getByRole('button', { name: 'Load Corel editing example', exact: true }).click();
}

for (const mode of ['idea', 'order']) {
  test(`${mode} Pick bar preserves physical stock and applies custom keyboard nudge distances`, async ({ page }) => {
    await load(page, mode);
    const bar = page.getByTestId('drawing-pick-page');
    await bar.getByRole('combobox', { name: 'Size preset' }).selectOption('A4');
    await bar.getByRole('combobox', { name: 'Drawing unit' }).selectOption('cm');
    await expect(bar.getByRole('spinbutton', { name: 'Page width (cm)' })).toHaveValue('21');
    const height = bar.getByRole('spinbutton', { name: 'Page height (cm)' });
    await height.fill('30.5');
    await height.press('Enter');
    await expect.poll(async () => (await scene(page)).page.meta.omsPageSize).toEqual({ widthMm: 210, heightMm: 305 });
    const step = bar.getByRole('spinbutton', { name: 'Nudge distance (cm)' });
    await expect(step).toHaveValue('0.1');
    await step.fill('0.254');
    await step.press('Enter');
    await page.getByTestId('drawing-cad-toggle').click();
    const panel = page.getByTestId('drawing-cad-panel');
    await panel.getByTestId('drawing-cad-task').selectOption('document');
    await panel.getByRole('spinbutton', { name: 'Super nudge (×)' }).fill('4');
    await panel.getByRole('spinbutton', { name: 'Micro nudge (÷)' }).fill('5');
    await panel.getByTestId('drawing-cad-apply').click();
    await expect.poll(async () => (await scene(page)).page.meta.omsCad.microNudge).toBe(5);
    await page.getByTestId('drawing-cad-toggle').click();
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    await pick(page);
    const originalX = (await artwork(page))[0].x;
    await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(async () => (await artwork(page))[0].x).toBeCloseTo(originalX + 38.4, 5);
    await page.keyboard.press('Control+ArrowLeft');
    await expect.poll(async () => (await artwork(page))[0].x).toBeCloseTo(originalX + 38.4 - 1.92, 5);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Toggle read only' }).click();
    await expect(bar.getByRole('combobox', { name: 'Drawing unit' })).toBeDisabled();
    await expect(bar.getByRole('spinbutton', { name: 'Nudge distance (cm)' })).toBeDisabled();
  });

  test(`${mode} right-click during a Pick drag leaves one snapped copy and supports Undo`, async ({ page }) => {
    await load(page, mode);
    await page.evaluate(() => { const fixture = (window as any).__drawingFixture; fixture.emptyArea(); fixture.pickMoveSample(); });
    const before = await scene(page), original = before.shapes.find((shape: any) => shape.id === 'shape:pick-source');
    const corner = await screenPoint(page, original);
    const target = before.shapes.find((shape: any) => shape.id === 'shape:pick-target');
    const drop = await screenPoint(page, target);
    await page.mouse.move(corner.x, corner.y); await page.mouse.down();
    await page.mouse.move(corner.x + 40, corner.y + 19, { steps: 5 });
    if (mode === 'order') {
      await page.keyboard.down('Alt');
      await expect.poll(async () => (await scene(page)).shapes.length).toBe(before.shapes.length + 1);
    }
    await page.mouse.down({ button: 'right' });
    if (mode === 'order') await page.keyboard.up('Alt');
    await expect.poll(async () => (await scene(page)).shapes.length).toBe(before.shapes.length + 1);
    await page.mouse.move(drop.x + 2, drop.y + 2, { steps: 8 });
    await page.waitForTimeout(200);
    await page.mouse.move(drop.x + 1, drop.y + 1);
    const first = mode === 'idea' ? 'left' : 'right';
    await page.mouse.up({ button: first });
    await page.mouse.up({ button: first === 'left' ? 'right' : 'left' });
    const after = await scene(page);
    expect(after.shapes.find((shape: any) => shape.id === original.id)).toEqual(original);
    const copy = after.shapes.find((shape: any) => !before.shapes.some((old: any) => old.id === shape.id));
    expect(after.selected).toEqual([copy.id]);
    expect(copy.x).toBeCloseTo(target.x, 5); expect(copy.y).toBeCloseTo(target.y, 5);
    expect(copy.props).toEqual(original.props);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes.length).toBe(before.shapes.length);
    expect((await scene(page)).shapes.find((shape: any) => shape.id === original.id)).toEqual(original);
  });

  test(`${mode} Pick selects hollow artwork and cycles the stack under the pointer`, async ({ page }) => {
    await load(page, mode);
    const point = await page.evaluate(() => {
      const fixture = (window as any).__drawingFixture;
      fixture.emptyArea();
      return fixture.pickStack();
    });
    const selected = async () => (await scene(page)).selected.sort();
    await page.mouse.click(point.x, point.y);
    await expect.poll(selected).toEqual(['shape:pick-front']);
    await page.keyboard.down('Alt');
    await page.mouse.click(point.x, point.y);
    await expect.poll(selected).toEqual(['shape:pick-middle']);
    await page.mouse.click(point.x, point.y);
    await expect.poll(selected).toEqual(['shape:pick-back']);
    await page.mouse.click(point.x, point.y);
    await expect.poll(selected).toEqual(['shape:pick-front']);
    await page.keyboard.down('Shift');
    await page.mouse.click(point.x, point.y);
    await expect.poll(selected).toEqual(['shape:pick-front', 'shape:pick-middle']);
    await page.keyboard.up('Shift');
    await page.keyboard.up('Alt');
  });

  test(`${mode} dragging a geometry corner moves the whole object while the outer square scales it`, async ({ page }) => {
    await load(page, mode);
    await page.evaluate(() => { const fixture = (window as any).__drawingFixture; fixture.emptyArea(); fixture.pickMoveSample(); });
    const source = () => page.evaluate(() => (window as any).__drawingFixture.bounds('shape:pick-source'));
    const target = await page.evaluate(() => (window as any).__drawingFixture.bounds('shape:pick-target'));
    const before = await source(), corner = await screenPoint(page, before), goal = await screenPoint(page, target);
    await expect(page.locator('[data-drawing-pick-size]')).toHaveCount(8);
    await page.mouse.move(corner.x, corner.y); await page.mouse.down();
    await page.mouse.move(goal.x + 2, goal.y + 2, { steps: 8 });
    await page.waitForTimeout(200);
    await page.mouse.move(goal.x - 1, goal.y - 1);
    await page.mouse.up();
    await expect.poll(source).toEqual({ x: target.x, y: target.y, w: before.w, h: before.h });
    await page.getByTestId('drawing-undo').click();
    await expect.poll(source).toEqual(before);

    const square = await center(page.locator('[data-drawing-pick-size="bottom_right"]'));
    await page.mouse.move(square.x, square.y); await page.mouse.down();
    await page.mouse.move(square.x + 60, square.y + 10, { steps: 8 }); await page.mouse.up();
    const scaled = await source();
    expect(scaled.w).toBeGreaterThan(before.w);
    expect(scaled.w / scaled.h).toBeCloseTo(before.w / before.h, 5);
    expect(scaled.x).toBeCloseTo(before.x, 5); expect(scaled.y).toBeCloseTo(before.y, 5);
    await page.getByTestId('drawing-undo').click(); await expect.poll(source).toEqual(before);
  });

  test(`${mode} ordinary repeated Pick clicks switch handles without editing artwork`, async ({ page }) => {
    await load(page, mode);
    const before = await artwork(page);
    await pick(page);
    await expect(page.getByTestId('drawing-skew-mode')).toHaveAttribute('aria-pressed', 'false');
    // A deliberate ordinary repeat, outside the native double-click interval.
    await page.waitForTimeout((await scene(page)).doubleClickDurationMs + 40);
    await pick(page);
    await expect(page.getByTestId('drawing-skew-mode')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('drawing-skew-handle-top')).toBeVisible();
    await expect(page.getByTestId('drawing-rotation-pivot')).toBeVisible();
    await pick(page);
    await expect(page.getByTestId('drawing-skew-mode')).toHaveAttribute('aria-pressed', 'false');
    expect(await artwork(page)).toEqual(before);
  });

  test(`${mode} rotation center snaps to another shape and releases the target while Q is held`, async ({ page }) => {
    await load(page, mode);
    await page.evaluate(() => { const fixture = (window as any).__drawingFixture; fixture.emptyArea(); fixture.pickMoveSample(); });
    await page.getByTestId('drawing-skew-mode').click();
    const handle = page.getByTestId('drawing-rotation-pivot');
    const start = await center(handle), before = await scene(page);
    const original = before.shapes.find((shape: any) => shape.id === 'shape:pick-source');
    const target = before.shapes.find((shape: any) => shape.id === 'shape:pick-target');
    const end = await screenPoint(page, target);
    const x = async () => Number(await handle.getAttribute('data-page-x'));
    await page.mouse.move(start.x, start.y); await page.mouse.down();
    await page.mouse.move(end.x + 3, end.y + 2, { steps: 8 });
    await expect.poll(x).toBeCloseTo(target.x, 5);
    await page.keyboard.down('q');
    await expect.poll(x).toBeGreaterThan(target.x + .1);
    await page.keyboard.up('q');
    await expect.poll(x).toBeCloseTo(target.x, 5);
    await page.mouse.up();
    await expect(handle).toHaveAttribute('data-custom', 'true');
    expect(Number(await handle.getAttribute('data-page-y'))).toBeCloseTo(target.y, 5);
    expect((await scene(page)).shapes.find((shape: any) => shape.id === original.id)).toEqual(original);
  });

  test(`${mode} Ctrl constrains a default-center corner rotation during preview and drop`, async ({ page }) => {
    await load(page, mode);
    await page.evaluate(() => { const fixture = (window as any).__drawingFixture; fixture.emptyArea(); fixture.pickMoveSample(); });
    await page.getByTestId('drawing-skew-mode').click();
    const pivot = await center(page.getByTestId('drawing-rotation-pivot'));
    const corner = await center(page.locator('[data-drawing-rotate-corner="top_right_rotate"]'));
    const angle = 21 * Math.PI / 180, dx = corner.x - pivot.x, dy = corner.y - pivot.y;
    const end = { x: pivot.x + dx * Math.cos(angle) - dy * Math.sin(angle), y: pivot.y + dx * Math.sin(angle) + dy * Math.cos(angle) };
    const rotation = async () => (await scene(page)).shapes.find((s: any) => s.id === 'shape:pick-source').rotation * 180 / Math.PI;
    await page.mouse.move(corner.x, corner.y); await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 6 });
    await expect.poll(rotation).toBeGreaterThan(18);
    await page.keyboard.down('Control'); await expect.poll(rotation).toBeCloseTo(15, 5);
    await page.keyboard.up('Control'); await expect.poll(rotation).toBeGreaterThan(18);
    await page.keyboard.down('Control'); await page.mouse.up(); await page.keyboard.up('Control');
    await expect.poll(rotation).toBeCloseTo(15, 5);
    await page.getByTestId('drawing-undo').click(); await expect.poll(rotation).toBeCloseTo(0, 5);
  });

  test(`${mode} moved rotation center previews a quarter turn with one undo`, async ({ page }) => {
    await load(page, mode); await pick(page);
    await page.getByTestId('drawing-skew-mode').click();
    const before = await artwork(page), handle = page.getByTestId('drawing-rotation-pivot');
    const initial = await center(handle), target = { x: initial.x - 90, y: initial.y - 65 };
    await page.mouse.move(initial.x, initial.y); await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 8 });
    expect(await artwork(page)).toEqual(before);
    await page.mouse.up();
    await expect(handle).toHaveAttribute('data-custom', 'true');
    const pivot = { x: Number(await handle.getAttribute('data-page-x')), y: Number(await handle.getAttribute('data-page-y')) };
    const pivotScreen = await screenPoint(page, pivot);
    const corner = await center(page.locator('[data-drawing-rotate-corner="top_right_rotate"]'));
    const end = { x: pivotScreen.x - (corner.y - pivotScreen.y), y: pivotScreen.y + (corner.x - pivotScreen.x) };
    await page.mouse.move(corner.x, corner.y); await page.mouse.down();
    await page.keyboard.down('Control');
    await page.mouse.move(end.x, end.y, { steps: 8 });
    await expect(page.getByTestId('drawing-pivot-rotation-preview')).toBeVisible();
    expect(await artwork(page)).toEqual(before);
    await page.mouse.up(); await page.keyboard.up('Control');
    const after = await artwork(page);
    expect(after[0].x).toBeCloseTo(pivot.x + pivot.y, 5);
    expect(after[0].y).toBeCloseTo(pivot.y - pivot.x, 5);
    expect(after[0].rotation).toBeCloseTo(Math.PI / 2, 6);
    expect(after[0].props).toEqual(before[0].props);
    expect(after[0].meta).toEqual(before[0].meta);
    expect(after.slice(1)).toEqual(before.slice(1));
    await page.getByTestId('drawing-undo').click();
    expect(await artwork(page)).toEqual(before);
    await handle.dblclick();
    await expect(handle).toHaveAttribute('data-custom', 'false');
  });

  test(`${mode} ordinary Pick dragging snaps an edge to a guideline and reloads`, async ({ page }) => {
    await load(page, mode); await pick(page);
    await page.getByTestId('drawing-guides-toggle').click();
    await page.getByTestId('drawing-guide-add-axis').selectOption('x');
    await page.getByTestId('drawing-guide-add-position').fill('80');
    await page.getByTestId('drawing-guide-add').click();
    const guide = (await scene(page)).page.meta.omsGuides.guides[0];
    await page.getByTestId('drawing-standard-snap').click();
    await page.getByRole('menuitem', { name: 'Snap options…' }).click();
    await page.getByTestId('drawing-snap-master').check();
    await page.getByTestId('drawing-snap-guidelines').check();
    await page.getByTestId('drawing-snap-toggle').click();
    const before = await artwork(page);
    const bounds = await page.evaluate(() => (window as any).__drawingFixture.bounds('shape:corel-a'));
    const startPage = { x: bounds.x + bounds.w * .05, y: bounds.y + bounds.h * .2 };
    const start = await screenPoint(page, startPage);
    const exact = await screenPoint(page, { x: startPage.x + guide.position - bounds.x - bounds.w, y: startPage.y });
    await page.mouse.move(start.x, start.y); await page.mouse.down();
    await page.mouse.move(exact.x + 3, exact.y, { steps: 12 });
    // Native snapping is deliberately suspended during fast pointer movement.
    await page.waitForTimeout(200);
    await page.mouse.move(exact.x + 4, exact.y);
    await expect(page.locator('[data-testid="drawing-pick-guide-snap"][data-guide-axis="x"]')).toHaveCount(1);
    await page.mouse.up();
    const moved = await page.evaluate(() => (window as any).__drawingFixture.bounds('shape:corel-a'));
    expect(moved.x + moved.w).toBeCloseTo(guide.position, 5);
    expect(moved.y).toBeCloseTo(bounds.y, 5);
    const after = await artwork(page);
    expect(after.slice(1)).toEqual(before.slice(1));
    await page.getByTestId('drawing-undo').click();
    expect(await artwork(page)).toEqual(before);
    await page.getByTestId('drawing-redo').click();
    expect(await artwork(page)).toEqual(after);
    await page.getByRole('button', { name: 'Reload saved drawing', exact: true }).click();
    expect(await artwork(page)).toEqual(after);
  });
}

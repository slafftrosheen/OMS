import { expect, test, type Locator, type Page } from '@playwright/test';

const scene = (page: Page) => page.evaluate(() => (window as any).__drawingFixture.inspect());
const guides = async (page: Page) => (await scene(page)).page.meta.omsGuides?.guides ?? [];
const artwork = async (page: Page) => (await scene(page)).shapes.filter((shape: any) => shape.id.startsWith('shape:corel-')).sort((a: any, b: any) => a.id.localeCompare(b.id));
async function center(locator: Locator) {
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error('The drawing control has no visible bounds');
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}
async function pick(page: Page, id = 'shape:corel-a') {
  // Order forms begin at page x=24 and own native input hits. Use the filled
  // left strip of Letter A (x=8), outside the form underneath its artwork.
  const point = await page.evaluate(id => (window as any).__drawingFixture.point(id, .05, .2), id);
  await page.mouse.click(point.x, point.y);
  await expect.poll(async () => (await scene(page)).selected).toEqual([id]);
}
async function load(page: Page, mode: string) {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`/drawing-workspace.html?mode=${mode}&corel-editing=1`);
  await page.getByTestId('drawing-tool-select').waitFor();
  await page.getByRole('button', { name: 'Load Corel editing example', exact: true }).click();
  await expect.poll(async () => (await artwork(page)).length).toBe(3);
}

for (const mode of ['idea', 'order']) {
  test(`${mode} reports selected perimeter with holes and updates through resize, zoom and undo`, async ({ page }) => {
    await load(page, mode);
    const status = page.getByTestId('drawing-status-length');
    await expect(status).toHaveCount(0);
    await pick(page);
    // 160 × 100 outer contour and a 50 × 30 counter: 680 canvas units.
    await expect(status).toContainText('Perimeter 179.92 mm');
    const pickBar = page.getByTestId('drawing-pick-selection');
    const proportional = pickBar.getByTestId('drawing-cad-proportional');
    if (await proportional.getAttribute('aria-pressed') !== 'true') await proportional.click();
    const width = pickBar.getByRole('spinbutton', { name: 'Width (mm)' });
    await width.fill(String(320 * 25.4 / 96));
    await width.press('Enter');
    await expect(status).toContainText('Perimeter 359.83 mm');
    await page.evaluate(() => (window as any).__drawingFixture.viewAt({ x: 80, y: 50 }, .25));
    await expect(status).toContainText('359.83 mm');
    await page.getByTestId('drawing-undo').click();
    await expect(status).toContainText('Perimeter 179.92 mm');
    await page.getByTestId('drawing-cad-toggle').click();
    await page.getByTestId('drawing-cad-task').selectOption('document');
    const documentPanel = page.getByTestId('drawing-cad-panel');
    await documentPanel.getByRole('combobox', { name: 'Drawing unit', exact: true }).selectOption('in');
    await documentPanel.getByLabel('Drawing scale 1 :', { exact: true }).fill('2');
    await page.getByTestId('drawing-cad-apply').click();
    await expect(status).toContainText('Perimeter 14.17 in');
    await page.getByRole('button', { name: 'Toggle read only' }).click();
    await expect(status).toBeEnabled();
    await page.getByLabel('Workspace width').selectOption({ label: '390 px' });
    await expect(status).toBeVisible();
  });

  test(`${mode} keeps selected open path length separate from closed perimeter`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}&text`);
    await page.getByTestId('drawing-tool-select').waitFor();
    await page.getByRole('button', { name: 'Load snapping example' }).click();
    await expect.poll(async () => (await scene(page)).shapes.some((shape: any) => shape.id === 'shape:snap-panel')).toBe(true);
    const status = page.getByTestId('drawing-status-length');
    const point = (x: number, y: number) => page.evaluate(p => (window as any).__drawingFixture.pagePoint(p), { x, y });
    const line = await point(10, 200), panel = await point(10, 0);
    await page.mouse.click(line.x, line.y);
    await expect(status).toHaveText('Open path length 63.50 mm');
    await page.keyboard.down('Shift');
    await page.mouse.click(panel.x, panel.y);
    await page.keyboard.up('Shift');
    await expect(status).toContainText('Perimeter 190.50 mm');
    await expect(status).toContainText('Open path length 63.50 mm');
    await expect(status).toHaveAccessibleName(/Total path length 254.00 mm/);
  });

  test(`${mode} places horizontal and vertical dimensions with the Dimension flyout`, async ({ page }) => {
    await load(page, mode);
    await page.evaluate(() => (window as any).__drawingFixture.emptyArea());
    for (const axis of ['horizontal', 'vertical']) {
      await page.getByTestId('drawing-tools-dimension').click();
      await page.getByTestId(`drawing-flyout-cad-dimension-${axis}`).click();
      const bounds = await page.locator('.tl-canvas').boundingBox();
      if (!bounds) throw new Error('Missing canvas');
      const x = Math.round(bounds.x + bounds.width * .2), y = Math.round(bounds.y + bounds.height * .3);
      const start = await page.evaluate(p => (window as any).__drawingFixture.screenPoint(p), { x, y });
      const end = await page.evaluate(p => (window as any).__drawingFixture.screenPoint(p), { x: x + 100, y: y + 65 });
      await page.mouse.click(x, y); await page.mouse.click(x + 100, y + 65);
      await page.mouse.move(x + 30, y + 110); await page.mouse.click(x + 30, y + 110);
      const selected = (await scene(page)).shapes.find((shape: any) => shape.type === 'cad-dimension' && shape.props.linearAxis === axis);
      expect(selected?.props.endX).toBeCloseTo(end.x - start.x);
      expect(selected?.props.endY).toBeCloseTo(end.y - start.y);
      const settings = (await scene(page)).page.meta.omsCad;
      const value = (axis === 'horizontal' ? end.x - start.x : end.y - start.y) * (25.4 / 96) * settings.scale;
      const label = page.locator(`[data-dimension-state="free"][data-linear-dimension="${axis}"] text`);
      await expect(label).toHaveText(`${value.toFixed(settings.precision)} mm`);
      await page.getByTestId('drawing-undo').click();
      await expect.poll(async () => (await scene(page)).shapes.some((shape: any) => shape.id === selected.id)).toBe(false);
    }
  });

  test(`${mode} creates a two-point guideline through the toolbox and cancels from the guide docker`, async ({ page }) => {
    await load(page, mode);
    const before = await artwork(page);
    await page.evaluate(() => (window as any).__drawingFixture.emptyArea());
    const bounds = await page.locator('.tl-canvas').boundingBox();
    if (!bounds) throw new Error('Missing canvas');
    const first = { x: Math.round(bounds.x + bounds.width * .3), y: Math.round(bounds.y + bounds.height * .3) };
    const last = { x: first.x + 150, y: first.y + 100 };
    const pivot = await page.evaluate(p => (window as any).__drawingFixture.screenPoint(p), first);
    await page.getByTestId('drawing-tools-dimension').click();
    await page.getByTestId('drawing-flyout-cad-guide-two').click();
    await page.mouse.click(first.x, first.y);
    await page.mouse.move(last.x, last.y);
    await expect(page.getByTestId('two-point-guide-preview').locator('line')).toHaveCount(1);
    await expect(page.getByTestId('two-point-guide-angle')).toContainText('326');
    expect(await guides(page)).toHaveLength(0);
    await page.mouse.click(last.x, last.y);
    await expect.poll(() => guides(page)).toHaveLength(1);
    const [guide] = await guides(page);
    expect(guide.pivot.x).toBeCloseTo(pivot.x, 5);
    expect(guide.pivot.y).toBeCloseTo(pivot.y, 5);
    expect(guide.angle).toBeCloseTo(360 - Math.atan2(100, 150) * 180 / Math.PI, 4);
    expect(await artwork(page)).toEqual(before);
    await page.getByTestId('drawing-undo').click();
    expect(await guides(page)).toHaveLength(0);
    await page.getByTestId('drawing-guides-toggle').click();
    await page.getByTestId('drawing-guide-draw-two').click();
    await page.mouse.click(first.x, first.y);
    await page.mouse.move(last.x, last.y);
    await expect(page.getByTestId('two-point-guide-preview')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('two-point-guide-preview')).toHaveCount(0);
    expect(await guides(page)).toHaveLength(0);
  });

  test(`${mode} places parallel and perpendicular guides through a picked point`, async ({ page }) => {
    await load(page, mode);
    const before = await artwork(page);
    await page.evaluate(() => (window as any).__drawingFixture.emptyArea());
    await page.getByTestId('drawing-guides-toggle').click();
    await page.getByTestId('drawing-guide-add-axis').selectOption('angle');
    await page.getByTestId('drawing-guide-add-angle').fill('35');
    await page.getByTestId('drawing-guide-add').click();
    await page.getByTestId('drawing-guide-locked').check();
    const [source] = await guides(page);
    const bounds = await page.locator('.tl-canvas').boundingBox();
    if (!bounds) throw new Error('Missing canvas');
    const screen = { x: Math.round(bounds.x + bounds.width * .38), y: Math.round(bounds.y + bounds.height * .5) };
    const pivot = await page.evaluate(p => (window as any).__drawingFixture.screenPoint(p), screen);
    for (const [relation, heading] of [['parallel', 35], ['perpendicular', 125]] as const) {
      await page.getByTestId('drawing-guides-list').selectOption(source.id);
      await page.getByTestId(`drawing-guide-through-${relation}`).click();
      // Returning from the docker crosses the canvas before the final target.
      await page.mouse.move(screen.x, screen.y, { steps: 8 });
      await expect(page.getByTestId('two-point-guide-angle')).toContainText(`${heading}°`);
      expect(await guides(page)).toEqual([source]);
      await page.mouse.click(screen.x, screen.y);
      await expect.poll(() => guides(page)).toHaveLength(2);
      const [reference, result] = await guides(page);
      expect(reference).toEqual(source);
      expect(result.angle).toBe(heading);
      expect(result.pivot.x).toBeCloseTo(pivot.x, 5);
      expect(result.pivot.y).toBeCloseTo(pivot.y, 5);
      await page.getByTestId('drawing-undo').click();
      await expect.poll(() => guides(page)).toEqual([source]);
    }
    expect(await artwork(page)).toEqual(before);
  });

  test(`${mode} snaps a polyline to the exact crossing of rotated ellipses`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-tool-select').waitFor();
    const { exact, start, near } = await page.evaluate(() => {
      const fixture = (window as any).__drawingFixture;
      fixture.emptyArea();
      return fixture.ellipseSnapSample();
    });
    const tools = page.locator('[data-drawing-menu="tools"]');
    await tools.locator(':scope > summary').click();
    const polyline = page.locator('[data-drawing-tool="cad-polyline"]');
    const family = tools.locator('details').filter({ has: polyline });
    await family.locator(':scope > summary').click();
    await tools.locator(polyline).click();
    await expect.poll(async () => (await scene(page)).tool).toBe('cad-polyline');
    await page.mouse.click(start.x, start.y);
    await page.mouse.move(near.x, near.y);
    await page.mouse.click(near.x, near.y);
    await page.keyboard.press('Enter');
    const before = (await scene(page)).shapes.find(shape => shape.type === 'cad-path');
    expect(before.props.points).toHaveLength(2);
    expect(before.x + before.props.points[1].x).toBeCloseTo(exact.x, 7);
    expect(before.y + before.props.points[1].y).toBeCloseTo(exact.y, 7);
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    expect((await scene(page)).shapes.find(shape => shape.id === before.id)).toEqual(before);
  });

  test(`${mode} places a ruler guide tangent to an ellipse and undoes the placement`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}&intersections`);
    await page.getByTestId('drawing-tool-select').waitFor();
    await page.getByRole('button', { name: 'Load intersection example' }).click();
    await expect.poll(async () => (await scene(page)).shapes.some((s: any) => s.id === 'shape:intersection-ellipse')).toBe(true);
    // Quadrants and nearest points are disabled in this drawing. Only tangency
    // can place a horizontal guide exactly on the ellipse at y=40.
    await page.evaluate(() => (window as any).__drawingFixture.viewAt({ x: 480, y: 40 }, 1));
    const point = await page.evaluate(() => (window as any).__drawingFixture.pagePoint({ x: 483, y: 44 }));
    const ruler = await center(page.getByTestId('drawing-ruler-horizontal'));
    await page.mouse.move(ruler.x, ruler.y); await page.mouse.down();
    await page.mouse.move(point.x, point.y, { steps: 8 });
    await expect(page.getByTestId('drawing-guide-object-snap')).toHaveAttribute('data-snap-kind', 'tangent');
    expect(await guides(page)).toHaveLength(0);
    await page.mouse.up();
    const [guide] = await guides(page);
    expect(guide.axis).toBe('y'); expect(guide.position).toBeCloseTo(40, 7);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(() => guides(page)).toHaveLength(0);
  });

  test(`${mode} ruler guidelines preview without writes and undo in one step`, async ({ page }) => {
    await load(page, mode);
    const before = await artwork(page);
    const viewport = await page.getByTestId('drawing-workspace').locator('.tl-canvas').boundingBox();
    if (!viewport) throw new Error('Missing drawing viewport');
    const target = { x: Math.round(viewport.x + viewport.width * .48), y: Math.round(viewport.y + viewport.height * .72) };
    const expected = await page.evaluate(point => (window as any).__drawingFixture.screenPoint(point), target);
    const ruler = await center(page.getByTestId('drawing-ruler-horizontal'));
    await page.mouse.move(ruler.x, ruler.y);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 8 });
    // A horizontal SVG line has a zero-height geometric box, so Playwright's
    // positive-area visibility check does not describe whether its stroke draws.
    const preview = page.getByTestId('drawing-guide-preview');
    await expect(preview).toHaveCount(1);
    await expect.poll(async () => Number(await preview.getAttribute('y1'))).toBeCloseTo(expected.y, 4);
    expect(await guides(page)).toEqual([]);
    expect(await artwork(page)).toEqual(before);
    await page.mouse.up();
    await expect.poll(async () => (await guides(page)).length).toBe(1);
    const [guide] = await guides(page);
    expect(guide.axis).toBe('y');
    expect(guide.position).toBeCloseTo(expected.y, 4);
    expect(await artwork(page)).toEqual(before);
    await expect(page.getByTestId('drawing-guide-overlay').locator('[data-guide-id]')).toHaveCount(1);
    await page.getByTestId('drawing-undo').click();
    expect(await guides(page)).toEqual([]);
    expect(await artwork(page)).toEqual(before);
    await page.getByTestId('drawing-redo').click();
    expect(await guides(page)).toEqual([guide]);
  });

  test(`${mode} numeric guidelines align artwork and retain locks after reload`, async ({ page }) => {
    await load(page, mode);
    await pick(page);
    const before = await artwork(page);
    await page.getByTestId('drawing-guides-toggle').click();
    await page.getByTestId('drawing-guide-add-axis').selectOption('x');
    await page.getByTestId('drawing-guide-add-position').fill('50');
    await page.getByTestId('drawing-guide-add').click();
    const [guide] = await guides(page);
    expect(guide.axis).toBe('x');
    await expect(page.getByTestId('drawing-guide-align-start')).toBeEnabled();
    await page.getByTestId('drawing-guide-align-start').click();
    const bounds = await page.evaluate(() => (window as any).__drawingFixture.bounds('shape:corel-a'));
    expect(bounds.x).toBeCloseTo(guide.position, 5);
    await page.getByTestId('drawing-undo').click();
    expect(await artwork(page)).toEqual(before);
    expect(await guides(page)).toEqual([guide]);
    await page.getByTestId('drawing-guide-locked').check();
    await expect(page.getByTestId('drawing-guide-move-position')).toBeDisabled();
    await expect(page.getByTestId('drawing-guide-delete')).toBeDisabled();
    const saved = await guides(page);
    await page.getByRole('button', { name: 'Reload saved drawing', exact: true }).click();
    expect(await guides(page)).toEqual(saved);
    expect(await artwork(page)).toEqual(before);
    await page.getByRole('button', { name: 'Toggle read only', exact: true }).click();
    await expect(page.getByTestId('drawing-guide-add')).toBeDisabled();
    await expect(page.getByTestId('drawing-guides-visible')).toBeDisabled();
    if (mode === 'order') expect((await scene(page)).shapes.some((shape: any) => shape.type === 'order-details')).toBe(true);
  });

  test(`${mode} Pick skew previews exact curves and commits a single undo`, async ({ page }) => {
    await load(page, mode);
    await pick(page);
    const before = await artwork(page);
    await page.getByTestId('drawing-skew-mode').click();
    const handle = await center(page.getByTestId('drawing-skew-handle-top'));
    const bounds = await page.getByTestId('drawing-pick-skew').locator('.drawing-pick-skew-bounds').boundingBox();
    if (!bounds) throw new Error('The skew bounds are unavailable');
    // The arrows sit outside the object. The skew angle uses the geometry span.
    const delta = bounds.height * Math.tan(18 * Math.PI / 180);
    await page.mouse.move(handle.x, handle.y);
    await page.mouse.down();
    await page.mouse.move(handle.x + delta, handle.y, { steps: 8 });
    await expect(page.getByTestId('drawing-pick-skew-preview')).toBeVisible();
    expect(await artwork(page)).toEqual(before);
    await expect.poll(async () => Number.parseFloat((await page.getByTestId('drawing-pick-skew-angle').textContent()) ?? '')).toBeCloseTo(18, 0);
    await page.keyboard.down('Shift');
    await expect(page.getByTestId('drawing-pick-skew-angle')).toContainText('15');
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await expect(page.getByTestId('drawing-pick-skew-preview')).not.toBeVisible();
    const after = await artwork(page);
    expect(after[0].props.contours).not.toEqual(before[0].props.contours);
    expect(after[0].props.contours).toHaveLength(2);
    expect(after[0].meta).toEqual(before[0].meta);
    expect(after.slice(1)).toEqual(before.slice(1));
    await page.getByTestId('drawing-undo').click();
    expect(await artwork(page)).toEqual(before);
    await page.getByTestId('drawing-redo').click();
    expect(await artwork(page)).toEqual(after);
    await page.getByRole('button', { name: 'Reload saved drawing', exact: true }).click();
    expect(await artwork(page)).toEqual(after);
  });

  test(`${mode} Pick skew Escape and read-only changes discard the preview`, async ({ page }) => {
    await load(page, mode);
    await pick(page);
    const before = await artwork(page);
    await page.getByTestId('drawing-skew-mode').click();
    const handle = await center(page.getByTestId('drawing-skew-handle-right'));
    await page.mouse.move(handle.x, handle.y);
    await page.mouse.down();
    await page.mouse.move(handle.x, handle.y - 45, { steps: 8 });
    await expect(page.getByTestId('drawing-pick-skew-preview')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(page.getByTestId('drawing-pick-skew-preview')).not.toBeVisible();
    expect(await artwork(page)).toEqual(before);
    const nextHandle = await center(page.getByTestId('drawing-skew-handle-right'));
    await page.mouse.move(nextHandle.x, nextHandle.y);
    await page.mouse.down();
    await page.mouse.move(nextHandle.x, nextHandle.y - 45, { steps: 8 });
    await expect(page.getByTestId('drawing-pick-skew-preview')).toBeVisible();
    // Permission can change externally while the pointer is still captured.
    await page.getByRole('button', { name: 'Toggle read only', exact: true }).dispatchEvent('click');
    await expect(page.getByTestId('drawing-pick-skew')).not.toBeVisible();
    await page.mouse.up();
    await expect(page.getByTestId('drawing-skew-mode')).toBeDisabled();
    expect(await artwork(page)).toEqual(before);
  });
}

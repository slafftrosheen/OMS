import { createCanvas, loadImage } from '@napi-rs/canvas';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function scene(page: Page) { return page.evaluate(() => (window as any).__drawingFixture.inspect()); }
async function moveToEmptyDrawingArea(page: Page, mode: string) {
  // The order template seeds its pockets on the first animation frame. Pan
  // after they exist so an editable SVG drop lands outside every file pocket.
  if (mode === 'order') await expect.poll(async () => (await scene(page)).shapes.some((s:any) => s.type === 'order-details')).toBe(true);
  await page.evaluate(() => (window as any).__drawingFixture.emptyArea());
}
// Sample the actual painted edge. Selection indicators and DOM bounds can both
// report a visible object even when its unselected outline has rasterized away.
async function checkOverviewEdge(page: Page, id: string, zoom: number) {
  const point = await page.evaluate(({ id, zoom }) => {
    const fixture = (window as any).__drawingFixture;
    const { x, y, w } = fixture.bounds(id);
    // Stay clear of the snapping fixture's crossing vertical guide: it paints
    // the reference row too, hiding the horizontal edge's contrast there.
    const topEdge = { x: x + w * .75, y };
    fixture.viewAt(topEdge, zoom);
    return fixture.pagePoint(topEdge);
  }, { id, zoom });
  await expect.poll(async () => {
    const clip = { x: Math.round(point.x) - 5, y: Math.round(point.y) - 5, width: 10, height: 10 };
    const image = await loadImage(await page.screenshot({ clip }));
    const ctx = createCanvas(clip.width, clip.height).getContext('2d');
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, clip.width, clip.height);
    let visibleColumns = 0;
    for (let x = 0; x < clip.width; x++) {
      const background = x * 4;
      for (let y = 2; y < 8; y++) {
        const pixel = (y * clip.width + x) * 4;
        if ([0, 1, 2].some(c => Math.abs(data[pixel + c] - data[background + c]) >= 45)) {
          visibleColumns++;
          break;
        }
      }
    }
    return visibleColumns;
  }, { message: `Continuous unselected outline for ${id} at ${zoom * 100}% zoom` }).toBe(10);
}

for (const mode of ['idea', 'order']) {
  test(`${mode} switches Pick from page setup to numeric editing about the chosen object origin`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}&corel-editing`);
    await page.getByRole('button', { name: 'Load Corel editing example' }).click();
    const sheet = page.getByTestId('drawing-pick-page');
    await sheet.getByRole('combobox', { name: 'Size preset' }).selectOption('A4');
    await sheet.getByRole('button', { name: 'Swap width and height' }).click();
    await expect(sheet.getByRole('spinbutton', { name: 'Page width (mm)' })).toHaveValue('297');
    await expect(sheet.getByRole('spinbutton', { name: 'Page height (mm)' })).toHaveValue('210');
    const location = await page.evaluate(() => (window as any).__drawingFixture.point('shape:corel-a', .05, .2));
    await page.mouse.click(location.x, location.y);
    const pick = page.getByTestId('drawing-pick-selection');
    await expect(sheet).toHaveCount(0);
    const centre = pick.getByRole('radio', { name: 'Centre', exact: true });
    await centre.click();
    await centre.press('ArrowRight');
    await expect(pick.getByRole('radio', { name: 'Middle right' })).toHaveAttribute('aria-checked', 'true');
    const x = pick.getByRole('spinbutton', { name: 'X position (mm)' });
    const y = pick.getByRole('spinbutton', { name: 'Y position (mm)' });
    const origin = [await x.inputValue(), await y.inputValue()];
    const width = pick.getByRole('spinbutton', { name: 'Width (mm)' });
    const height = pick.getByRole('spinbutton', { name: 'Height (mm)' });
    await pick.getByTestId('drawing-cad-proportional').click();
    const oldWidth = Number(await width.inputValue()), oldHeight = Number(await height.inputValue());
    await width.fill(String(oldWidth * 2)); await width.press('Enter');
    await expect.poll(async () => Number(await height.inputValue())).toBeCloseTo(oldHeight * 2, 1);
    await expect(x).toHaveValue(origin[0]); await expect(y).toHaveValue(origin[1]);
  });

  test(`${mode} offsets and percentage-scales artwork from the Pick property bar`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}&corel-editing`);
    await page.getByRole('button', { name: 'Load Corel editing example' }).click();
    const location = await page.evaluate(() => (window as any).__drawingFixture.point('shape:corel-a', .05, .2));
    await page.mouse.click(location.x, location.y);
    const pick = page.getByTestId('drawing-pick-selection');
    const number = (name: string) => pick.getByRole('spinbutton', { name, exact: true });
    const offset = pick.getByRole('button', {name:'Relative position and rotation'});
    const scale = pick.getByRole('button', {name:'Scale by percentage'});
    const x = Number(await number('X position (mm)').inputValue());
    const w = Number(await number('Width (mm)').inputValue());
    await offset.click();
    await number('X offset (mm)').fill('-12');
    await number('X offset (mm)').press('Enter');
    await expect(number('X offset (mm)')).toHaveValue('0');
    await offset.click();
    expect(Number(await number('X position (mm)').inputValue())).toBeCloseTo(x-12,1);
    await scale.click();
    await number('Width (%)').fill('150');
    await number('Width (%)').press('Enter');
    await expect(number('Width (%)')).toHaveValue('100');
    await scale.click();
    expect(Number(await number('Width (mm)').inputValue())).toBeCloseTo(w*1.5,1);
  });

  test(`${mode} edits vector paint in Properties and navigates the docker rail with one tab stop`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}&corel-editing`);
    await page.getByRole('button', { name: 'Load Corel editing example' }).click();
    const id = 'shape:corel-a';
    const point = await page.evaluate(id => (window as any).__drawingFixture.point(id, .05, .2), id);
    await page.mouse.click(point.x, point.y);
    const selected = async () => (await scene(page)).shapes.find((shape: any) => shape.id === id);
    const before = await selected();
    const paint = page.getByTestId('drawing-inspector-paint');
    await expect(paint).toBeVisible();
    await paint.getByRole('combobox', { name: 'Fill', exact: true }).selectOption({label: 'No fill'});
    await expect.poll(async () => (await selected()).meta.omsVectorPaint).toEqual({ ...before.meta.omsVectorPaint, fill: 'none' });
    await paint.getByRole('checkbox', {name: 'Hairline'}).check();
    await expect.poll(async () => (await selected()).meta.omsVectorPaint.hairline).toBe(true);
    const width = paint.getByTestId('drawing-inspector-outline-width');
    await width.fill('1.25');
    await width.press('Enter');
    await expect(width).toHaveValue('1.25');
    await expect(paint.getByRole('checkbox', {name: 'Hairline'})).not.toBeChecked();
    await page.getByTestId('drawing-undo').click();
    await expect(paint.getByRole('checkbox', {name: 'Hairline'})).toBeChecked();
    expect((await selected()).props).toEqual(before.props);

    const rail = page.locator('.drawing-docker-tabs');
    const properties = rail.getByTestId('drawing-properties-toggle'), objects = rail.getByTestId('drawing-objects-toggle');
    await expect(rail.locator('button[tabindex="0"]')).toHaveCount(1);
    await properties.focus(); await properties.press('ArrowDown');
    await expect(objects).toBeFocused();
    await expect(page.getByTestId('drawing-docker-switcher')).toHaveValue('properties');
    await objects.press('Enter');
    await expect(page.getByTestId('drawing-docker-switcher')).toHaveValue('objects');
    await objects.press('End');
    await expect(rail.getByTestId('drawing-clipart-toggle')).toBeFocused();
    await expect(rail.locator('button[tabindex="0"]')).toHaveAttribute('data-testid','drawing-clipart-toggle');
    await expect.poll(async () => (await scene(page)).selected).toEqual([id]);
  });

  test(`${mode} edits a mixed vector selection in Properties in one undo step`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}&corel-editing`);
    await page.getByRole('button', {name: 'Load Corel editing example'}).click();
    await page.getByTestId('drawing-objects-toggle').click();
    const tree = page.getByTestId('drawing-object-tree');
    await tree.getByRole('treeitem', {name: 'Letter A',exact:true}).click();
    await tree.getByRole('treeitem', {name: 'Panel B',exact:true}).click({modifiers:['Control']});
    await page.getByTestId('drawing-property-paint').click();
    const paint = page.getByTestId('drawing-inspector-paint');
    const fill = paint.getByTestId('drawing-inspector-fill');
    const artwork = async () => (await scene(page)).shapes.filter((s:any)=>['shape:corel-a','shape:corel-b'].includes(s.id));
    const before = await artwork();
    await expect(fill).toHaveValue('mixed');
    await expect(paint.getByTestId('drawing-inspector-outline-width')).toHaveValue('');
    await fill.selectOption({label:'Red'});
    await expect(fill).toHaveValue(/^#/);
    const selectedFill = await fill.inputValue();
    await expect.poll(async () => (await artwork()).every((s:any)=>s.meta.omsVectorPaint?.fill===selectedFill)).toBe(true);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(artwork).toEqual(before);
    await expect(fill).toHaveValue('mixed');
  });

  test(`${mode} edits the selected artwork in Properties and shares its values with the property bar`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}&corel-editing`);
    await expect(page.locator('.tl-canvas')).toBeVisible();
    await page.getByRole('button', { name: 'Load Corel editing example' }).click();
    const point = await page.evaluate(() => (window as any).__drawingFixture.point('shape:corel-a', .05, .2));
    await page.mouse.click(point.x, point.y);
    const inspector = page.getByTestId('drawing-inspector-transform');
    const bar = page.locator('.drawing-properties');
    const width = inspector.getByRole('spinbutton', { name: /Width \(mm\)/ });
    const height = inspector.getByRole('spinbutton', { name: /Height \(mm\)/ });
    const initialW = Number(await width.inputValue()), initialH = Number(await height.inputValue());
    const ratioLock = page.getByTestId('drawing-inspector-proportional');
    await ratioLock.click();
    await expect(page.getByTestId('drawing-cad-proportional')).toHaveAttribute('aria-pressed', 'true');
    await width.fill(String(initialW * 2));
    await width.press('Enter');
    await expect(bar.getByRole('spinbutton', { name: 'Width (mm)', exact: true })).toHaveValue(String(initialW * 2));
    await expect.poll(async () => Number(await height.inputValue())).toBeCloseTo(initialH * 2, 1);
    const angle = inspector.getByRole('spinbutton', { name: /Rotation/ });
    await angle.fill('45'); await angle.press('Tab');
    await expect(bar.getByRole('spinbutton', { name: /Rotation/ })).toHaveValue('45');
    const x = inspector.getByRole('spinbutton', { name: /X position/ });
    const startX = await x.inputValue();
    await x.fill('123.5'); await x.press('Escape');
    await expect(x).toHaveValue(startX);
    await x.fill('123.5'); await x.press('Enter');
    await expect(bar.getByRole('spinbutton', { name: 'X position (mm)', exact: true })).toHaveValue('123.5');
    await page.getByTestId('drawing-undo').click();
    await expect(x).toHaveValue(startX);
    await page.getByRole('button', { name: 'Toggle read only' }).click();
    await expect(x).toBeDisabled();
    await expect(width).toBeDisabled();
  });

  test(`${mode} opens a grouped toolbox by holding its icon and releases onto a tool`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    const group = page.locator('[data-drawing-tool-group="shapes"]');
    const button = group.locator('button.drawing-button');
    const trigger = await button.boundingBox();
    if (!trigger) throw new Error('Shape toolbox group missing');
    await page.mouse.move(trigger.x + trigger.width / 2, trigger.y + trigger.height / 2);
    await page.mouse.down();
    const choice = page.getByTestId('drawing-flyout-star');
    await expect(choice).toBeVisible();
    await choice.hover();
    await page.mouse.up();
    await expect(choice).toHaveCount(0);
    await expect(group.getByTestId('drawing-tool-star')).toHaveAttribute('aria-pressed', 'true');

    await page.getByTestId('drawing-tool-select').click();
    await button.hover();
    await page.mouse.down();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(page.locator('.drawing-tool-flyout')).toHaveCount(0);
    await expect.poll(async () => (await scene(page)).tool).toBe('select');
  });

  test(`${mode} follows the selection in Properties and switches nested dockers without losing it`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}&text`);
    await expect(page.locator('.tl-canvas')).toBeVisible();
    await moveToEmptyDrawingArea(page, mode);
    await page.getByTestId('drawing-tool-select').click();
    await page.locator('.drawing-viewport').click({ position: { x: 40, y: 60 } });
    const properties = page.getByRole('region', { name: 'Properties', exact: true });
    await expect(properties.getByRole('button', { name: 'Page setup', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Load text example' }).click();
    await expect(properties.getByTestId('drawing-inspector-target')).toContainText('2');
    await expect(properties.getByRole('button', { name: 'Page setup', exact: true })).toHaveCount(0);
    await properties.getByRole('button', { name: 'Text', exact: true }).click();
    const switcher = page.getByTestId('drawing-docker-switcher');
    await expect(switcher).toHaveValue('text');
    await switcher.selectOption('arrange');
    await expect(page.getByTestId('drawing-arrange-toggle')).toHaveAttribute('aria-expanded', 'true');
    await page.getByTestId('drawing-docker-collapse').click();
    const arrangeTab = page.getByTestId('drawing-arrange-toggle');
    await expect(arrangeTab).toBeFocused();
    await arrangeTab.press('Enter');
    await expect(switcher).toHaveValue('arrange');
    await expect.poll(async () => (await scene(page)).selected.length).toBe(2);
  });

  test(`${mode} keeps imported artwork and drawn outlines visible at overview zoom`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}&text`);
    await expect(page.locator('.tl-canvas')).toBeVisible({ timeout: 20000 });
    await moveToEmptyDrawingArea(page, mode);
    await page.locator('.drawing-viewport').evaluate(node => {
      const source = `<svg xmlns="http://www.w3.org/2000/svg" width="1200mm" height="500mm" viewBox="0 0 1200 500">
        <path fill="none" stroke="#333333" stroke-width="0.26" d="M10 10H1190V490H10Z"/>
        <path fill="none" stroke="#335599" stroke-width="0.01" data-oms-hairline="true" d="M10 400H1190"/>
      </svg>`;
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([source], 'sign-outline.svg', { type: 'image/svg+xml' }));
      const bounds = node.getBoundingClientRect();
      node.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer,
        clientX: bounds.x + bounds.width / 2, clientY: bounds.y + bounds.height / 2 }));
    });
    const importer = page.getByTestId('vector-import');
    await importer.getByRole('button', { name: /preview/i }).click();
    await importer.getByTestId('vector-apply').click();
    const { shapes } = await scene(page);
    const imported = shapes.find((shape: any) => shape.meta.omsVectorPaint?.stroke === '#333333');
    const deviceHairline = shapes.find((shape: any) => shape.meta.omsVectorPaint?.hairline);
    expect(imported.type).toBe('cad-bezier');
    await page.getByRole('button', { name: 'Load snapping example' }).click();
    await expect.poll(async () => (await scene(page)).selected).toEqual([]);
    await page.mouse.move(0, 0);
    await checkOverviewEdge(page, imported.id, .025);
    const live = page.locator('.tl-shapes [data-shape-type="cad-bezier"]');
    const numeric = live.locator('path[stroke="#333333"]');
    const hairline = live.locator('path[data-oms-hairline="true"]');
    const screenWidth = (stroke: typeof numeric, zoom: number) =>
      stroke.evaluate((p, z) => parseFloat(getComputedStyle(p).strokeWidth) * z, zoom);
    await expect.poll(() => screenWidth(numeric, .025)).toBeCloseTo(1);
    await expect.poll(() => screenWidth(hairline, .025)).toBeCloseTo(1);

    await page.evaluate(id => {
      const fixture = (window as any).__drawingFixture;
      const { x, y, w } = fixture.bounds(id);
      fixture.viewAt({ x: x + w / 2, y }, 4);
    }, deviceHairline.id);
    await expect.poll(() => screenWidth(numeric, 4)).toBeCloseTo(imported.meta.omsVectorPaint.strokeWidth * 4);
    await expect.poll(() => screenWidth(hairline, 4)).toBeCloseTo(1);
    await checkOverviewEdge(page, 'shape:snap-horizontal', .1);
    await checkOverviewEdge(page, 'shape:snap-panel', .1);
    expect((await scene(page)).shapes.find((shape: any) => shape.id === imported.id)).toEqual(imported);
  });
}

for (const mode of ['idea', 'order']) {
  test(`${mode} fits artwork separately from the order layout and zooms into a picked import`, async ({ page }) => {
    await page.setViewportSize({ width:1440, height:950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await expect(page.locator('.tl-canvas')).toBeVisible({timeout:20000});
    const zoom = page.locator('.drawing-zoom select');
    await expect(zoom.locator('option[value="artwork"]')).toBeDisabled();
    await moveToEmptyDrawingArea(page, mode);
    await page.locator('.drawing-viewport').evaluate(node => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="80mm" height="40mm" viewBox="0 0 80 40"><path fill="none" stroke="#884422" stroke-width=".26" d="M0 0H80V40H0Z"/></svg>';
      const dataTransfer = new DataTransfer(), b = node.getBoundingClientRect();
      dataTransfer.items.add(new File([svg], 'letter-outline.svg', {type:'image/svg+xml'}));
      node.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer,clientX:b.x+b.width/2,clientY:b.y+b.height/2}));
    });
    const importer = page.getByTestId('vector-import');
    await importer.getByRole('button',{name:/preview/i}).click();
    await importer.getByTestId('vector-apply').click();
    const detail = (await scene(page)).shapes.find((s:any) => s.meta.omsVectorPaint?.stroke === '#884422');
    expect(detail.type).toBe('cad-bezier');
    const coverage = () => page.locator('.tl-canvas').evaluate((node,id) => {
      const b = node.getBoundingClientRect(), f = (window as any).__drawingFixture;
      const start = f.point(id,0,0), end = f.point(id,1,1);
      return {
        fraction:Math.max((end.x-start.x)/b.width,(end.y-start.y)/b.height),
        centreError:Math.hypot((start.x+end.x)/2-b.x-b.width/2,(start.y+end.y)/2-b.y-b.height/2)
      };
    }, detail.id);
    if (mode === 'order') {
      await page.locator('[data-drawing-menu="view"] > summary').click();
      await page.locator('[data-drawing-menu="view"] [data-drawing-submenu="zoomViews"] > summary').click();
      await page.locator('[data-command="fitArtwork"]:visible').click();
    } else await zoom.selectOption('artwork');
    await expect.poll(async () => (await coverage()).centreError).toBeLessThan(2);
    expect((await coverage()).fraction).toBeGreaterThan(.7);
    await zoom.selectOption('0.025');
    const points = await page.evaluate(id => {
      const f = (window as any).__drawingFixture, edge = f.point(id,.5,0);
      return {edge,empty:{x:edge.x+60,y:edge.y+60}};
    }, detail.id);
    await page.mouse.click(points.empty.x,points.empty.y);
    await expect.poll(async () => (await scene(page)).selected).toEqual([]);
    await page.mouse.click(points.edge.x,points.edge.y);
    await expect.poll(async () => (await scene(page)).selected).toEqual([detail.id]);
    await page.keyboard.press('Shift+F2');
    await expect.poll(async () => (await coverage()).fraction).toBeGreaterThan(.7);
    expect((await coverage()).centreError).toBeLessThan(2);
    expect((await scene(page)).shapes.find((s:any) => s.id===detail.id)).toEqual(detail);
    if (mode === 'order') {
      await page.locator('[data-drawing-menu="view"] > summary').click();
      await page.locator('[data-drawing-menu="view"] [data-drawing-submenu="zoomViews"] > summary').click();
      await page.locator('[data-command="previousView"]:visible').click();
    } else await zoom.selectOption('previous');
    await expect(zoom).toHaveValue('0.025');
    const restored = await page.evaluate(id => (window as any).__drawingFixture.point(id,.5,0), detail.id);
    expect(restored.x).toBeCloseTo(points.edge.x,4);
    expect(restored.y).toBeCloseTo(points.edge.y,4);
    expect((await scene(page)).selected).toEqual([detail.id]);
  });
}

async function drawRectangle(page: Page) {
  await page.getByTestId('drawing-tool-rectangle').click();
  const canvas = await page.locator('.drawing-viewport').boundingBox();
  if (!canvas) throw new Error('Drawing viewport missing');
  await page.mouse.move(canvas.x + 60, canvas.y + 80); await page.mouse.down();
  await page.mouse.move(canvas.x + 200, canvas.y + 180, { steps: 10 }); await page.mouse.up();
  await page.getByTestId('drawing-tool-select').click();
  await expect.poll(async () => (await scene(page)).shapes.filter((s: any) => s.type === 'geo').length).toBe(1);
  // Pick through the canvas, not a fixture mutation.
  await page.mouse.click(canvas.x + 130, canvas.y + 130);
  await expect.poll(async () => (await scene(page)).selected.length).toBe(1);
}

for (const mode of ['idea', 'order']) {
  test(`${mode} production visibility and locking survive a snapshot reload`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await expect(page.getByTestId('drawing-tool-select')).toBeVisible();
    await page.evaluate(() => (window as any).__drawingFixture.dimensionSample(100));
    await page.getByTestId('drawing-objects-toggle').click();
    const panel = page.getByTestId('drawing-production-layers');
    await panel.getByText('Production layers', { exact: true }).click();
    await page.getByTestId('drawing-objects-panel').getByRole('combobox', { name: 'Layer for selection' }).selectOption('cut');
    const member = async () => (await scene(page)).shapes.find((shape: any) => shape.id === 'shape:dimension-sample');
    const visible = panel.getByRole('checkbox', { name: 'Show layer', exact: true });
    const lock = panel.getByRole('checkbox', { name: 'Lock layer', exact: true });
    const select = panel.getByRole('button', { name: /Select layer objects/ });
    await visible.uncheck();
    await expect.poll(async () => ({ opacity: (await member()).opacity, locked: (await member()).isLocked })).toEqual({ opacity: 0, locked: true });
    await expect(select).toBeDisabled();
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    await expect(visible).not.toBeChecked();
    await expect.poll(async () => (await member()).opacity).toBe(0);
    await lock.check();
    await visible.check();
    await expect.poll(async () => ({ opacity: (await member()).opacity, locked: (await member()).isLocked })).toEqual({ opacity: 1, locked: true });
    await expect(select).toBeDisabled();
    await lock.uncheck();
    await select.click();
    await expect.poll(async () => (await scene(page)).selected).toEqual(['shape:dimension-sample']);
  });
  test(`${mode} can dimension an arc sweep and export it on a named production layer`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await expect(page.getByTestId('drawing-tool-select')).toBeVisible();
    await page.evaluate(() => (window as any).__drawingFixture.dimensionArcSample(90));
    await page.getByTestId('drawing-measure-toggle').click();
    const controls = page.getByTestId('drawing-dimension-links');
    await controls.getByRole('combobox', { name: 'Dimension type' }).selectOption('angular');
    await controls.getByRole('button', { name: 'Add dimension', exact: true }).click();
    const angle = page.locator('[data-angular-dimension="true"]');
    await expect(angle.getByText('90.00°', { exact: true })).toBeVisible();
    await page.evaluate(() => (window as any).__drawingFixture.dimensionArcSample(270));
    await expect(angle.getByText('270.00°', { exact: true })).toBeVisible();

    await page.evaluate(() => (window as any).__drawingFixture.dimensionArcSample(270, true));
    await page.getByTestId('drawing-objects-toggle').click();
    const layers = page.getByTestId('drawing-production-layers');
    await layers.getByText('Production layers', { exact: true }).click();
    await page.getByTestId('drawing-objects-panel').getByRole('combobox', { name: 'Layer for selection' }).selectOption('bend');
    await page.getByTestId('drawing-files').click();
    await page.getByRole('combobox', { name: 'Cutting layers', exact: true }).selectOption('production');
    await page.getByRole('combobox', { name: 'Layers to export' }).selectOption('bend');
    await page.getByTestId('drawing-cad-review').click();
    await expect(page.getByTestId('drawing-dxf-preview').locator('[data-dxf-layer="OMS_JOB_BEND"]')).toBeAttached();
    await expect(page.getByTestId('drawing-cad-download')).toBeEnabled();
  });
  test(`${mode} diameter annotations follow circles and keep their style when detached`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await expect(page.getByTestId('drawing-tool-select')).toBeVisible();
    await page.evaluate(() => (window as any).__drawingFixture.dimensionSample(100, 100));
    await page.getByTestId('drawing-measure-toggle').click();
    const controls = page.getByTestId('drawing-dimension-links');
    await controls.getByRole('combobox', { name: 'Dimension type' }).selectOption('diameter');
    await controls.getByRole('button', { name: 'Add dimension', exact: true }).click();
    const dimension = page.locator('[data-radial-dimension="diameter"]');
    await expect(dimension.getByText('Ø 100.00 mm', { exact: true })).toBeVisible();
    await page.evaluate(() => (window as any).__drawingFixture.dimensionSample(125, 110));
    await expect(dimension).toHaveAttribute('data-dimension-state', 'broken');
    await page.evaluate(() => (window as any).__drawingFixture.dimensionSample(125, 125));
    await expect(dimension.getByText('Ø 125.00 mm', { exact: true })).toBeVisible();
    await controls.getByRole('button', { name: 'Detach dimension', exact: true }).click();
    await page.evaluate(() => (window as any).__drawingFixture.dimensionSample(null));
    await expect(dimension).toHaveAttribute('data-dimension-state', 'free');
    await expect(dimension.getByText('Ø 125.00 mm', { exact: true })).toBeVisible();
  });
  test(`${mode} associative dimensions follow geometry and expose broken links after reload`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await expect(page.getByTestId('drawing-tool-select')).toBeVisible();
    await page.evaluate(() => (window as any).__drawingFixture.dimensionSample(100));
    await page.getByTestId('drawing-measure-toggle').click();
    const controls = page.getByTestId('drawing-dimension-links');
    await expect(controls.getByRole('checkbox', { name: 'Link to geometry' })).toBeChecked();
    await controls.getByRole('button', { name: 'Add dimension', exact: true }).click();
    const drawing = page.locator('[data-dimension-state]');
    await expect(drawing).toHaveAttribute('data-dimension-state', 'linked');
    await expect(drawing.getByText('100.00 mm', { exact: true })).toBeVisible();
    const dimensionId = (await scene(page)).selected[0];
    const bounds = () => page.evaluate(id => (window as any).__drawingFixture.bounds(id), dimensionId);
    const original = await bounds();
    await page.evaluate(() => (window as any).__drawingFixture.dimensionSample(160));
    await expect(drawing.getByText('160.00 mm', { exact: true })).toBeVisible();
    expect((await bounds()).w / original.w).toBeCloseTo(1.6, 5);
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    await expect(drawing.getByText('160.00 mm', { exact: true })).toBeVisible();
    await page.evaluate(() => (window as any).__drawingFixture.dimensionSample(null));
    await expect(drawing).toHaveAttribute('data-dimension-state', 'broken');
    await expect(drawing.getByText('Dimension reference missing', { exact: true })).toBeVisible();
    await expect(drawing.getByText('160.00 mm', { exact: true })).toHaveCount(0);
  });
  test(`${mode} drawing picker reviews a batch in order and opens each supported format`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    const toolbar = page.getByTestId('drawing-import');
    await expect(toolbar).toBeEnabled();
    async function choose(files: { name: string; mimeType: string; buffer: Buffer }[]) {
      const chooser = page.waitForEvent('filechooser');
      await toolbar.click();
      await (await chooser).setFiles(files);
    }
    const svg = { name: 'workshop.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="20mm" height="10mm"><rect width="100%" height="100%"/></svg>') };
    const dxf = { name: 'workshop.dxf', mimeType: 'application/dxf',
      buffer: await readFile('tests/fixtures/cad-splines/mixed-ascii.dxf') };
    await choose([svg, dxf]);
    const queue = page.getByTestId('drawing-import-queue');
    const panel = page.getByTestId('vector-import');
    await expect(queue).toContainText('Drawing import queue · 2');
    await queue.getByText('Waiting files', {exact: true}).click();
    await expect(queue.getByText(dxf.name, {exact: true})).toBeVisible();
    await expect(panel.getByText(svg.name, {exact: true})).toBeVisible();
    const enable = page.getByRole('button', { name: 'Enable CAD in mm at 1:1', exact: true });
    if (await enable.isVisible()) await enable.click();
    await panel.getByRole('button', { name: 'Prepare preview', exact: true }).click();
    await panel.getByTestId('vector-apply').click();
    const dxfPanel = page.getByTestId('drawing-cad-import');
    await expect(dxfPanel.getByText(dxf.name, { exact: true })).toBeVisible();
    await expect(queue).toContainText('Drawing import queue · 1');
    await dxfPanel.getByRole('button', {name: 'Skip this file'}).click();
    await expect(queue).toHaveCount(0);
    for (const [name, mimeType, expectedMode, singlePage] of [
      ['workshop.pdf', 'application/pdf', 'auto', false],
      ['workshop.eps', 'application/postscript', 'editable', true],
      ['workshop.cdr', 'application/vnd.corel-draw', 'editable', false],
    ] as const) {
      await choose([{ name, mimeType, buffer: Buffer.from('fixture') }]);
      await expect(panel.getByText(name, { exact: true })).toBeVisible();
      await expect(panel.getByRole('combobox', { name: 'Import mode' })).toHaveValue(expectedMode);
      const pageField = panel.getByRole('spinbutton', { name: 'Page number' });
      if (singlePage) await expect(pageField).toBeDisabled(); else await expect(pageField).toBeEnabled();
      await panel.getByRole('button', { name: 'Skip this file' }).click();
    }
    await expect.poll(async () => (await scene(page)).shapes.some((shape: any) => shape.type === 'cad-bezier')).toBe(true);
  });

  test(`${mode} drops DXF and SVG as editable artwork and opens EPS in editable mode`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await expect(page.locator('.tl-canvas')).toBeVisible({ timeout: 20000 });
    if (mode === 'order') {
      await expect.poll(async () => (await scene(page)).shapes.some((s: any) => s.type === 'order-details')).toBe(true);
    }
    const viewport = page.locator('.drawing-viewport');
    async function drop(name: string, text: string) {
      await page.evaluate(() => (window as any).__drawingFixture.emptyArea());
      await viewport.evaluate((node, { name, text }) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File([text], name));
        const bounds = node.getBoundingClientRect();
        node.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer,
          clientX: bounds.x + bounds.width / 2, clientY: bounds.y + bounds.height / 2 }));
      }, { name, text });
    }
    const source = await readFile('tests/fixtures/cad-splines/mixed-ascii.dxf', 'utf8');
    await drop('editable-splines.dxf', source);
    const importer = page.getByTestId('drawing-cad-import');
    await expect(importer.getByText('editable-splines.dxf', { exact: true })).toBeVisible();
    const enable = page.getByRole('button', { name: 'Enable CAD in mm at 1:1', exact: true });
    if (await enable.isVisible()) await enable.click();
    await importer.getByRole('button', { name: 'Prepare preview', exact: true }).click();
    const apply = importer.getByTestId('drawing-cad-apply-plan');
    await expect(apply).toBeVisible();
    const acknowledgment = importer.locator('.drawing-cad-report input[type=checkbox]');
    if (await acknowledgment.count()) await acknowledgment.check();
    await apply.click();
    await expect.poll(async () => {
      const { shapes, selected } = await scene(page);
      return shapes.some((shape: any) => shape.type === 'cad-bezier' && shape.opacity === 1 && selected.includes(shape.id) &&
        shape.props.contours.some((contour: any) => contour.nodes.some((node: any) => node.inX || node.inY || node.outX || node.outY)));
    }).toBe(true);
    const epsSource = await readFile('tests/fixtures/cad-external/artwork.eps', 'utf8');
    await drop('editable-paths.eps', epsSource);
    const eps = page.getByTestId('vector-import');
    await expect(eps.getByText('editable-paths.eps', { exact: true })).toBeVisible();
    await expect(eps.getByRole('combobox', { name: 'Import mode' })).toHaveValue('editable');
    await drop('editable-logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="50mm" viewBox="0 0 100 50"><path fill="#145abc" fill-rule="evenodd" d="M10 10H30V30H10Z M15 15H25V25H15Z"/></svg>');
    await expect(page.getByTestId('drawing-import-queue')).toContainText('Drawing import queue · 2');
    await expect(eps.getByText('editable-paths.eps', { exact: true })).toBeVisible();
    await eps.getByRole('button', {name: 'Skip this file'}).click();
    const svg = page.getByTestId('vector-import');
    await expect(svg.getByText('editable-logo.svg', { exact: true })).toBeVisible();
    await expect(svg.getByRole('combobox', { name: 'Import mode' })).toHaveCount(0);
    await svg.getByRole('button', { name: /preview/i }).click();
    await svg.getByTestId('vector-apply').click();
    await expect.poll(async () => {
      const { shapes, selected } = await scene(page);
      const logo = shapes.find((shape: any) => selected.includes(shape.id) && shape.type === 'cad-bezier');
      return { fill: logo?.meta.omsVectorPaint?.fill, rule: logo?.props.fillRule, contours: logo?.props.contours.length };
    }).toEqual({ fill: '#145abc', rule: 'evenodd', contours: 2 });
  });

  test(`${mode} builds production vectors and keeps controls in full screen`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    const fullscreen = page.getByTestId('drawing-fullscreen');
    await fullscreen.click();
    await expect(page.getByTestId('drawing-workspace')).toHaveAttribute('data-fullscreen', 'true');
    await page.getByTestId('drawing-tools-dimension').click();
    await page.getByTestId('drawing-flyout-cad-measure-tools').click();
    // The standalone fixture starts on a legacy page where CAD units can be activated.
    const build = page.getByTestId('drawing-create-angled');
    if (await build.isDisabled()) {
      await page.getByTestId('drawing-cad-toggle').click();
      await page.getByTestId('drawing-cad-apply').click();
      await page.getByTestId('drawing-measure-toggle').click();
    }
    await page.getByRole('spinbutton', { name: 'Heading (°)', exact: true }).fill('0');
    await build.click();
    await expect.poll(async () => (await scene(page)).shapes.filter((s: any) => s.type === 'cad-path').length).toBe(1);
    await page.getByRole('combobox', { name: 'Offset side' }).selectOption('both');
    await page.getByTestId('drawing-create-parallel').click();
    await expect.poll(async () => (await scene(page)).shapes.filter((s: any) => s.type === 'cad-path').length).toBe(3);
    await expect(page.getByText('Parallel separation', { exact: true })).toBeVisible();
    await page.locator('[data-drawing-menu="tools"] > summary').click();
    const toolDirectory = page.locator('[data-drawing-menu="tools"]');
    await expect(toolDirectory.locator('[data-drawing-submenu="drawTools"] > summary')).toBeVisible();
    await toolDirectory.locator('[data-drawing-submenu="productionTools"] > summary').click();
    await toolDirectory.getByRole('button', { name: 'Production clipart', exact: true }).click();
    await page.getByTestId('drawing-clipart-mountingPlate').click();
    const clipart = page.locator('.drawing-clipart-form');
    await clipart.getByRole('spinbutton', { name: 'Width (mm)', exact: true }).fill('20');
    await expect(clipart.getByTestId('drawing-clipart-insert')).toBeDisabled();
    await clipart.getByRole('spinbutton', { name: 'Width (mm)', exact: true }).fill('180');
    await clipart.getByTestId('drawing-clipart-insert').click();
    await expect.poll(async () => (await scene(page)).shapes.filter((s: any) => s.type === 'cad-ellipse').length).toBe(4);
    const plate = (await scene(page)).shapes.filter((s: any) => s.type === 'cad-path' && s.props.closed).at(-1);
    const plateXs = plate.props.points.map((point: any) => point.x);
    expect((Math.max(...plateXs) - Math.min(...plateXs)) * 25.4 / 96).toBeCloseTo(180, 4);
    await fullscreen.click();
    await expect(page.getByTestId('drawing-workspace')).toHaveAttribute('data-fullscreen', 'false');
    await page.getByTestId('drawing-files').click();
    await page.getByTestId('drawing-cad-review').click();
    await expect(page.getByTestId('drawing-cad-download')).toBeEnabled();
  });
  test(`${mode} expands past a clipped embed when native fullscreen is unavailable`, async ({ page }) => {
    await page.setViewportSize({ width: 1120, height: 740 });
    await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }));
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    const workspace = page.getByTestId('drawing-workspace');
    await workspace.evaluate(node => Object.assign(node.parentElement!.style, {
      transform: 'translate(24px, 16px)', overflow: 'hidden',
    }));
    const fullscreen = page.getByTestId('drawing-fullscreen');
    await fullscreen.click();
    await expect(workspace).toHaveAttribute('data-fullscreen', 'true');
    await expect(page.locator('[data-testid="drawing-workspace"]:popover-open')).toBeVisible();
    const bounds = await workspace.boundingBox();
    expect(bounds?.x).toBeCloseTo(0);
    expect(bounds?.y).toBeCloseTo(0);
    expect(bounds?.width).toBeCloseTo(1120);
    expect(bounds?.height).toBeCloseTo(740);
    await fullscreen.press('Escape');
    await expect(workspace).toHaveAttribute('data-fullscreen', 'false');
    await expect(workspace).not.toHaveAttribute('popover', 'manual');
    await expect(fullscreen).toBeFocused();
  });
  test(`${mode} autosave checkpoints keep committed vertices without stopping a CAD gesture`, async ({ page }) => {
    await page.goto(`/drawing-workspace.html?mode=${mode}&save-draft=1`);
    await expect(page.getByTestId('drawing-tool-select')).toBeVisible();
    await page.evaluate(() => (window as any).__drawingFixture.emptyArea());
    await page.getByTestId('drawing-tool-cad-polyline').click();
    const viewport = await page.locator('.drawing-viewport').boundingBox();
    if (!viewport) throw new Error('Drawing viewport missing');
    await page.mouse.click(viewport.x + 80, viewport.y + 100);
    await page.mouse.click(viewport.x + 280, viewport.y + 100);
    await page.mouse.move(viewport.x + 300, viewport.y + 200);
    await page.getByRole('button', { name: 'Capture autosave checkpoint', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('2 polyline vertices');
    await expect(page.getByTestId('drawing-tool-cad-polyline')).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.click(viewport.x + 280, viewport.y + 250);
    await page.getByRole('button', { name: 'Finish', exact: true }).click();
    await expect.poll(async () => (await scene(page)).shapes.find((s: any) => s.type === 'cad-path')?.props.points.length).toBe(3);
    await page.getByRole('button', { name: 'Restore checkpoint', exact: true }).click();
    await expect.poll(async () => (await scene(page)).shapes.find((s: any) => s.type === 'cad-path')?.props.points.length).toBe(2);
  });
  test(`${mode} breaks and rejoins open curves with a stale-preview guard`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-cad-toggle').click();
    await page.getByTestId('drawing-cad-apply').click();
    await page.getByTestId('drawing-cad-task').selectOption('draw');
    const panel = page.getByTestId('drawing-cad-panel');
    await panel.locator('summary').filter({ hasText: /^Exact geometry$/ }).click();
    await panel.getByRole('combobox', { name: 'Object type', exact: true }).selectOption('polyline');
    await panel.getByRole('textbox', { name: 'Vertices: X,Y (mm)', exact: true }).fill('0,0\n100,0\n100,50');
    await page.getByTestId('drawing-cad-create').click();
    await page.getByTestId('drawing-cad-task').selectOption('edit');
    const nodes = page.getByTestId('drawing-cad-nodes');
    await nodes.locator('summary').filter({ hasText: /^Bézier nodes/ }).click();
    await nodes.getByRole('button', { name: 'Convert selected geometry to curves', exact: true }).click();
    const original = (await scene(page)).shapes.find((s: any) => s.type === 'cad-bezier');
    await nodes.getByRole('combobox', { name: 'Node', exact: true }).selectOption('1');
    await nodes.locator('summary').filter({ hasText: /^Contour editing$/ }).click();
    await nodes.getByRole('button', { name: 'Break curve at node', exact: true }).click();
    await expect.poll(async () => (await scene(page)).shapes.find((s: any) => s.id === original.id).props.contours.length).toBe(2);
    const join = page.getByTestId('drawing-cad-join');
    await join.locator('summary').click();
    await join.getByRole('button', { name: 'Prepare preview', exact: true }).click();
    await expect(join.getByTestId('drawing-cad-plan').locator('dl').last().locator('dd').first()).toHaveText('0');
    await join.getByRole('combobox', { name: 'Endpoints', exact: true }).selectOption('start-end');
    await expect(join.getByTestId('drawing-cad-apply-plan')).toBeDisabled();
    await join.getByRole('combobox', { name: 'Endpoints', exact: true }).selectOption('nearest');
    await join.getByRole('button', { name: 'Prepare preview', exact: true }).click();
    await join.getByTestId('drawing-cad-apply-plan').click();
    const joined = (await scene(page)).shapes.find((s: any) => s.type === 'cad-bezier');
    expect(joined.props.contours).toEqual(original.props.contours);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes.find((s: any) => s.id === original.id).props.contours.length).toBe(2);
    await page.getByRole('button', { name: 'Toggle read only' }).click();
    await expect(join.getByRole('button', { name: 'Prepare preview', exact: true })).toBeDisabled();
  });
  test(`${mode} keeps task drafts and edits compound curves through the Object menu`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-cad-toggle').click();
    await page.getByTestId('drawing-cad-apply').click();
    const task = page.getByTestId('drawing-cad-task');
    await task.selectOption('draw');
    const panel = page.getByTestId('drawing-cad-panel');
    await panel.locator('summary').filter({ hasText: /^Exact geometry$/ }).click();
    await panel.getByLabel('Width (mm)', { exact: true }).fill('125.5');
    await task.selectOption('files');
    await expect(panel.getByLabel('Width (mm)', { exact: true })).not.toBeVisible();
    await task.selectOption('draw');
    await expect(panel.getByLabel('Width (mm)', { exact: true })).toHaveValue('125.5');
    await page.getByTestId('drawing-cad-create').click();
    await page.locator('[data-drawing-menu="edit"] > summary').click();
    await page.getByTestId('drawing-action-duplicate').click();
    // Select the two drawing objects without selecting the protected order form.
    await page.getByTestId('drawing-objects-toggle').click();
    const rows = page.getByTestId('drawing-object-row').filter({ hasText: 'cad-path' });
    await rows.nth(0).locator('.drawing-object-select').click();
    await rows.nth(1).locator('.drawing-object-select').click({ modifiers: ['Shift'] });
    await page.locator('[data-drawing-menu="object"] > summary').click();
    await page.getByRole('button', { name: 'Combine', exact: true }).click();
    await expect.poll(async () => (await scene(page)).shapes.filter((s: any) => s.type === 'cad-bezier').length).toBe(1);
    const combined = (await scene(page)).shapes.find((s: any) => s.type === 'cad-bezier');
    expect(combined.props.contours.length).toBe(2);
    await page.locator('[data-drawing-menu="object"] > summary').click();
    await page.getByRole('button', { name: 'Break apart', exact: true }).click();
    await expect.poll(async () => (await scene(page)).shapes.filter((s: any) => s.type === 'cad-bezier').length).toBe(2);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes.filter((s: any) => s.type === 'cad-bezier').length).toBe(1);
    if (mode === 'order') expect((await scene(page)).shapes.some((s: any) => s.type === 'order-details')).toBe(true);
  });
  test(`${mode} outlines text, edits nodes and reviews DXF curve options`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-cad-toggle').click();
    await page.getByTestId('drawing-cad-apply').click();
    await page.getByTestId('drawing-cad-task').selectOption('draw');
    const text = page.getByTestId('drawing-cad-text');
    await text.locator('summary').click();
    await text.getByLabel('Text', { exact: true }).fill('BŪVE');
    await text.getByLabel('Outline height (mm)', { exact: true }).fill('40');
    await text.getByRole('button', { name: 'Prepare preview', exact: true }).click();
    await expect(text.getByTestId('drawing-cad-plan')).toBeVisible();
    await text.getByLabel('Outline height (mm)', { exact: true }).fill('50');
    await expect(text.getByTestId('drawing-cad-apply-plan')).toBeDisabled();
    await text.getByRole('button', { name: 'Prepare preview', exact: true }).click();
    await text.getByTestId('drawing-cad-apply-plan').click();
    await expect.poll(async () => (await scene(page)).shapes.filter((s: any) => s.type === 'cad-bezier').length).toBe(1);
    const original = (await scene(page)).shapes.find((s: any) => s.type === 'cad-bezier');
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    expect((await scene(page)).shapes.find((s: any) => s.id === original.id)).toEqual(original);
    await page.getByTestId('drawing-cad-task').selectOption('edit');
    const nodes = page.getByTestId('drawing-cad-nodes');
    await nodes.locator(':scope > summary').click();
    await nodes.getByRole('button', { name: 'Split next segment', exact: true }).click();
    await expect.poll(async () => (await scene(page)).shapes.find((s: any) => s.id === original.id).props.contours[0].nodes.length).toBe(original.props.contours[0].nodes.length + 1);
    await page.getByTestId('drawing-cad-task').selectOption('files');
    await page.getByTestId('drawing-cad-review').click();
    await expect(page.getByTestId('drawing-cad-download')).toBeEnabled();
    await page.getByTestId('drawing-cad-panel').getByRole('combobox', { name: 'Bézier output', exact: true }).selectOption('polyline');
    await expect(page.getByTestId('drawing-cad-download')).toBeDisabled();
    await page.getByTestId('drawing-cad-task').selectOption('files');
    await page.getByTestId('drawing-cad-review').click();
    await expect(page.getByTestId('drawing-cad-download')).toBeEnabled();
    await page.getByTestId('drawing-cad-task').selectOption('edit');
    await page.getByRole('button', { name: 'Toggle read only' }).click();
    await expect(nodes.getByRole('button', { name: 'Update node', exact: true })).toBeDisabled();
    await page.getByTestId('drawing-tools-curves').click();
    await expect(page.getByTestId('drawing-flyout-cad-bezier')).toBeDisabled();
  });
  test(`${mode} imports CAD with units and omission review then shapes the selected contours`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-cad-toggle').click();
    await page.getByTestId('drawing-cad-apply').click();
    const source = '0\nSECTION\n2\nENTITIES\n0\nLWPOLYLINE\n90\n4\n70\n1\n10\n0\n20\n0\n10\n100\n20\n0\n10\n100\n20\n100\n10\n0\n20\n100\n0\nTEXT\n1\nReview omitted annotation\n0\nENDSEC\n0\nEOF\n';
    await page.getByTestId('drawing-cad-task').selectOption('files');
    const intake = page.getByTestId('drawing-cad-import');
    await intake.locator('summary').click();
    await intake.getByLabel('DXF file', { exact: true }).setInputFiles({ name: 'part.dxf', mimeType: 'application/dxf', buffer: Buffer.from(source) });
    await intake.getByRole('button', { name: 'Prepare preview', exact: true }).click();
    await expect(intake.getByTestId('drawing-cad-apply-plan')).toBeDisabled();
    await intake.getByRole('combobox', { name: 'Source unit', exact: true }).selectOption('mm');
    await intake.getByRole('button', { name: 'Prepare preview', exact: true }).click();
    await expect(intake.getByTestId('drawing-cad-apply-plan')).toBeDisabled();
    await intake.getByRole('checkbox', { name: 'I have reviewed and accept the listed omissions.' }).check();
    await intake.getByTestId('drawing-cad-apply-plan').click();
    await page.getByTestId('drawing-cad-task').selectOption('edit');
    const shaping = page.getByTestId('drawing-cad-shaping');
    await shaping.locator('summary').click();
    await shaping.getByRole('combobox', { name: 'Operation', exact: true }).selectOption('offset');
    await shaping.getByLabel('Offset distance (mm)', { exact: true }).fill('5');
    await shaping.getByLabel('Keep source objects', { exact: true }).uncheck();
    await shaping.getByRole('button', { name: 'Prepare preview', exact: true }).click();
    await expect(shaping.getByTestId('drawing-cad-plan')).toContainText('110 × 110');
    await shaping.getByTestId('drawing-cad-apply-plan').click();
    await expect.poll(async () => (await scene(page)).shapes.filter((s: any) => s.type === 'cad-bezier').length).toBe(1);
    if (mode === 'order') expect((await scene(page)).shapes.some((s: any) => s.type === 'order-details')).toBe(true);
  });
  test(`${mode} CAD uses physical units, retains saved geometry and exports exact DXF`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-cad-toggle').click();
    const panel = page.getByTestId('drawing-cad-panel');
    await panel.getByLabel('Drawing scale 1 :', { exact: true }).fill('10');
    await page.getByTestId('drawing-cad-apply').click();
    await expect.poll(async () => (await scene(page)).page.meta.omsCad.scale).toBe(10);
    await page.getByTestId('drawing-cad-task').selectOption('draw');
    await panel.locator('summary').filter({ hasText: /^Exact geometry$/ }).click();
    const geometry = panel.locator('details').filter({ has: page.getByTestId('drawing-cad-create') });
    await geometry.getByRole('spinbutton', { name: 'Width (mm)', exact: true }).fill('1200');
    await geometry.getByRole('spinbutton', { name: 'Height (mm)', exact: true }).fill('600');
    await page.getByTestId('drawing-cad-create').click();
    await expect.poll(async () => (await scene(page)).shapes.filter((s: any) => s.type === 'cad-path').length).toBe(1);
    const saved = await scene(page), panelShape = saved.shapes.find((s: any) => s.type === 'cad-path');
    expect(panelShape.props.points[1].x * 25.4 / 96 * 10).toBeCloseTo(1200, 8);
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    expect((await scene(page)).shapes.find((s: any) => s.id === panelShape.id)).toEqual(panelShape);
    await page.getByTestId('drawing-cad-task').selectOption('document');
    await panel.getByRole('combobox', { name: 'Drawing unit', exact: true }).selectOption('in');
    await page.getByTestId('drawing-cad-apply').click();
    await expect.poll(async () => (await scene(page)).page.meta.omsCad.nudge).toBeCloseTo(1 / 25.4, 8);
    expect((await scene(page)).shapes.find((s: any) => s.id === panelShape.id)).toEqual(panelShape);
    await page.getByTestId('drawing-cad-task').selectOption('files');
    await page.getByTestId('drawing-cad-review').click();
    await expect(page.getByTestId('drawing-cad-report')).toContainText('1200 × 600');
    const downloading = page.waitForEvent('download');
    await page.getByTestId('drawing-cad-download').click();
    const download = await downloading, path = await download.path();
    if (!path) throw new Error('DXF download unavailable');
    const dxf = await readFile(path, 'utf8');
    expect(dxf).toMatch(/\$INSUNITS\r\n70\r\n4/);
    expect(dxf).toContain('LWPOLYLINE'); expect(dxf).toContain('OMS_CLOSED');
    // Settings invalidate the report; no stale file is offered.
    await page.getByTestId('drawing-cad-task').selectOption('document');
    await panel.getByLabel('Drawing scale 1 :', { exact: true }).fill('1');
    await page.getByTestId('drawing-cad-apply').click();
    await expect(page.getByTestId('drawing-cad-download')).toBeDisabled();
    await page.getByTestId('drawing-cad-task').selectOption('files');
    if (mode === 'order') {
      await panel.getByRole('combobox', { name: 'Export scope', exact: true }).selectOption('all');
      await page.getByTestId('drawing-cad-task').selectOption('files');
    await page.getByTestId('drawing-cad-review').click();
      await expect(page.getByTestId('drawing-cad-download')).toBeDisabled();
      await panel.getByRole('checkbox', { name: 'I have reviewed and accept the listed omissions.' }).check();
      await expect(page.getByTestId('drawing-cad-download')).toBeEnabled();
      expect((await scene(page)).shapes.filter((s: any) => s.type === 'order-details')).toEqual(saved.shapes.filter((s: any) => s.type === 'order-details'));
    }
    await page.getByRole('button', { name: 'Toggle read only' }).click();
    await expect(page.getByTestId('drawing-cad-create')).toBeDisabled();
    await expect(page.getByTestId('drawing-cad-apply')).toBeDisabled();
  });
  test(`${mode} CAD polyline closes through pointer input and undoes as one drawing`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await expect(page.getByTestId('drawing-tool-select')).toBeVisible();
    await page.evaluate(() => (window as any).__drawingFixture.emptyArea());
    await page.getByTestId('drawing-tool-cad-polyline').click();
    const viewport = await page.locator('.drawing-viewport').boundingBox();
    if (!viewport) throw new Error('Drawing viewport missing');
    for (const [x, y] of [[80, 100], [280, 100], [280, 250], [80, 100]]) await page.mouse.click(viewport.x + x, viewport.y + y, { delay: 60 });
    await expect.poll(async () => (await scene(page)).shapes.find((s: any) => s.type === 'cad-path')?.props.closed).toBe(true);
    expect((await scene(page)).shapes.find((s: any) => s.type === 'cad-path').props.points).toHaveLength(3);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes.filter((s: any) => s.type === 'cad-path').length).toBe(0);
  });
  test(`${mode} draws a perpendicular to a rotated elliptical arc through Snap options`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-tool-select').waitFor();
    const reference = await page.evaluate(() => {
      const fixture = (window as any).__drawingFixture;
      fixture.emptyArea();
      return fixture.conicTrimSample('ellipseArc');
    });
    await page.getByTestId('drawing-standard-snap').click();
    await page.getByRole('menuitem', { name: 'Snap options…' }).click();
    const options = page.getByTestId('drawing-snap-options');
    await options.getByTestId('drawing-snap-master').check();
    for (const target of ['grid', 'guidelines', 'page', 'endpoints', 'midpoints', 'centers', 'quadrants', 'intersections', 'tangent', 'nearest'])
      await options.getByTestId(`drawing-snap-${target}`).uncheck();
    await options.getByRole('checkbox', { name: 'Perpendicular to edges and curves' }).check();
    await page.getByRole('button', { name: 'Close panel', exact: true }).click();
    await page.getByRole('button', { name: 'More tools: Curves', exact: true }).click();
    await page.getByTestId('drawing-flyout-cad-polyline').click();
    const { start, near } = await page.evaluate(({ center, rotation }) => {
      const fixture = (window as any).__drawingFixture;
      const angle = 38 * Math.PI / 180, rx = 60, ry = 40;
      const x = rx * Math.cos(angle), y = -ry * Math.sin(angle), cos = Math.cos(rotation), sin = Math.sin(rotation);
      const screen = (a: number, b: number) => fixture.pagePoint({ x: center.x + a * cos - b * sin, y: center.y + a * sin + b * cos });
      return { start: screen(x + x / rx ** 2 * 2800, y + y / ry ** 2 * 2800), near: screen(x + 3, y + 3) };
    }, reference);
    await page.mouse.click(start.x, start.y);
    await page.mouse.move(near.x, near.y);
    await expect(page.getByRole('status').filter({ hasText: 'Perpendicular to edges and curves' })).toBeVisible();
    await page.mouse.click(near.x, near.y);
    await page.keyboard.press('Enter');
    const line = (await scene(page)).shapes.find((shape: any) => shape.type === 'cad-path' && !reference.cutters.includes(shape.id));
    expect(line?.props.points).toHaveLength(2);
    const cos = Math.cos(reference.rotation), sin = Math.sin(reference.rotation);
    const [anchor, foot] = line.props.points.map((point: {x: number; y: number}) => {
      const x = line.x + point.x - reference.center.x, y = line.y + point.y - reference.center.y;
      return { x: x * cos + y * sin, y: -x * sin + y * cos };
    });
    expect((foot.x / 60) ** 2 + (foot.y / 40) ** 2).toBeCloseTo(1, 8);
    const tangent = { x: 60 * foot.y / 40, y: -40 * foot.x / 60 };
    const dx = anchor.x - foot.x, dy = anchor.y - foot.y;
    expect((dx * tangent.x + dy * tangent.y) / (Math.hypot(dx, dy) * Math.hypot(tangent.x, tangent.y))).toBeCloseTo(0, 8);
    await page.getByTestId('drawing-undo').click();
    expect((await scene(page)).shapes.some((shape: any) => shape.id === line.id)).toBe(false);
    expect((await scene(page)).shapes.some((shape: any) => shape.id === reference.target)).toBe(true);
  });
  test(`${mode} uses shared drawing controls, numeric history and readonly guards`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await expect(page.getByTestId('drawing-tool-rectangle')).toBeVisible();
    if (mode === 'order') await expect.poll(async () => (await scene(page)).shapes.some((s: any) => s.type === 'order-details')).toBe(true);
    await page.evaluate(() => (window as any).__drawingFixture.emptyArea());
    await drawRectangle(page);
    await page.getByTestId('drawing-colour-red').click();
    await page.getByTestId('drawing-style-fill').selectOption('solid');
    await expect.poll(async () => (await scene(page)).shapes.find((s: any) => s.type === 'geo').props.fill).toBe('solid');
    const width = page.getByTestId('drawing-pick-selection').getByRole('spinbutton', { name: 'Width (px)', exact: true });
    const before = Number(await width.inputValue());
    await width.fill('280'); await width.press('Escape');
    await expect(width).toHaveValue(String(before));
    await width.fill('280'); await width.press('Enter');
    await expect.poll(async () => (await scene(page)).shapes.find((s: any) => s.type === 'geo').props.w).toBeCloseTo(280);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes.find((s: any) => s.type === 'geo').props.w).toBeCloseTo(before);
    await page.getByTestId('drawing-redo').click();
    await page.getByTestId('drawing-objects-toggle').click();
    const row = page.getByTestId('drawing-object-row').filter({ hasText: 'rectangle' });
    await row.getByRole('button', { name: 'Lock object', exact: true }).click();
    await expect(width).toBeDisabled();
    await row.getByRole('button', { name: 'Unlock object', exact: true }).click();
    await expect(width).toBeEnabled();
    const beforeReadonly = JSON.stringify((await scene(page)).shapes);
    await page.getByRole('button', { name: 'Toggle read only' }).click();
    await expect(page.getByTestId('drawing-tool-cad-polyline')).toBeDisabled();
    await expect(page.getByTestId('drawing-colour-red')).toBeDisabled();
    await expect(page.getByTestId('drawing-undo')).toBeDisabled();
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    expect(JSON.stringify((await scene(page)).shapes)).toBe(beforeReadonly);
    if (mode === 'order') expect((await scene(page)).shapes.some((s: any) => s.type === 'order-details')).toBe(true);
  });
  test(`${mode} compact layout retains viewport and translated controls`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await expect(page.getByTestId('drawing-tool-select')).toBeVisible();
    const before = await page.locator('.drawing-viewport').boundingBox();
    await page.getByTestId('drawing-properties-toggle').click();
    await expect(page.getByRole('region', { name: 'Properties', exact: true })).toBeVisible();
    const after = await page.locator('.drawing-viewport').boundingBox();
    expect(after?.width).toBe(before?.width);
    await page.getByRole('button', { name: 'Close panel' }).click();
    await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('ru');
    await expect(page.getByTestId('drawing-properties-toggle')).toHaveAttribute('aria-label', 'Свойства');
    await expect(page.getByTestId('drawing-colour-red')).toHaveAttribute('aria-label', 'Цвет объекта: Красный');
    await page.getByRole('combobox', { name: 'Theme', exact: true }).selectOption('DarkVim');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
  test(`${mode} stock presets and Fit to Sheet create editable copies in one undo step`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.locator('[data-drawing-menu="tools"] > summary').click();
    await page.locator('[data-drawing-menu="tools"]').getByRole('button', { name: 'Page setup', exact: true }).click();
    const setup = page.getByTestId('drawing-page-setup');
    await setup.getByLabel('Size preset', { exact: true }).selectOption('1500 × 3000 mm');
    await expect(setup.getByLabel('Page width (mm)', { exact: true })).toHaveValue('1500');
    await expect(setup.getByLabel('Page height (mm)', { exact: true })).toHaveValue('3000');
    await setup.getByRole('button', { name: 'Apply page setup', exact: true }).click();
    await expect.poll(async () => (await scene(page)).page.meta.omsPageSize).toEqual({ widthMm: 1500, heightMm: 3000 });
    await page.evaluate(() => (window as any).__drawingFixture.selectSheetSample());
    await page.getByTestId('drawing-arrange-toggle').click();
    await page.getByRole('combobox', { name: 'Arrange task', exact: true }).selectOption('repeat');
    const panel = page.getByTestId('drawing-repeat');
    await panel.getByLabel('Layout mode', { exact: true }).selectOption('sheet');
    await panel.getByLabel('Edge margin (mm)', { exact: true }).fill('10');
    await panel.getByRole('button', { name: 'Preview layout', exact: true }).click();
    await expect(panel.getByRole('img', { name: /Sheet layout with the edge margin/ })).toBeVisible();
    await expect(panel.getByText('3 × 3', { exact: true })).toBeVisible();
    const overlay = page.getByTestId('drawing-repeat-overlay');
    await expect(overlay.locator('.drawing-repeat-overlay-copy')).toHaveCount(8);
    await expect(overlay).toHaveCSS('pointer-events', 'none');
    expect((await scene(page)).shapes.filter((s: any) => s.type === 'geo')).toHaveLength(1);
    const showOverlay = panel.getByRole('checkbox', { name: 'Show layout on canvas' });
    await showOverlay.uncheck();
    await expect(overlay).toHaveCount(0);
    await showOverlay.check();
    await expect(overlay.locator('.drawing-repeat-overlay-copy')).toHaveCount(8);
    await page.getByRole('combobox', { name: 'Arrange task', exact: true }).selectOption('align');
    await expect(overlay).toHaveCount(0);
    await page.getByRole('combobox', { name: 'Arrange task', exact: true }).selectOption('repeat');
    await expect(overlay.locator('.drawing-repeat-overlay-copy')).toHaveCount(8);
    await panel.getByLabel('Edge margin (mm)', { exact: true }).fill('11');
    await expect(overlay).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Create copies', exact: true })).toBeDisabled();
    await panel.getByLabel('Edge margin (mm)', { exact: true }).fill('10');
    await panel.getByRole('button', { name: 'Preview layout', exact: true }).click();
    await panel.getByRole('button', { name: 'Create copies', exact: true }).click();
    await expect(overlay).toHaveCount(0);
    await expect.poll(async () => (await scene(page)).shapes.filter((s: any) => s.type === 'geo').length).toBe(9);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes.filter((s: any) => s.type === 'geo').length).toBe(1);
  });
  test(`${mode} staggers step-and-repeat copies with a live preview and one-step undo`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}&corel-editing=1`);
    await page.getByRole('button', { name: 'Load Corel editing example', exact: true }).click();
    await page.getByTestId('drawing-objects-toggle').click();
    await page.getByRole('treeitem', { name: 'Panel B', exact: true }).click();
    await page.getByTestId('drawing-arrange-toggle').click();
    await page.getByRole('combobox', { name: 'Arrange task', exact: true }).selectOption('repeat');
    const panel = page.getByTestId('drawing-repeat');
    await panel.getByLabel('Rows', { exact: true }).fill('2');
    await panel.getByLabel('Columns', { exact: true }).fill('2');
    await panel.getByLabel('Grid pattern').selectOption('rows');
    await panel.getByLabel('Shift (% of pitch)').fill('25');
    await panel.getByRole('button', { name: 'Preview layout' }).click();
    await expect(page.getByTestId('drawing-repeat-overlay').locator('path')).toHaveCount(3);
    const selectedPanelCopies = async () => (await scene(page)).shapes.filter((shape: any) => shape.meta.omsObjectName === 'Panel B');
    await panel.getByRole('button', { name: 'Create copies' }).click();
    await expect.poll(async () => (await selectedPanelCopies()).length).toBe(4);
    const [a, b, c, d] = (await selectedPanelCopies()).sort((a: any, b: any) => a.y - b.y || a.x - b.x);
    expect(c.x - a.x).toBeCloseTo((b.x - a.x) / 4, 6);
    expect(d.x - c.x).toBeCloseTo(b.x - a.x, 6);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await selectedPanelCopies()).length).toBe(1);
  });
  test(`${mode} object aliases and repeat grids preserve artwork and undo as one command`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await expect(page.getByTestId('drawing-tool-rectangle')).toBeVisible();
    if (mode === 'order') await expect.poll(async () => (await scene(page)).shapes.some((s: any) => s.type === 'order-details')).toBe(true);
    await page.evaluate(() => (window as any).__drawingFixture.emptyArea());
    await drawRectangle(page);
    const original = (await scene(page)).shapes.find((shape: any) => shape.type === 'geo');
    await page.getByTestId('drawing-objects-toggle').click();
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
    await page.getByLabel('Object name', { exact: true }).fill('Front panel');
    await page.getByRole('button', { name: 'Apply name', exact: true }).click();
    await expect.poll(async () => (await scene(page)).shapes.find((s: any) => s.id === original.id).meta.omsObjectName).toBe('Front panel');
    expect((await scene(page)).shapes.find((s: any) => s.id === original.id).props).toEqual(original.props);
    await page.getByLabel('Find objects', { exact: true }).fill('Front panel');
    await expect(page.getByTestId('drawing-object-row')).toHaveCount(1);
    await page.getByTestId('drawing-objects-toggle').press('Home');
    await expect(page.getByTestId('drawing-properties-toggle')).toBeFocused();
    await page.getByTestId('drawing-arrange-toggle').click();
    await page.getByRole('combobox', { name: 'Arrange task', exact: true }).selectOption('repeat');
    await page.getByLabel('Rows', { exact: true }).fill('2');
    await page.getByLabel('Columns', { exact: true }).fill('3');
    await page.getByRole('button', { name: 'Preview layout', exact: true }).click();
    await page.getByRole('button', { name: 'Create copies', exact: true }).click();
    await expect.poll(async () => (await scene(page)).shapes.filter((s: any) => s.type === 'geo').length).toBe(6);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes.filter((s: any) => s.type === 'geo').length).toBe(1);
    expect((await scene(page)).shapes.find((s: any) => s.id === original.id).meta.omsObjectName).toBe('Front panel');
  });
}

test('drawing menus retain invalid export options, restore keyboard focus, and export the requested PNG scale', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto('/drawing-workspace.html?mode=idea');
  await expect(page.getByTestId('drawing-tool-rectangle')).toBeVisible();
  const file = page.locator('[data-drawing-menu="file"] > summary');
  const object = page.locator('[data-drawing-menu="object"] > summary');
  await file.click(); await object.click();
  await expect(page.locator('.drawing-menu[open]')).toHaveCount(1);
  await object.press('Escape'); await expect(object).toBeFocused();
  await expect(page.locator('.drawing-menu[open]')).toHaveCount(0);
  const hit = await page.evaluate(() => (window as any).__drawingFixture.pickStack());
  await page.mouse.click(hit.x, hit.y);
  await expect.poll(async () => (await scene(page)).selected.length).toBe(1);
  const selectedScene = await scene(page);
  const shape = selectedScene.shapes.find((item: any) => item.id === selectedScene.selected[0]);
  await file.click();
  await page.locator('[data-drawing-menu="file"] [data-command="export"]').click();
  const dialog = page.getByRole('dialog', { name: 'Export settings' });
  await page.getByLabel('Padding (px)', { exact: true }).fill('1001');
  await expect(page.getByRole('button', { name: 'Export drawing as PNG', exact: true })).toBeDisabled();
  await expect(dialog).toBeVisible();
  await expect(page.getByLabel('Padding (px)', { exact: true })).toHaveValue('1001');
  await expect(dialog.getByRole('status')).toContainText('Check the values');
  await page.getByLabel('Padding (px)', { exact: true }).fill('8');
  await page.getByRole('combobox', { name: 'PNG scale', exact: true }).selectOption('2');
  await page.getByRole('combobox', { name: 'Background', exact: true }).selectOption('transparent');
  await expect(page.getByRole('button', { name: 'Export drawing as PNG', exact: true })).toBeEnabled();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export drawing as PNG', exact: true }).click();
  const download = await downloading;
  const path = await download.path(); if (!path) throw new Error('Download unavailable');
  const png = await readFile(path);
  expect(png.readUInt32BE(16)).toBe(Math.floor((shape.props.w + 16) * 2));
  expect(png.readUInt32BE(20)).toBe(Math.floor((shape.props.h + 16) * 2));
});

for (const mode of ['idea', 'order']) {
  test(`${mode} filters the Objects docker by layer, moves the selection and reveals it`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}&corel-editing=1`);
    await page.getByTestId('drawing-tool-select').waitFor();
    await page.getByRole('button', { name: 'Load Corel editing example', exact: true }).click();
    await page.getByTestId('drawing-objects-toggle').click();
    const objects = page.getByTestId('drawing-objects-panel');
    const tree = objects.getByRole('tree');
    const assign = objects.getByRole('combobox', { name: 'Layer for selection' });
    const show = objects.getByRole('combobox', { name: 'Filter by layer' });
    await tree.getByRole('treeitem', { name: 'Letter A', exact: true }).click();
    await tree.getByRole('treeitem', { name: 'Panel B', exact: true }).click({ modifiers: ['Control'] });
    await assign.selectOption('cut');
    await show.selectOption('layer:cut');
    await expect(tree.getByRole('treeitem')).toHaveCount(2);
    await assign.selectOption('engrave');
    await expect(tree.getByRole('treeitem')).toHaveCount(0);
    await expect(objects.getByText('No objects on this layer.')).toBeVisible();
    await page.getByTestId('drawing-undo').click();
    await expect(tree.getByRole('treeitem')).toHaveCount(2);
    await show.selectOption('layer:bend');
    await objects.getByRole('button', { name: 'Reveal selection' }).click();
    await expect(show).toHaveValue('all');
    await expect(tree.getByRole('treeitem', { name: 'Letter A', exact: true })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: 'Toggle read only', exact: true }).click();
    await expect(assign).toBeDisabled();
    await expect(show).toBeEnabled();
  });
}

for (const mode of ['idea', 'order']) {
  test(`${mode} selects filtered vectors and numbers production parts in one undo`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}&corel-editing=1`);
    await page.getByTestId('drawing-tool-select').waitFor();
    await page.getByRole('button', { name: 'Load Corel editing example', exact: true }).click();
    await page.getByTestId('drawing-objects-toggle').click();
    const objects = page.getByTestId('drawing-objects-panel');
    await objects.getByLabel('Object type').selectOption('vectors');
    await objects.getByRole('searchbox').fill('Panel');
    await objects.getByRole('button', { name: 'Select matches' }).click();
    await expect.poll(async () => (await scene(page)).selected.sort()).toEqual(['shape:corel-b', 'shape:corel-c']);
    const numbering = objects.getByTestId('drawing-object-numbering');
    await numbering.locator('summary').click();
    await numbering.getByLabel('Name prefix').fill('Fascia');
    await numbering.getByLabel('Start number').fill('007');
    await expect(numbering.locator('output')).toContainText('Panel C → Fascia 007');
    await numbering.getByRole('button', { name: 'Apply names' }).click();
    const names = async () => (await scene(page)).shapes.filter((s: any) => /^shape:corel-[bc]$/.test(s.id)).sort((a: any,b: any)=>a.id.localeCompare(b.id)).map((s: any) => s.meta.omsObjectName);
    await expect.poll(names).toEqual(['Fascia 008', 'Fascia 007']);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(names).toEqual(['Panel B', 'Panel C']);
  });
}

import { readFile } from 'node:fs/promises';
import DxfParser, { type IArcEntity, type IEllipseEntity } from 'dxf-parser';
import { expect, test, type Page } from '@playwright/test';

const scene = (page: Page) => page.evaluate(() => (window as any).__drawingFixture.inspect());
const artwork = async (page: Page) => (await scene(page)).shapes.filter((shape: any) => shape.id.startsWith('shape:corel-'));
async function pick(page: Page, id: string, button: 'left' | 'right' = 'left') {
  // Letter A's left strip stays outside the interactive order form at x=24.
  const point = await page.evaluate(id => (window as any).__drawingFixture.point(id, .05, .2), id);
  await page.mouse.click(point.x, point.y, { button });
}
async function load(page: Page, mode: string) {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`/drawing-workspace.html?mode=${mode}&corel-editing=1`);
  await page.getByTestId('drawing-tool-select').waitFor();
  await page.getByRole('button', { name: 'Load Corel editing example', exact: true }).click();
}

for (const mode of ['idea', 'order']) {
  test(`${mode} edits a curve and downloads a native CDR, then restores its sheet on import`, async ({page}) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    await expect.poll(async () => (await scene(page)).selected).toEqual(['shape:corel-a']);
    await page.keyboard.press('ArrowRight');
    await page.getByTestId('drawing-export').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Export CorelDRAW (CDR)…' }).click();
    const panel = page.getByTestId('native-cdr-export');
    await expect(panel).toHaveAttribute('open', '');
    await panel.getByRole('button', { name: 'Prepare preview' }).click();
    const save = panel.getByRole('button', { name: 'Download edited CDR' });
    await expect(save).toBeEnabled();
    const download = page.waitForEvent('download');
    await save.click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('OMS-drawing.cdr');
    const data = await readFile((await file.path())!);
    expect(data.subarray(0, 4).toString()).toBe('RIFF');
    expect(data.subarray(8, 12).toString()).toBe('CDR6');
    expect(data.readUInt32LE(4) + 8).toBe(data.length);
    await page.getByTestId('drawing-undo').click();
    await expect(save).toBeDisabled();

    const beforeImport = await scene(page);
    const existing = beforeImport.shapes.map((shape: { id: string }) => shape.id);
    const config = data.indexOf('mcfg') + 8;
    expect(config).toBeGreaterThan(8);
    const sheet = { widthMm: data.readInt32LE(config + 28) / 10000, heightMm: data.readInt32LE(config + 32) / 10000 };
    let serverConversions = 0;
    await page.route('**/api/canvas/convert-vector?*', route => {
      serverConversions++;
      return route.abort();
    });
    const intake = page.getByTestId('vector-import');
    await intake.locator('input[type=file]').setInputFiles({
      name: file.suggestedFilename(), mimeType: 'application/vnd.corel-draw', buffer: data,
    });
    await intake.getByLabel('Keep the original CDR as a private attachment').uncheck();
    await intake.getByRole('checkbox', {name:'Use source sheet size and original positions'}).check();
    await intake.getByRole('button', {name:'Prepare preview',exact:true}).click();
    await intake.getByTestId('vector-apply').click();
    const reimported = () => scene(page).then(state => state.shapes.filter(
      (shape: { id: string; type: string }) => !existing.includes(shape.id) && shape.type === 'cad-bezier'));
    await expect.poll(async () => (await reimported()).length).toBe(1);
    const contours = (await reimported())[0].props.contours;
    expect(contours).toHaveLength(2);
    const min = (axis: 'x' | 'y') => Math.min(...contours.flatMap((c: {nodes: {x: number; y: number}[]}) => c.nodes.map(p => p[axis])));
    const pxPerMm = 96 / 25.4;
    expect(min('x')).toBeCloseTo((sheet.widthMm * pxPerMm - 160) / 2, 2);
    expect(min('y')).toBeCloseTo((sheet.heightMm * pxPerMm - 100) / 2, 2);
    expect((await scene(page)).page.meta.omsPageSize).toEqual(sheet);
    expect(serverConversions).toBe(0);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await reimported()).length).toBe(0);
    expect((await scene(page)).page.meta.omsPageSize).toEqual(beforeImport.page.meta.omsPageSize);
  });

  test(`${mode} assigns independent process and spot print inks to a sign outline`, async ({page}) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    const objectMenu = page.locator('[data-drawing-menu="object"]');
    await objectMenu.locator(':scope > summary').click();
    await objectMenu.locator('[data-drawing-submenu="appearance"] > summary').click();
    await objectMenu.locator('[data-command="printInks"]').click();
    const panel = page.getByTestId('drawing-print-inks');
    await expect(panel.getByLabel('Apply ink to')).toHaveValue('fill');
    for (const [label, value] of [['Cyan (%)','15.5'],['Magenta (%)','10'],['Yellow (%)','0'],['Black (%)','25']]) {
      await panel.getByRole('spinbutton', {name: label, exact: true}).fill(value);
    }
    await panel.getByRole('button', {name:'Apply ink',exact:true}).click();
    const paint = async () => (await artwork(page)).find((shape: any) => shape.id === 'shape:corel-a').meta.omsVectorPaint;
    await expect.poll(async () => (await paint()).fillInk).toEqual({kind:'process', c:15.5, m:10, y:0, k:25});
    await panel.getByLabel('Apply ink to').selectOption('stroke');
    await panel.getByLabel('Ink model').selectOption('spot');
    await panel.getByLabel('Plate name').fill('White underbase');
    await panel.getByLabel('Tint (%)').fill('72.5');
    await panel.getByRole('button', {name:'Apply ink',exact:true}).click();
    await expect.poll(async () => (await paint()).strokeInk).toMatchObject({kind:'spot', name:'White underbase', tint:72.5});
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    expect((await paint()).strokeInk.name).toBe('White underbase');
    expect((await paint()).fillInk.c).toBe(15.5);
  });

  test(`${mode} fits existing lettering to a circle from the Text menu`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}&text=1`);
    await page.getByTestId('drawing-tool-select').waitFor();
    await page.getByRole('button', { name: 'Load text example' }).click();
    await page.getByRole('button', { name: 'Load snapping example' }).click();
    await page.getByTestId('drawing-objects-toggle').click();
    const tree = page.getByTestId('drawing-object-tree');
    await tree.getByRole('treeitem', { name: 'Sign title', exact: true }).click();
    await tree.getByRole('treeitem', { name: 'Circular reference', exact: true }).click({ modifiers: ['Control'] });
    await page.locator('[data-drawing-menu="text"] > summary').click();
    await page.locator('[data-drawing-menu="text"]').getByRole('button', { name: 'Fit text to path…', exact: true }).click();

    const panel = page.getByTestId('drawing-cad-text');
    await expect(panel.getByLabel('Text source')).toHaveValue('fitPath');
    await expect(panel.getByText('REKLĀMA · Circular reference')).toBeVisible();
    await panel.getByLabel('Reverse path direction').check();
    await panel.getByLabel('Distance from path (mm)').fill('3');
    await panel.getByRole('button', { name: 'Prepare preview' }).click();
    await panel.getByTestId('drawing-cad-apply-plan').click();
    const after = await scene(page);
    const result = after.shapes.find((s: any) => s.id === after.selected[0]);
    expect(result.type).toBe('cad-bezier');
    expect(result.meta.omsSourceText).toBe('REKLĀMA');
    expect(result.meta.omsTextGuide).toMatchObject({ guideId: 'shape:snap-circle', reverse: true, closed: true });
    expect(result.meta.omsTextGuide.distanceMm).toBeCloseTo(3, 7);
    expect(after.shapes.some((s: any) => s.id === 'shape:text-one')).toBe(true);
    expect(after.shapes.some((s: any) => s.id === 'shape:snap-circle')).toBe(true);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes.some((s: any) => s.id === result.id)).toBe(false);
  });

  test(`${mode} copies calibrated selection measurements including holes from the status bar`, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    await expect.poll(async () => (await scene(page)).selected).toEqual(['shape:corel-a']);
    await page.getByTestId('drawing-status-length').click();
    const details = page.getByTestId('drawing-selection-measurements');
    const scale = 25.4 / 96;
    const perimeter = `${((2 * (160 + 100) + 2 * (50 + 30)) * scale).toFixed(2)} mm`;
    const area = `${((160 * 100 - 50 * 30) * scale ** 2).toFixed(2)} mm²`;
    await expect(details.getByTestId('drawing-measurement-perimeter')).toHaveText(perimeter);
    await expect(details.getByTestId('drawing-measurement-area')).toHaveText(area);
    await expect(details.getByTestId('drawing-measurement-closed')).toHaveText('2');
    await page.getByRole('button', { name: 'Toggle read only' }).click();
    await details.getByRole('button', { name: 'Copy measurements' }).click();
    await expect(details.getByRole('status')).toHaveText('Measurements copied');
    const report = await page.evaluate(() => navigator.clipboard.readText());
    expect(report).toContain('Selection measurements · Letter A');
    expect(report).toContain('Perimeter\t' + perimeter);
    expect(report).toContain('Enclosed area\t' + area);
  });

  test(`${mode} draws a knife blade on the canvas, previews the cut and undoes both pieces together`, async ({ page }) => {
    await load(page, mode);
    const before = await scene(page);
    await page.evaluate(() => (window as any).__drawingFixture.viewAt({ x: 60, y: 40 }, 1.5));
    await page.getByTestId('drawing-tool-knife').click();
    await pick(page, 'shape:corel-a');
    await expect.poll(async () => (await scene(page)).selected).toEqual(['shape:corel-a']);
    const [start, end] = await page.evaluate(() => [{ x: 11, y: -20 }, { x: 11, y: 125 }].map(p => (window as any).__drawingFixture.pagePoint(p)));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    if (mode === 'order') await page.mouse.up();
    await page.mouse.move(end.x, end.y, { steps: 5 });
    await expect(page.getByTestId('drawing-knife-blade')).toHaveCount(1);
    expect((await scene(page)).shapes).toEqual(before.shapes);
    if (mode === 'order') await page.mouse.down();
    await page.mouse.up();
    const panel = page.getByTestId('drawing-cad-knife');
    await expect(panel.getByTestId('drawing-cad-apply-plan')).toBeEnabled();
    expect((await scene(page)).shapes).toEqual(before.shapes);
    await panel.getByTestId('drawing-cad-apply-plan').click();
    await expect.poll(async () => (await scene(page)).selected.length).toBe(2);
    const after = await scene(page);
    expect(after.shapes.length).toBe(before.shapes.length + 1);
    expect(after.shapes.filter((s: any) => after.selected.includes(s.id)).map((s: any) => s.meta.omsObjectName).sort()).toEqual(['Letter A (1)', 'Letter A (2)']);
    await page.getByTestId('drawing-undo').click();
    expect((await artwork(page)).sort((a: any, b: any) => a.id.localeCompare(b.id))).toEqual(before.shapes.filter((s: any) => s.id.startsWith('shape:corel-')).sort((a: any, b: any) => a.id.localeCompare(b.id)));
  });

  test(`${mode} distributes from Pick and Arrange and centres a layout in one undo`, async ({page}) => {
    await load(page, mode);
    await page.locator('[data-drawing-menu="tools"] > summary').click();
    await page.locator('[data-drawing-menu="tools"]').getByRole('button', {name:'Page setup',exact:true}).click();
    const setup = page.getByTestId('drawing-page-setup');
    await setup.getByLabel('Page width (mm)', {exact:true}).fill('254');
    await setup.getByLabel('Page height (mm)', {exact:true}).fill('127');
    await setup.getByRole('button', {name:'Apply page setup',exact:true}).click();
    await expect.poll(async () => (await scene(page)).page.meta.omsPageSize).toEqual({widthMm:254,heightMm:127});
    await pick(page, 'shape:corel-a');
    await page.keyboard.press('ArrowRight');
    const before = await artwork(page);
    const left = before.find((s:any) => s.id === 'shape:corel-a').x;
    expect(left).toBeGreaterThan(0);
    await page.getByTestId('drawing-objects-toggle').click();
    const tree = page.getByTestId('drawing-object-tree');
    await tree.getByRole('treeitem', {name:'Letter A',exact:true}).click();
    await tree.getByRole('treeitem', {name:'Panel B',exact:true}).click({modifiers:['Control']});
    const quick = page.getByTestId('drawing-pick-distribute-horizontal');
    await expect(quick).toHaveCount(0);
    await tree.getByRole('treeitem', {name:'Panel C',exact:true}).click({modifiers:['Control']});
    const middle = async () => (await artwork(page)).find((s:any) => s.id === 'shape:corel-b').x;
    await quick.click();
    await expect.poll(middle).toBeCloseTo((left+400)/2, 5);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => artwork(page)).toEqual(before);
    await page.getByTestId('drawing-pick-arrange').click();
    const panel = page.getByTestId('drawing-arrangement');
    const horizontal = panel.getByRole('button', {name:'Distribute horizontally',exact:true});
    for (const edge of ['start','end']) {
      await panel.getByLabel('Spacing method').selectOption(edge);
      await horizontal.click();
      await expect.poll(middle).toBeCloseTo((left+400)/2, 5);
      await page.getByTestId('drawing-undo').click();
      await expect.poll(middle).toBe(200);
    }
    await panel.getByLabel('Spacing method').selectOption('page-gaps');
    await expect(panel.getByText('Angled distribution', {exact:true})).toHaveCount(0);
    await horizontal.click();
    const positions = async () => (await artwork(page)).sort((a:any,b:any)=>a.x-b.x).map((s:any)=>[Math.round(s.x),Math.round(s.y)]);
    await expect.poll(positions).toEqual([[120,0],[400,0],[680,0]]);
    // The last docker operation supersedes Pick's equal gaps command.
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => artwork(page)).toEqual(before);
    await page.keyboard.press('Control+r');
    await expect.poll(positions).toEqual([[120,0],[400,0],[680,0]]);
    await page.keyboard.press('p');
    await expect.poll(positions).toEqual([[120,190],[400,190],[680,190]]);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(positions).toEqual([[120,0],[400,0],[680,0]]);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => artwork(page)).toEqual(before);
  });

  test(`${mode} spaces artwork along a guideline angle with a measured gap and one undo`, async ({ page }) => {
    await load(page, mode);
    await page.getByTestId('drawing-objects-toggle').click();
    const tree = page.getByTestId('drawing-object-tree');
    await tree.getByRole('treeitem', { name: 'Letter A', exact: true }).click();
    await tree.getByRole('treeitem', { name: 'Panel B', exact: true }).click({ modifiers: ['Control'] });
    await page.getByTestId('drawing-guides-toggle').click();
    await page.getByTestId('drawing-guide-add-axis').selectOption('angle');
    await page.getByTestId('drawing-guide-add').click();
    await page.getByTestId('drawing-arrange-toggle').click();
    await page.getByRole('combobox', { name: 'Arrange task', exact: true }).selectOption('align');
    const panel = page.getByTestId('drawing-arrangement');
    await panel.getByLabel('Spacing method').selectOption('exact');
    await panel.getByLabel('Gap (mm)', { exact: true }).fill('12.7');
    await panel.getByText('Angled distribution', { exact: true }).click();
    const angle = panel.getByLabel('Travel angle (°)');
    await angle.fill('');
    await expect(page.getByTestId('drawing-arrange-at-angle')).toBeDisabled();
    await panel.getByRole('button', { name: /Use selected guideline angle/ }).click();
    await expect(angle).toHaveValue('45');
    const before = await artwork(page);
    await page.getByTestId('drawing-arrange-at-angle').click();
    await expect(panel.getByRole('status')).toContainText('12.7');
    const after = await artwork(page);
    const first = after.find((shape: any) => shape.id === 'shape:corel-a');
    const second = after.find((shape: any) => shape.id === 'shape:corel-b');
    expect(first).toEqual(before.find((shape: any) => shape.id === first.id));
    // 45-degree travel projects both corners of these 160 x 100 rectangular outlines.
    expect((second.x - second.y - 160 - 100) * Math.SQRT1_2).toBeCloseTo(48, 5);
    expect(second.x + second.y).toBeCloseTo(200, 5);
    await page.getByTestId('drawing-undo').click();
    expect(await artwork(page)).toEqual(before);
  });

  test(`${mode} changes all selected node types in one undo and keeps Ctrl+D inside Shape mode`, async ({ page }) => {
    await load(page, mode);
    await page.getByTestId('drawing-objects-toggle').click();
    await page.getByTestId('drawing-object-tree').getByRole('treeitem', { name: 'Letter A', exact: true }).click();
    await page.getByTestId('drawing-tool-nodes').click();
    await page.getByTestId('drawing-property-node-arrange').click();
    await page.getByTestId('drawing-cad-node-arrange').getByRole('button', { name: 'Select all nodes', exact: true }).click();
    const before = await artwork(page), count = (await scene(page)).shapes.length;
    const smooth = page.getByTestId('drawing-nodes-smooth');
    await smooth.click();
    await expect(smooth).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('drawing-node-selection-count')).toContainText('8');
    const modes = async () => (await artwork(page)).find((s: any) => s.id === 'shape:corel-a')
      .props.contours.flatMap((c: any) => c.nodes.map((n: any) => n.mode));
    await expect.poll(modes).toEqual(Array(8).fill('smooth'));
    await page.keyboard.press('Control+d');
    await expect.poll(async () => (await scene(page)).shapes.length).toBe(count);
    await expect(smooth).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => artwork(page)).toEqual(before);
  });

  test(`${mode} samples CAD appearance and paints more than one object without changing selection`, async ({ page }) => {
    await load(page, mode);
    const before = await artwork(page);
    const paint = async (id: string) => (await artwork(page)).find((shape: any) => shape.id === id).meta.omsVectorPaint;
    await page.getByTestId('drawing-tool-eyedropper').click();
    await pick(page, 'shape:corel-a');
    await expect(page.getByTestId('eyedropper-source')).toHaveText('Letter A');
    await expect(page.getByTestId('eyedropper-apply')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('eyedropper-outline').uncheck();
    await pick(page, 'shape:corel-b');
    await expect.poll(async () => (await paint('shape:corel-b'))?.fill).toBe('#2563eb');
    expect((await paint('shape:corel-b')).stroke).not.toBe('#172554');
    await page.getByTestId('eyedropper-outline').check();
    await pick(page, 'shape:corel-c');
    await expect.poll(async () => (await paint('shape:corel-c'))?.stroke).toBe('#172554');
    expect((await scene(page)).selected).toEqual([]);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await scene(page)).tool).toBe('select');
    await page.getByTestId('drawing-undo').click();
    await expect.poll(() => paint('shape:corel-c')).toBeUndefined();
    await page.getByTestId('drawing-undo').click();
    await expect.poll(() => artwork(page)).toEqual(before);
  });

  test(`${mode} copies just the fill through the object context menu`, async ({ page }) => {
    await load(page, mode);
    const before = await artwork(page);
    await pick(page, 'shape:corel-a', 'right');
    await page.getByTestId('context-menu-sub-trigger.oms-appearance').hover();
    await page.getByTestId('context-menu.oms-copy-appearance').click();
    await pick(page, 'shape:corel-b', 'right');
    await page.getByTestId('context-menu-sub-trigger.oms-appearance').hover();
    await page.getByTestId('context-menu.oms-apply-fill').click();
    await expect.poll(async () => (await artwork(page)).find((s: any) => s.id === 'shape:corel-b')
      .meta.omsVectorPaint?.fill).toBe('#2563eb');
    await page.getByTestId('drawing-undo').click();
    await expect.poll(() => artwork(page)).toEqual(before);
  });

  test(`${mode} makes a calibrated guide layout around selected artwork in one undo`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    const before = await artwork(page);
    const count = async () => (await scene(page)).page.meta.omsGuides?.guides?.length ?? 0;
    const initial = await count();
    await page.getByTestId('drawing-guides-toggle').click();
    await page.getByTestId('drawing-guide-layout').locator('summary').click();
    await page.getByTestId('drawing-guide-layout-source').selectOption('selection');
    await page.getByTestId('drawing-guide-layout-left').fill('2');
    await page.getByTestId('drawing-guide-layout-columnGap').fill('1');
    await page.getByTestId('drawing-guide-layout-rowGap').fill('1');
    await expect(page.getByTestId('drawing-guide-layout-preview')).toBeVisible();
    const add = page.getByTestId('drawing-guide-layout-add');
    await add.click();
    await expect.poll(count).toBe(initial + 8);
    await expect(add).toBeDisabled();
    expect(await artwork(page)).toEqual(before);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(count).toBe(initial);
  });

  test(`${mode} rotates one contour about the centre in Shape mode`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    const before = await artwork(page);
    const contours = async () => (await artwork(page)).find((s: any) => s.id === 'shape:corel-a').props.contours;
    const hole = (await contours())[1];
    await page.getByTestId('drawing-tool-nodes').click();
    await page.getByTestId('drawing-node-selection').selectOption('contour');
    await page.getByTestId('drawing-property-node-arrange').click();
    await page.getByTestId('node-arrange-action').selectOption('rotate');
    await page.getByTestId('node-transform-pivot').selectOption('center');
    await page.getByTestId('node-transform-angle').fill('90');
    await page.getByTestId('node-arrange-preview').click();
    await expect(page.getByTestId('node-transform-origin')).toBeVisible();
    await page.getByTestId('node-arrange-apply').click();
    await expect.poll(async () => (await contours())[0].nodes[0].x).toBeCloseTo(30);
    expect((await contours())[0].nodes[0].y).toBeCloseTo(130);
    expect((await contours())[1]).toEqual(hole);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(() => artwork(page)).toEqual(before);
  });

  test(`${mode} mirrors a copy around the right Pick reference and keeps the original`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    const before = await artwork(page), count = (await scene(page)).shapes.length;
    await page.getByTestId('drawing-pick-selection').getByRole('radio').nth(5).click();
    await page.getByTestId('drawing-pick-flip-horizontal').click({ modifiers: ['Shift'] });
    await expect.poll(async () => (await scene(page)).shapes.length).toBe(count + 1);
    const { selected } = await scene(page);
    expect(selected).toHaveLength(1);
    expect(selected[0]).not.toBe('shape:corel-a');
    const bounds = await page.evaluate(id => (window as any).__drawingFixture.bounds(id), selected[0]);
    expect(bounds.x).toBeCloseTo(160);
    expect(bounds.w).toBeCloseTo(160);
    expect(await artwork(page)).toEqual(before);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes.length).toBe(count);
  });

  test(`${mode} filters compound nodes and rejects a stale multi-corner preview`, async ({ page }) => {
    await load(page, mode);
    await page.getByTestId('drawing-objects-toggle').click();
    await page.getByTestId('drawing-object-tree').getByRole('treeitem', { name: 'Letter A', exact: true }).click();
    const before = await artwork(page);
    await page.getByTestId('drawing-tool-nodes').click();
    const filter = page.getByTestId('drawing-node-selection');
    await filter.selectOption('all');
    await expect(page.getByTestId('drawing-node-selection-count')).toContainText('8');
    await filter.selectOption('contour');
    await expect(page.getByTestId('drawing-node-selection-count')).toContainText('4');
    await filter.selectOption('invert');
    await page.getByTestId('drawing-property-node-corners').click();
    const panel = page.getByTestId('vector-corners');
    await expect(panel.getByTestId('corner-scope')).toHaveValue('selected');
    await expect(panel.getByTestId('corner-targets')).toContainText('4');
    await panel.getByLabel('Corner type', { exact: true }).selectOption('chamfer');
    await panel.getByTestId('corner-preview').click();
    await panel.getByTestId('corner-inspect').selectOption('2');
    const apply = panel.getByTestId('vector-apply');
    await expect(apply).toBeEnabled();
    await filter.selectOption('invert');
    await expect(apply).toBeDisabled();
    expect(await artwork(page)).toEqual(before);
    await panel.getByTestId('corner-preview').click();
    await apply.click();
    await expect.poll(async () => (await artwork(page)).find((shape: any) => shape.id === 'shape:corel-a')
      .props.contours.map((c: any) => c.nodes.length)).toEqual([8, 4]);
    await expect(page.getByTestId('drawing-node-selection-count')).toContainText('4');
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => artwork(page)).toEqual(before);
  });

  test(`${mode} divides the active edge by length and clears the node inspector safely`, async ({ page }) => {
    await load(page, mode);
    await page.getByTestId('drawing-objects-toggle').click();
    await page.getByTestId('drawing-object-tree').getByRole('treeitem', { name: 'Letter A', exact: true }).click();
    const before = await artwork(page);
    await page.getByTestId('drawing-tool-nodes').click();
    await page.getByTestId('drawing-property-node-coordinates').click();
    const panel = page.getByTestId('drawing-cad-nodes');
    await panel.getByTestId('node-division-method').selectOption('parts');
    const parts = panel.getByTestId('node-division-value'), apply = panel.getByTestId('node-division-apply');
    await parts.fill('2.5');
    await expect(apply).toBeDisabled();
    await parts.fill('4');
    await expect(panel.getByTestId('node-division-length')).toContainText('10.5833 mm');
    await parts.press('Enter');
    await expect.poll(async () => (await artwork(page)).find((shape: any) => shape.id === 'shape:corel-a')
      .props.contours[0].nodes.slice(1, 4).map((n: any) => n.x)).toEqual([40, 80, 120]);
    await expect(page.getByTestId('drawing-node-selection-count')).toContainText('3');
    await page.getByTestId('drawing-node-selection').selectOption('clear');
    await expect(page.getByTestId('drawing-property-node-corners')).toBeDisabled();
    await expect(apply).toHaveCount(0);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => artwork(page)).toEqual(before);
  });

  test(`${mode} drags graph paper with single shared cuts, can cancel, and undoes the grouped grid`, async ({ page }) => {
    await load(page, mode);
    await page.evaluate(() => (window as any).__drawingFixture.emptyArea());
    const box = (await page.locator('.tl-canvas').boundingBox())!;
    const x = Math.round(box.x + box.width * .3), y = Math.round(box.y + box.height * .35);
    await page.mouse.click(x, y);
    const before = (await scene(page)).shapes;
    await page.keyboard.press('d');
    await expect(page.getByTestId('graph-paper-controls')).toBeVisible();
    await page.getByTestId('graph-paper-columns').fill('3');
    await page.getByTestId('graph-paper-rows').fill('2');
    await page.getByTestId('graph-paper-output').selectOption('lines');
    const drag = async () => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 240, y + 120, { steps: 6 });
      await expect(page.getByTestId('graph-paper-overlay')).toHaveCount(1);
      expect((await scene(page)).shapes).toEqual(before);
    };
    await drag();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(page.getByTestId('graph-paper-overlay')).toHaveCount(0);
    expect((await scene(page)).shapes).toEqual(before);
    await page.getByTestId('drawing-tools-shapes').click();
    await page.getByTestId('drawing-flyout-cad-graph-paper').click();
    await drag();
    await page.mouse.up();
    await expect.poll(async () => (await scene(page)).shapes.length).toBe(before.length + 5);
    const { shapes, selected } = await scene(page);
    const group = shapes.find((s: any) => s.id === selected[0]);
    expect(group.type).toBe('group');
    const paths = shapes.filter((s: any) => s.parentId === group.id && s.type === 'cad-path');
    expect(paths).toHaveLength(4);
    expect(paths.filter((s: any) => s.props.closed)).toHaveLength(1);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes).toEqual(before);
  });

  test(`${mode} places graph paper with exact millimetre cell sizes and gaps`, async ({ page }) => {
    await load(page, mode);
    await page.evaluate(() => (window as any).__drawingFixture.emptyArea());
    await page.getByTestId('drawing-tools-shapes').click();
    await page.getByTestId('drawing-flyout-cad-graph-paper').click();
    await page.getByTestId('graph-paper-fixed').check();
    for (const [field, value] of Object.entries({ columns: '3', rows: '2', gapX: '2', gapY: '4', width: '30', height: '20' }))
      await page.getByTestId('graph-paper-' + field).fill(value);
    const box = (await page.locator('.tl-canvas').boundingBox())!;
    const x = Math.round(box.x + box.width * .25), y = Math.round(box.y + box.height * .3);
    await page.mouse.move(x, y);
    await expect(page.getByTestId('graph-paper-size')).toContainText('94 × 44 mm');
    await page.mouse.click(x, y);
    await expect.poll(async () => (await scene(page)).selected.length).toBe(1);
    const id = (await scene(page)).selected[0];
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    const { shapes } = await scene(page);
    const paths = shapes.filter((s: any) => s.parentId === id);
    expect(paths).toHaveLength(6);
    expect(paths.every((s: any) => s.type === 'cad-path' && s.props.closed)).toBe(true);
    const mm = (px: number) => px * 25.4 / 96;
    expect(mm(paths[0].props.points[2].x)).toBeCloseTo(30);
    expect(mm(paths[0].props.points[2].y)).toBeCloseTo(20);
    const xs = paths.map((s: any) => s.x), ys = paths.map((s: any) => s.y);
    expect(mm(Math.max(...xs) - Math.min(...xs))).toBeCloseTo(64);
    expect(mm(Math.max(...ys) - Math.min(...ys))).toBeCloseTo(24);
    await page.getByRole('button', { name: 'Toggle read only', exact: true }).click();
    await page.getByTestId('drawing-tools-shapes').click();
    await expect(page.getByTestId('drawing-flyout-cad-graph-paper')).toBeDisabled();
    await expect(page.getByTestId('drawing-flyout-block-arrow')).toBeDisabled();
  });

  test(`${mode} creates an editable double-headed arrow from the Shapes flyout`, async ({ page }) => {
    await load(page, mode);
    const before = (await scene(page)).shapes;
    await page.getByTestId('drawing-tools-shapes').click();
    await page.getByTestId('drawing-flyout-block-arrow').click();
    await expect(page.getByTestId('parametric-kind')).toHaveValue('block-arrow');
    await page.getByTestId('parametric-direction').selectOption('vertical');
    await page.getByTestId('parametric-headLength').fill('30');
    await page.getByTestId('parametric-preview').click();
    await page.getByTestId('parametric-shaftWidth').fill('20');
    await expect(page.getByTestId('parametric-apply')).toBeDisabled();
    await page.getByTestId('parametric-preview').click();
    await page.getByTestId('parametric-apply').click();
    await expect.poll(async () => (await scene(page)).shapes.length).toBe(before.length + 1);
    const { shapes, selected } = await scene(page);
    const arrow = shapes.find((s: any) => s.id === selected[0]);
    expect(arrow.type).toBe('cad-bezier');
    expect(arrow.props.contours).toHaveLength(1);
    expect(arrow.props.contours[0].closed).toBe(true);
    expect(arrow.props.contours[0].nodes).toHaveLength(10);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes).toEqual(before);
  });

  test(`${mode} fits rows of centre guides to a selected plate and undoes them as a set`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    const count = async () => (await scene(page)).page.meta.omsGuides?.guides?.length ?? 0;
    const before = await count();
    await page.getByTestId('drawing-guides-toggle').click();
    const field = (name: string) => page.getByTestId('drawing-guide-layout-' + name);
    await page.getByTestId('drawing-guide-layout').locator('summary').click();
    await field('source').selectOption('selection');
    await field('mode').selectOption('fixed');
    await field('cellWidth').fill('12');
    await field('cellHeight').fill('10');
    await field('columnGap').fill('1');
    await field('rowGap').fill('2');
    await field('anchor').selectOption('bottom-right');
    await field('placement').selectOption('centers');
    await expect(field('counts')).toHaveText('3 × 2');
    await field('add').click();
    await expect.poll(count).toBe(before + 5);
    await expect(field('add')).toBeDisabled();
    await page.getByTestId('drawing-undo').click();
    await expect.poll(count).toBe(before);
  });

  test(`${mode} turns a page layout into cut lines without adding any guides`, async ({ page }) => {
    await load(page, mode);
    await page.locator('[data-drawing-menu="tools"] > summary').click();
    await page.locator('[data-drawing-menu="tools"]').getByRole('button', { name: 'Page setup', exact: true }).click();
    const setup = page.getByTestId('drawing-page-setup');
    await setup.getByLabel('Page width (mm)', { exact: true }).fill('250');
    await setup.getByLabel('Page height (mm)', { exact: true }).fill('130');
    await setup.getByRole('button', { name: 'Apply page setup', exact: true }).click();
    await expect.poll(async () => (await scene(page)).page.meta.omsPageSize).toEqual({ widthMm: 250, heightMm: 130 });
    const before = await scene(page);
    await page.getByTestId('drawing-guides-toggle').click();
    await page.getByTestId('drawing-guide-layout').locator('summary').click();
    const field = (name: string) => page.getByTestId('drawing-guide-layout-' + name);
    await field('source').selectOption('page');
    await field('left').fill('5');
    await field('mode').selectOption('fixed');
    await field('cellWidth').fill('80');
    await field('cellHeight').fill('60');
    await expect(field('counts')).toHaveText('3 × 2');
    await field('draw').click();
    await expect.poll(async () => (await scene(page)).shapes.length).toBe(before.shapes.length + 5);
    const after = await scene(page);
    expect(after.page.meta.omsGuides).toEqual(before.page.meta.omsGuides);
    const bounds = await page.evaluate(id => (window as any).__drawingFixture.bounds(id), after.selected[0]);
    expect(bounds.x * 25.4 / 96).toBeCloseTo(5);
    expect(bounds.y * 25.4 / 96).toBeCloseTo(5);
    expect(bounds.w * 25.4 / 96).toBeCloseTo(240);
    expect(bounds.h * 25.4 / 96).toBeCloseTo(120);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes).toEqual(before.shapes);
  });

  test(`${mode} finds other paths without the reference or any order forms`, async ({ page }) => {
    await load(page, mode);
    const before = (await scene(page)).shapes;
    await page.getByTestId('drawing-objects-toggle').click();
    await page.getByTestId('drawing-object-tree').getByRole('treeitem', { name: 'Panel B', exact: true }).click();
    const edit = page.locator('[data-drawing-menu="edit"]');
    await edit.locator(':scope > summary').click();
    await edit.locator('[data-drawing-submenu="selection"] > summary').click();
    await edit.locator('[data-command="selectSame"]').click();
    await page.getByTestId('select-same-preview').click();
    await page.getByTestId('select-same-includeReference').uncheck();
    await page.getByTestId('select-same-replace').click();
    await expect.poll(async () => (await scene(page)).selected).toEqual(['shape:corel-c']);
    expect((await scene(page)).shapes).toEqual(before);
  });

  test(`${mode} saves a detail with the page and travels both ways through zoom history`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    await page.keyboard.press('Control+F2');
    const panel = page.getByTestId('drawing-views-panel');
    const zoom = page.locator('.drawing-zoom select');
    await expect(panel).toBeVisible();
    await zoom.selectOption('0.1');
    await panel.getByTestId('drawing-view-name').fill('Return to detail');
    await panel.getByTestId('drawing-view-save').click();
    await expect(panel.getByTestId('drawing-view-row')).toContainText('Return to detail');
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    await zoom.selectOption('0.25');
    await zoom.selectOption('view:0');
    await expect(zoom).toHaveValue('0.1');
    await zoom.selectOption('previous');
    await expect(zoom).toHaveValue('0.25');
    await zoom.selectOption('next');
    await expect(zoom).toHaveValue('0.1');
    await page.getByRole('button', { name: 'Toggle read only', exact: true }).click();
    await expect(panel.getByTestId('drawing-view-save')).toHaveCount(0);
    await zoom.selectOption('0.5');
    await panel.getByRole('button', { name: 'Return to detail', exact: true }).click();
    await expect(zoom).toHaveValue('0.1');
  });

  test(`${mode} spaces selected nodes between two fixed endpoints in Shape mode`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    const before = await artwork(page);
    const contours = async () => (await artwork(page)).find((s: any) => s.id === 'shape:corel-a').props.contours;
    const hole = (await contours())[1];
    await page.getByTestId('drawing-tool-nodes').click();
    await page.getByTestId('drawing-property-node-arrange').click();
    const selection = page.getByTestId('node-arrange-selection');
    await selection.selectOption([]);
    await selection.selectOption(['0:0', '0:1', '0:2']);
    await page.getByTestId('node-arrange-action').selectOption('spaceLine');
    await page.getByTestId('node-arrange-preview').click();
    await expect(page.getByTestId('node-arrange-line')).toBeVisible();
    expect(await artwork(page)).toEqual(before);
    await page.getByTestId('node-arrange-apply').click();
    await expect.poll(async () => (await contours())[0].nodes[1]).toMatchObject({ x: 80, y: 50 });
    expect((await contours())[1]).toEqual(hole);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(() => artwork(page)).toEqual(before);
  });

  test(`${mode} fits three clockwise copies to an arc through the Effects menu`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    const before = await scene(page);
    await page.locator('[data-drawing-menu="effects"] > summary').click();
    await page.locator('[data-drawing-menu="effects"] [data-command="radial"]').click();
    const panel = page.locator('[data-testid="drawing-radial"]:visible');
    await panel.getByTestId('drawing-radial-action').selectOption('copy');
    await panel.getByTestId('drawing-radial-center').selectOption('origin');
    await panel.getByTestId('drawing-radial-copies').fill('3');
    await panel.getByTestId('drawing-radial-spacing').selectOption('sweep');
    await panel.getByTestId('drawing-radial-sweep').fill('-120');
    await expect(panel.getByTestId('drawing-radial-step-value')).toHaveText('-40°');
    await expect(panel.getByTestId('drawing-radial-last-angle')).toHaveText('-120°');
    await panel.getByTestId('drawing-radial-preview').click();
    await panel.getByTestId('drawing-radial-apply').click();
    const copies = async () => (await scene(page)).shapes.filter((shape: any) =>
      !before.shapes.some((original: any) => original.id === shape.id));
    await expect.poll(async () => (await copies()).length).toBe(3);
    const angles = (await copies()).map((s: any) => Math.round(s.rotation * 180 / Math.PI) % 360);
    expect(angles.sort((a: number, b: number) => a - b)).toEqual([40, 80, 120]);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(copies).toHaveLength(0);
  });

  test(`${mode} centres a repeat on a sheet and undoes the original move with the copies`, async ({ page }) => {
    await load(page, mode);
    await page.locator('[data-drawing-menu="tools"] > summary').click();
    await page.locator('[data-drawing-menu="tools"]').getByRole('button', { name: 'Page setup', exact: true }).click();
    const setup = page.getByTestId('drawing-page-setup');
    await setup.getByLabel('Page width (mm)', { exact: true }).fill('127');
    await setup.getByLabel('Page height (mm)', { exact: true }).fill('101.6');
    await setup.getByRole('button', { name: 'Apply page setup', exact: true }).click();
    await expect.poll(async () => (await scene(page)).page.meta.omsPageSize).toEqual({ widthMm: 127, heightMm: 101.6 });
    await pick(page, 'shape:corel-a');
    const before = await artwork(page);
    const count = (await scene(page)).shapes.length;
    await page.locator('[data-drawing-menu="effects"] > summary').click();
    await page.locator('[data-drawing-menu="effects"] [data-command="repeat"]').click();
    const panel = page.locator('[data-testid="drawing-repeat"]:visible');
    await panel.getByTestId('drawing-repeat-mode').selectOption('sheet');
    await expect(panel.getByTestId('drawing-repeat-sheet-anchor')).toHaveValue('original');
    await panel.getByTestId('drawing-repeat-sheet-anchor').selectOption('center');
    await panel.getByTestId('drawing-repeat-margin').fill('10');
    await panel.getByTestId('drawing-repeat-preview').click();
    await expect(panel.getByTestId('drawing-repeat-source-move')).toBeVisible();
    expect(await artwork(page)).toEqual(before);
    await panel.getByTestId('drawing-repeat-apply').click();
    await expect.poll(async () => (await scene(page)).shapes.length).toBe(count + 3);
    const original = (await artwork(page)).find((s: any) => s.id === 'shape:corel-a');
    expect(original.x).toBeGreaterThan(0);
    expect(original.y).toBeGreaterThan(0);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(() => artwork(page)).toEqual(before);
    expect((await scene(page)).shapes).toHaveLength(count);
  });

  test(`${mode} inserts a measured node on the closing edge and returns to F10`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    const before = await artwork(page);
    await page.getByTestId('drawing-tool-nodes').click();
    await page.getByTestId('drawing-insert-node').click();
    await page.getByTestId('drawing-insert-midpoint').click();
    const p = await page.evaluate(() => (window as any).__drawingFixture.pagePoint({ x: 0, y: 29 }));
    await page.mouse.move(p.x, p.y);
    await expect(page.getByTestId('drawing-insert-preview')).toContainText('mm');
    expect(await artwork(page)).toEqual(before);
    await page.mouse.click(p.x, p.y);
    const contours = async () => (await artwork(page)).find((s: any) => s.id === 'shape:corel-a').props.contours;
    await expect.poll(async () => (await contours()).map((c: any) => c.nodes.length)).toEqual([5, 4]);
    expect((await contours())[0].nodes[4]).toMatchObject({ x: 0, y: 50 });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('drawing-node-selection-count')).toContainText('1');
    await expect(page.getByTestId('cad-selected-node')).toHaveAttribute('data-node', '5');
    await page.getByTestId('drawing-undo').click();
    await expect.poll(() => artwork(page)).toEqual(before);
  });

  test(`${mode} divides all eight edges into measured thirds in one edit`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    const before = await artwork(page);
    await page.getByTestId('drawing-tool-nodes').click();
    await page.getByTestId('drawing-node-selection').selectOption('all');
    const parts = page.getByTestId('drawing-segments-parts');
    await parts.fill('2.5');
    await expect(page.getByTestId('drawing-segments-divide')).toBeDisabled();
    await parts.fill('3');
    await parts.press('Enter');
    await expect.poll(async () => (await artwork(page)).find((s: any) => s.id === 'shape:corel-a')
      .props.contours.map((c: any) => c.nodes.length)).toEqual([12, 12]);
    await expect(page.getByTestId('drawing-node-selection-count')).toContainText('16');
    await page.getByTestId('drawing-undo').click();
    await expect.poll(() => artwork(page)).toEqual(before);
  });

  test(`${mode} creates all four linked sides and retains them through a document reload`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    await page.getByTestId('drawing-measure-toggle').click();
    await page.getByTestId('drawing-dimension-set-placement').selectOption('allSides');
    await page.getByTestId('drawing-dimension-set-gap').fill('5');
    await page.getByTestId('drawing-dimension-set-create').click();
    const links = async () => (await scene(page)).shapes.filter((s: any) => s.type === 'cad-dimension')
      .map((s: any) => [s.props.link.kind, !!s.props.link.oppositeEdge, ...s.props.link.sourceIds]).sort();
    const expected = ['horizontal', 'vertical'].flatMap(axis => [false, true].map(side => [axis, side, 'shape:corel-a'])).sort();
    await expect.poll(links).toEqual(expected);
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    await expect.poll(links).toEqual(expected);
  });

  test(`${mode} fits alternating copies within a maximum pitch and invalidates changed previews`, async ({ page }) => {
    await load(page, mode);
    await page.evaluate(() => (window as any).__drawingFixture.pathRepeatSample());
    const before = (await scene(page)).shapes.length;
    await page.locator('[data-drawing-menu="effects"] > summary').click();
    await page.locator('[data-command="repeatPath"]').click();
    const spacing = page.getByTestId('drawing-path-repeat-mode');
    await spacing.selectOption('pitch');
    await page.getByTestId('drawing-path-repeat-align').selectOption('center');
    await page.getByTestId('drawing-path-repeat-pitch').fill('15');
    await page.getByTestId('drawing-path-repeat-preview').click();
    const preview = page.getByTestId('drawing-path-repeat-overlay');
    await expect(preview.locator('polygon')).toHaveCount(4);
    await spacing.selectOption('fit');
    await expect(page.getByTestId('drawing-path-repeat-apply')).toBeDisabled();
    await expect(preview).toHaveCount(0);
    await page.getByTestId('drawing-path-repeat-rotation').fill('30');
    await page.getByTestId('drawing-path-repeat-alternate').check();
    await page.getByTestId('drawing-path-repeat-preview').click();
    await expect(preview.locator('polygon')).toHaveCount(5);
    await expect(page.getByTestId('drawing-path-repeat-actual-pitch')).toHaveText('12.57 mm');
    await page.getByTestId('drawing-path-repeat-apply').click();
    await expect.poll(async () => (await scene(page)).selected.length).toBe(5);
    const after = await scene(page);
    expect(after.shapes.length).toBe(before + 5);
    const angles = after.shapes.filter((s: any) => after.selected.includes(s.id))
      .map((s: any) => Math.round(s.rotation * 180 / Math.PI)).sort((a: number, b: number) => a - b);
    expect(angles).toEqual([150, 150, 330, 330, 330]);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes.length).toBe(before);
  });

  test(`${mode} subdivides selected compound edges from the Shape property bar`, async ({ page }) => {
    await load(page, mode);
    await page.getByTestId('drawing-objects-toggle').click();
    await page.getByTestId('drawing-object-tree').getByRole('treeitem', { name: 'Letter A', exact: true }).click();
    const before = await artwork(page);
    await page.getByTestId('drawing-tool-nodes').click();
    await page.getByTestId('drawing-property-node-arrange').click();
    await page.getByTestId('drawing-cad-node-arrange').getByRole('button', { name: 'Select all nodes', exact: true }).click();
    await expect(page.getByTestId('drawing-selected-segments')).toContainText('8');
    const edgeLength = page.getByTestId('drawing-selected-segment-length');
    // Letter A has a 520 px outer contour and a 160 px counter at 1:1 scale.
    await expect(edgeLength).toHaveText('Length 179.92 mm');
    await page.getByTestId('drawing-segments-curve').click();
    await expect(page.getByTestId('drawing-segments-curve')).toBeDisabled();
    await expect(edgeLength).toHaveText('Length ≈ 179.92 mm');
    await page.getByTestId('drawing-segments-line').click();
    await expect(page.getByTestId('drawing-segments-line')).toBeDisabled();
    expect(await artwork(page)).toEqual(before);
    await page.getByTestId('drawing-segments-split').click();
    await expect.poll(async () => (await artwork(page)).find((shape: any) => shape.id === 'shape:corel-a').props.contours.map((c: any) => c.nodes.length)).toEqual([8, 8]);
    await expect(page.getByTestId('drawing-node-selection-count')).toContainText('8');
    // Only the eight newly inserted midpoints are selected. None share an edge.
    await expect(edgeLength).toHaveCount(0);
    await page.getByTestId('drawing-undo').click();
    expect(await artwork(page)).toEqual(before);
  });

  test(`${mode} breaks and rejoins the selected seam in the Shape property bar`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    await expect.poll(async () => (await scene(page)).selected).toEqual(['shape:corel-a']);
    const before = await artwork(page);
    await page.getByTestId('drawing-tool-nodes').click();
    await page.getByTestId('drawing-property-node-arrange').click();
    const nodes = page.getByTestId('drawing-cad-node-arrange').getByRole('listbox', { name: 'Selected nodes' });
    await nodes.selectOption('1:0');
    const split = page.getByRole('button', { name: 'Break at selected nodes', exact: true });
    const join = page.getByRole('button', { name: 'Join two nodes', exact: true });
    await expect(join).toBeDisabled();
    await split.click();
    const opened = await artwork(page);
    const contours = opened.find((s: any) => s.id === 'shape:corel-a').props.contours;
    expect(contours.map((c: any) => [c.closed, c.nodes.length])).toEqual([[true, 4], [false, 5]]);
    await expect(page.getByTestId('drawing-node-selection-count')).toContainText('2');
    await expect(split).toBeDisabled();
    await join.click();
    expect(await artwork(page)).toEqual(before);
    await expect(page.getByTestId('drawing-node-selection-count')).toContainText('1');
    await page.getByTestId('drawing-undo').click();
    expect(await artwork(page)).toEqual(opened);
    await page.getByTestId('drawing-undo').click();
    expect(await artwork(page)).toEqual(before);
  });

  test(`${mode} context menu edits the clicked object and uses one undo`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a', 'right');
    await expect(page.getByTestId('context-menu')).toBeVisible();
    await expect.poll(async () => (await scene(page)).selected).toEqual(['shape:corel-a']);
    const before = await artwork(page);
    await page.getByTestId('context-menu.oms-duplicate').click();
    await expect(page.getByTestId('context-menu')).not.toBeVisible();
    await expect.poll(async () => (await scene(page)).shapes.filter((shape: any) => shape.type === 'cad-bezier').length).toBe(2);
    await page.getByTestId('drawing-undo').click();
    expect(await artwork(page)).toEqual(before);
    expect((await scene(page)).shapes.filter((shape: any) => shape.type === 'cad-bezier')).toHaveLength(1);
    if (mode === 'order') expect((await scene(page)).shapes.some((shape: any) => shape.type === 'order-details')).toBe(true);
  });

  test(`${mode} context keyboard navigation never moves selected artwork`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    const before = await artwork(page);
    await page.keyboard.press('Shift+F10');
    await expect(page.getByTestId('context-menu')).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('End');
    await page.keyboard.press('Home');
    expect(await artwork(page)).toEqual(before);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('context-menu')).not.toBeVisible();
    expect((await scene(page)).selected).toEqual(['shape:corel-a']);
    expect((await scene(page)).tool).toBe('select');
  });

  test(`${mode} previews shaping commands from Pick, Object, and context menus`, async ({ page }) => {
    await load(page, mode);
    await page.getByTestId('drawing-objects-toggle').click();
    const tree = page.getByTestId('drawing-object-tree');
    await tree.getByRole('treeitem', { name: 'Panel B', exact: true }).click();
    await tree.getByRole('treeitem', { name: 'Panel C', exact: true }).click({ modifiers: ['Control'] });
    const before = await scene(page);
    const buttons = page.getByTestId('drawing-pick-shaping');
    await expect(buttons.getByRole('button')).toHaveCount(7);
    const shaping = page.getByTestId('drawing-cad-shaping');
    const operation = shaping.getByRole('combobox', { name: 'Operation', exact: true });
    for (const id of ['weld', 'trim', 'intersect', 'backMinusFront', 'simplify']) {
      await buttons.getByTestId(`drawing-pick-${id}`).click();
      await expect(operation).toHaveValue(id);
    }

    await page.locator('[data-drawing-menu="object"] > summary').click();
    const submenu = page.locator('[data-drawing-menu="object"] [data-drawing-submenu="shapingTools"]');
    await submenu.locator(':scope > summary').click();
    await submenu.locator('[data-command="frontMinusBack"]').click();
    await expect(operation).toHaveValue('frontMinusBack');
    expect((await scene(page)).shapes).toEqual(before.shapes);

    // The single compound letter exposes Boundary in its context menu. Its hole
    // should disappear from the new outline without affecting the source.
    await pick(page, 'shape:corel-a', 'right');
    await page.getByTestId('context-menu-sub-trigger.oms-shaping').hover();
    await expect(page.getByTestId('context-menu.oms-trim')).toHaveCount(0);
    await page.getByTestId('context-menu.oms-boundary').click();
    await expect(operation).toHaveValue('boundary');
    await shaping.getByRole('button', { name: 'Prepare preview', exact: true }).click();
    expect((await scene(page)).shapes).toEqual(before.shapes);
    await shaping.getByTestId('drawing-cad-apply-plan').click();
    const result = await scene(page);
    const added = result.shapes.filter((shape: any) => !before.shapes.some((original: any) => original.id === shape.id));
    expect(added).toHaveLength(1);
    expect(added[0].props.contours).toHaveLength(1);
    expect(result.shapes.find((shape: any) => shape.id === 'shape:corel-a').props.contours).toHaveLength(2);
    await page.getByTestId('drawing-undo').click();
    expect((await scene(page)).shapes).toEqual(before.shapes);
  });

  test(`${mode} drags selected rows together in the Objects stack and undoes the drop`, async ({ page }) => {
    await load(page, mode);
    await page.getByTestId('drawing-objects-toggle').click();
    const tree = page.getByTestId('drawing-object-tree');
    const a = tree.getByRole('treeitem', { name: 'Letter A', exact: true });
    const b = tree.getByRole('treeitem', { name: 'Panel B', exact: true });
    const c = tree.getByRole('treeitem', { name: 'Panel C', exact: true });
    await a.click(); await b.click({ modifiers: ['Control'] });
    const before = await artwork(page);
    await a.locator('.drawing-tree-label').dragTo(c, { targetPosition: { x: 48, y: 2 } });
    const stack = async () => (await artwork(page)).sort((x: any, y: any) => x.index < y.index ? -1 : 1).map((shape: any) => shape.id);
    await expect.poll(stack).toEqual(['shape:corel-c', 'shape:corel-a', 'shape:corel-b']);
    expect([...(await scene(page)).selected].sort()).toEqual(['shape:corel-a', 'shape:corel-b']);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => artwork(page)).toEqual(before);
    await page.getByRole('button', { name: 'Toggle read only', exact: true }).click();
    await expect(a.locator('.drawing-tree-label')).toHaveAttribute('draggable', 'false');
  });

  test(`${mode} relative object order persists and reverses selected slots`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a', 'right');
    await page.getByTestId('context-menu-sub-trigger.oms-order').hover();
    await page.getByTestId('context-menu.oms-relative-order').click();
    const reference = page.getByTestId('drawing-object-order-reference');
    await expect(reference).toBeFocused();
    await reference.selectOption('shape:corel-c');
    await page.getByTestId('drawing-object-in-front').click();
    const stack = (shapes: any[]) => shapes.sort((a, b) => a.index.localeCompare(b.index)).map(shape => shape.id);
    expect(stack(await artwork(page))).toEqual(['shape:corel-b', 'shape:corel-c', 'shape:corel-a']);
    await page.getByRole('button', { name: 'Reload saved drawing', exact: true }).click();
    expect(stack(await artwork(page))).toEqual(['shape:corel-b', 'shape:corel-c', 'shape:corel-a']);
    const tree = page.getByTestId('drawing-object-tree');
    await tree.getByRole('treeitem', { name: 'Letter A', exact: true }).click();
    await tree.getByRole('treeitem', { name: 'Panel B', exact: true }).click({ modifiers: ['Control'] });
    const unchanged = (await artwork(page)).find((shape: any) => shape.id === 'shape:corel-c');
    await page.getByTestId('drawing-object-reverse-order').click();
    expect(stack(await artwork(page))).toEqual(['shape:corel-a', 'shape:corel-c', 'shape:corel-b']);
    expect((await artwork(page)).find((shape: any) => shape.id === 'shape:corel-c')).toEqual(unchanged);
    await page.getByTestId('drawing-undo').click();
    expect(stack(await artwork(page))).toEqual(['shape:corel-b', 'shape:corel-c', 'shape:corel-a']);
  });

  test(`${mode} orders the default layer with keyboard and context menu`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    const selectionOrder = async () => {
      const shapes: {id: string; index: string}[] = await artwork(page);
      return shapes.sort((a, b) => a.index < b.index ? -1 : 1).map(shape => shape.id);
    };
    await page.keyboard.press('Shift+PageUp');
    await expect.poll(selectionOrder).toEqual(['shape:corel-b', 'shape:corel-c', 'shape:corel-a']);
    await pick(page, 'shape:corel-a', 'right');
    await page.getByTestId('context-menu-sub-trigger.oms-order').hover();
    await page.getByTestId('context-menu.oms-backLayer').click();
    await expect.poll(selectionOrder).toEqual(['shape:corel-a', 'shape:corel-b', 'shape:corel-c']);
    await page.keyboard.press('Control+z');
    await expect.poll(selectionOrder).toEqual(['shape:corel-b', 'shape:corel-c', 'shape:corel-a']);
  });

  test(`${mode} skews compound curves with stale preview and read-only guards`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a', 'right');
    await page.getByTestId('context-menu-sub-trigger.oms-transform').hover();
    await page.getByTestId('context-menu.oms-transform').click();
    await page.getByTestId('drawing-transform-mode').selectOption('skew');
    const before = (await artwork(page)).find((shape: any) => shape.id === 'shape:corel-a');
    await page.getByTestId('drawing-skew-angle').fill('15');
    await page.getByTestId('drawing-skew-preview').click();
    await page.getByTestId('drawing-skew-angle').fill('25');
    await expect(page.getByTestId('drawing-skew-apply')).toBeDisabled();
    await page.getByTestId('drawing-skew-preview').click();
    await page.getByTestId('drawing-skew-apply').click();
    const after = (await artwork(page)).find((shape: any) => shape.id === before.id);
    expect(after.props.contours).not.toEqual(before.props.contours);
    expect(after.props.contours).toHaveLength(2);
    expect(after.meta.omsVectorPaint).toEqual(before.meta.omsVectorPaint);
    expect(after.parentId).toBe(before.parentId);
    await page.getByTestId('drawing-undo').click();
    expect((await artwork(page)).find((shape: any) => shape.id === before.id)).toEqual(before);
    await page.getByRole('button', { name: 'Toggle read only', exact: true }).click();
    await expect(page.getByTestId('drawing-skew-preview')).toBeDisabled();
    await pick(page, 'shape:corel-a', 'right');
    await expect(page.getByTestId('context-menu.oms-delete')).not.toBeVisible();
    await expect(page.getByTestId('context-menu.oms-properties')).toBeVisible();
  });
}

for (const mode of ['idea', 'order']) {
  test(`${mode} deletes a virtual segment in a rotated group with one undo`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-tool-select').waitFor();
    const [center, outside, nearby] = await page.evaluate(() => {
      const fixture = (window as any).__drawingFixture;
      fixture.emptyArea();
      return fixture.segmentTrimSample();
    });
    const target = 'shape:virtual-trim-target';
    const before = (await scene(page)).shapes.find(shape => shape.id === target);
    const boundary = (await scene(page)).shapes.find(shape => shape.id === 'shape:virtual-trim-boundary');
    const group = (await scene(page)).shapes.find(shape => shape.id === 'shape:virtual-trim-group');
    const tools = page.locator('[data-drawing-menu="tools"]');
    await tools.locator(':scope > summary').click();
    const family = tools.locator('details').filter({ has: page.locator('[data-drawing-tool="cad-segment-trim"]') });
    await family.locator(':scope > summary').click();
    const tool = family.getByRole('button', { name: 'Virtual segment delete', exact: true });
    await tool.click();
    await expect.poll(async () => (await scene(page)).tool).toBe('cad-segment-trim');

    const overlay = page.getByTestId('drawing-segment-trim-preview');
    await page.mouse.move(center.x, center.y);
    await expect(overlay).toHaveCount(1);
    expect((await scene(page)).shapes.find(shape => shape.id === target)).toEqual(before);
    await page.mouse.down();
    await page.mouse.move(nearby.x, nearby.y, { steps: 4 });
    await page.mouse.up();
    expect((await scene(page)).shapes.find(shape => shape.id === target)).toEqual(before);

    await page.mouse.click(center.x, center.y);
    const state = await scene(page);
    const after = state.shapes.find(shape => shape.id === target);
    expect(after).toMatchObject({ type: 'cad-bezier', parentId: before.parentId, index: before.index, opacity: before.opacity,
      x: before.x, y: before.y, rotation: before.rotation, meta: { omsObjectName: 'Cut line' } });
    expect(after.props.contours).toHaveLength(2);
    expect(after.props.contours[0].nodes.at(-1).x).toBeCloseTo(50, 8);
    expect(after.props.contours[1].nodes[0].x).toBeCloseTo(150, 8);
    expect(state.shapes.find(shape => shape.id === boundary.id)).toEqual(boundary);
    expect(state.shapes.find(shape => shape.id === group.id)).toEqual(group);
    await expect(overlay).toHaveCount(0);

    await page.getByTestId('drawing-undo').click();
    expect((await scene(page)).shapes.find(shape => shape.id === target)).toEqual(before);
    await page.getByTestId('drawing-redo').click();
    expect((await scene(page)).shapes.find(shape => shape.id === target)).toEqual(after);
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    expect((await scene(page)).shapes.find(shape => shape.id === target)).toEqual(after);
    await page.getByRole('button', { name: 'Toggle read only' }).click();
    await page.mouse.move(outside.x, outside.y);
    await page.mouse.click(outside.x, outside.y);
    await expect(overlay).toHaveCount(0);
    expect((await scene(page)).shapes.find(shape => shape.id === target)).toEqual(after);
  });
}

for (const mode of ['idea', 'order']) {
  for (const kind of ['circle', 'arc', 'ellipse', 'ellipseArc'] as const) {
    const elliptic = kind === 'ellipse' || kind === 'ellipseArc', closed = kind === 'circle' || kind === 'ellipse';
    test(`${mode} trims ${kind} into native arcs and exports exact DXF`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 950 });
      await page.goto(`/drawing-workspace.html?mode=${mode}`);
      await page.getByTestId('drawing-tool-select').waitFor();
      const sample = await page.evaluate(kind => {
        const fixture = (window as any).__drawingFixture;
        fixture.emptyArea();
        return fixture.conicTrimSample(kind);
      }, kind);
      const before = (await scene(page)).shapes;
      const source = before.find(shape => shape.id === sample.target);
      const tools = page.locator('[data-drawing-menu="tools"]');
      await tools.locator(':scope > summary').click();
      const family = tools.locator('details').filter({ has: page.locator('[data-drawing-tool="cad-segment-trim"]') });
      await family.locator(':scope > summary').click();
      await family.getByRole('button', { name: 'Virtual segment delete', exact: true }).click();

      const preview = page.getByTestId('drawing-segment-trim-preview');
      await page.mouse.move(sample.click.x, sample.click.y);
      await expect(preview).toHaveAttribute('d', elliptic ? /^M.+ A60,40 / : /^M.+ A60,60 /);
      expect((await scene(page)).shapes).toEqual(before);
      await page.mouse.click(sample.click.x, sample.click.y);
      const arcs = async () => (await scene(page)).shapes.filter(shape => shape.type === 'cad-arc' && shape.parentId === sample.group)
        .sort((a, b) => a.index < b.index ? -1 : 1);
      const after = await arcs();
      const angles = closed ? [[60, 300]] : [[0, 60], [120, 180]];
      expect(after).toHaveLength(angles.length);
      expect(after[0]).toMatchObject({ id: source.id, index: source.index, parentId: sample.group,
        rotation: source.rotation, opacity: source.opacity, meta: source.meta });
      for (const [i, arc] of after.entries()) {
        expect(arc).toMatchObject({ rotation: source.rotation, opacity: source.opacity, meta: source.meta });
        expect(arc.x).toBeCloseTo(sample.parentCenter.x, 8);
        expect(arc.y).toBeCloseTo(sample.parentCenter.y, 8);
        expect(arc.props.radius).toBe(60);
        expect(arc.props.radiusY).toBe(elliptic ? 40 : undefined);
        expect(arc.props.startAngle).toBeCloseTo(angles[i][0], 8);
        expect(arc.props.endAngle).toBeCloseTo(angles[i][1], 8);
      }
      const references = (shapes: typeof before) => shapes.filter(shape => sample.cutters.includes(shape.id) || shape.id === sample.group);
      expect(references((await scene(page)).shapes)).toEqual(references(before));
      await page.getByTestId('drawing-undo').click();
      expect((await scene(page)).shapes.find(shape => shape.id === source.id)).toEqual(source);
      await expect.poll(async () => (await arcs()).length).toBe(closed ? 0 : 1);
      await page.getByTestId('drawing-redo').click();
      expect(await arcs()).toEqual(after);
      await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
      expect(await arcs()).toEqual(after);

      await page.getByTestId('drawing-cad-toggle').click();
      await page.getByTestId('drawing-cad-task').selectOption('files');
      const panel = page.getByTestId('drawing-cad-panel');
      await panel.getByRole('combobox', { name: 'Export scope', exact: true }).selectOption('all');
      await page.getByTestId('drawing-cad-review').click();
      const omissions = panel.getByRole('checkbox', { name: 'I have reviewed and accept the listed omissions.' });
      if (mode === 'order') await omissions.check();
      const ready = page.waitForEvent('download');
      await page.getByTestId('drawing-cad-download').click();
      const dxf = await readFile((await (await ready).path())!, 'utf8');
      const entities = new DxfParser().parseSync(dxf)?.entities ?? [];
      const worldAngle = (local: number) => ((local * Math.PI / 180 - sample.rotation) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
      const exported = elliptic ? entities.filter((entity): entity is IEllipseEntity => entity.type === 'ELLIPSE')
        : entities.filter((entity): entity is IArcEntity => entity.type === 'ARC');
      expect(exported).toHaveLength(angles.length);
      for (const arc of exported) {
        expect(arc.center.x).toBeCloseTo(sample.center.x * 25.4 / 96, 7);
        expect(arc.center.y).toBeCloseTo(-sample.center.y * 25.4 / 96, 7);
        if ('axisRatio' in arc) {
          expect(arc.axisRatio).toBeCloseTo(2 / 3, 10);
          expect(arc.majorAxisEndPoint.x).toBeCloseTo(60 * 25.4 / 96 * Math.cos(sample.rotation), 7);
          expect(arc.majorAxisEndPoint.y).toBeCloseTo(-60 * 25.4 / 96 * Math.sin(sample.rotation), 7);
          expect(arc.layer).toBe('OMS_OPEN');
        } else expect(arc.radius).toBeCloseTo(60 * 25.4 / 96, 7);
      }
      const parameter = (local: number) => elliptic ? local * Math.PI / 180 : worldAngle(local);
      for (const [start, end] of angles) expect(exported.some(arc =>
        Math.abs(arc.startAngle - parameter(start)) < 1e-8 && Math.abs(arc.endAngle - parameter(end)) < 1e-8)).toBe(true);
      expect(entities.some(entity => entity.type === 'CIRCLE' || entity.type === 'SPLINE')).toBe(false);
    });
  }
}

for (const mode of ['idea', 'order']) {
  test(`${mode} creates and numerically edits a rotated elliptical arc`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-tool-select').waitFor();
    await page.evaluate(() => (window as any).__drawingFixture.conicTrimSample('circle'));
    await page.getByTestId('drawing-cad-toggle').click();
    await page.getByTestId('drawing-cad-task').selectOption('draw');
    const panel = page.getByTestId('drawing-cad-panel');
    await panel.getByText('Exact geometry', { exact: true }).click();
    const create = panel.locator('details[open]').filter({ has: page.getByTestId('drawing-cad-create') });
    await create.getByLabel('Object type').selectOption('ellipseArc');
    await create.getByLabel('Local X radius (mm)', { exact: true }).fill('15');
    await create.getByLabel('Local Y radius (mm)', { exact: true }).fill('30');
    await create.getByLabel('Rotation (°)', { exact: true }).fill('25');
    await create.getByLabel('Start parameter (°)', { exact: true }).fill('330');
    await create.getByLabel('End parameter (°)', { exact: true }).fill('410');
    await page.getByTestId('drawing-cad-create').click();
    const arc = async () => (await scene(page)).shapes.find(shape => shape.type === 'cad-arc');
    const source = await arc();
    expect(source.rotation).toBeCloseTo(-25 * Math.PI / 180, 8);
    expect(source.props.startAngle).toBe(330);
    expect(source.props.endAngle).toBe(410);
    await page.getByTestId('drawing-cad-task').selectOption('edit');
    await panel.getByText('Selected arc', { exact: true }).click();
    const edit = panel.locator('details[open]').filter({ has: page.getByRole('button', { name: 'Update arc', exact: true }) });
    await expect(edit.getByLabel('Local Y radius (mm)', { exact: true })).toHaveValue('30');
    await expect(edit.getByLabel('Rotation (°)', { exact: true })).toHaveValue('25');
    await edit.getByLabel('Local Y radius (mm)', { exact: true }).fill('42');
    await edit.getByLabel('Rotation (°)', { exact: true }).fill('40');
    await edit.getByRole('button', { name: 'Update arc', exact: true }).click();
    const changed = await arc();
    expect(changed.rotation).toBeCloseTo(-40 * Math.PI / 180, 8);
    expect(changed.props.radiusY * 25.4 / 96).toBeCloseTo(42, 8);
    expect(changed.props.startAngle).toBe(330);
    await page.getByTestId('drawing-undo').click();
    expect(await arc()).toEqual(source);
    await page.getByTestId('drawing-redo').click();
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    expect(await arc()).toEqual(changed);
  });
}

for (const mode of ['idea', 'order']) {
  test(`${mode} creates a native clockwise span from the Ellipse menu preview`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-tool-select').waitFor();
    await page.evaluate(() => (window as any).__drawingFixture.conicTrimSample('circle'));
    const before = (await scene(page)).shapes;
    await page.locator('[data-drawing-menu="object"] > summary').click();
    const geometry = page.locator('[data-drawing-menu="object"] [data-drawing-submenu="shapeProperties"]');
    await geometry.locator(':scope > summary').click();
    await geometry.locator('[data-command="ellipseSegments"]').click();
    const panel = page.getByTestId('vector-ellipse-segment');
    await panel.getByRole('combobox', { name: 'Shape type', exact: true }).selectOption('arc');
    await panel.getByLabel('Clockwise · use the other sweep').check();
    await panel.getByLabel('Rotation (°)', { exact: true }).fill('25');
    await panel.getByRole('button', { name: 'Prepare preview', exact: true }).click();
    const review = panel.getByTestId('vector-review');
    await expect(review.locator('svg path[stroke]:not([stroke="none"])')).toHaveAttribute('d', /^M.+ A/);
    expect((await scene(page)).shapes).toEqual(before);
    await panel.getByLabel('Rotation (°)', { exact: true }).fill('35');
    await expect(review.getByTestId('vector-apply')).toBeDisabled();
    await panel.getByRole('button', { name: 'Prepare preview', exact: true }).click();
    await review.getByTestId('vector-apply').click();
    const shape = (await scene(page)).shapes.find(shape => shape.type === 'cad-arc');
    expect(shape.rotation).toBeCloseTo(-35 * Math.PI / 180, 8);
    expect(shape.props).toMatchObject({ startAngle: 90, endAngle: 360 });
    expect(shape.props.radiusY / shape.props.radius).toBeCloseTo(0.75, 12);
    await page.getByTestId('drawing-undo').click();
    expect((await scene(page)).shapes).toEqual(before);
    await page.getByTestId('drawing-redo').click();
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    expect((await scene(page)).shapes.find(item => item.id === shape.id)).toEqual(shape);
  });
}

for (const mode of ['idea', 'order']) {
  test(`${mode} skews native arcs and exports unequal-scale copies without breaking angular dimensions`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-tool-select').waitFor();
    const sample = await page.evaluate(() => {
      const fixture = (window as any).__drawingFixture;
      fixture.emptyArea();
      const sample = fixture.conicTrimSample('arc');
      return { ...sample, dimension: fixture.selectArcForTransform(sample.target) };
    });
    const readShape = async (id: string) => (await scene(page)).shapes.find(shape => shape.id === id);
    const original = await readShape(sample.target), annotation = await readShape(sample.dimension);
    const linkedAngle = page.locator('[data-dimension-state="linked"][data-angular-dimension] text');
    await expect(linkedAngle).toHaveText(/^130(?:[.,]0+)?°$/);
    const initialAngle = await linkedAngle.textContent();

    await page.locator('[data-drawing-menu="object"] > summary').click();
    const submenu = page.locator('[data-drawing-menu="object"] [data-drawing-submenu="transformations"]');
    await submenu.locator(':scope > summary').click();
    await submenu.locator('[data-command="transform"]').click();
    const task = page.getByTestId('drawing-transform-mode');
    await task.selectOption('skew');
    await page.getByTestId('drawing-skew-angle').fill('32');
    await page.getByTestId('drawing-skew-preview').click();
    await expect(page.getByRole('img', { name: 'Review skew' }).locator('path[stroke="var(--brand)"]')).toHaveAttribute('d', /^M.+ A/);
    expect(await readShape(sample.target)).toEqual(original);
    await page.getByTestId('drawing-skew-apply').click();
    const skewed = await readShape(sample.target);
    expect(skewed.type).toBe('cad-arc');
    expect(skewed.parentId).toBe(sample.group);
    expect(skewed.props.radiusY).toBeLessThan(skewed.props.radius);
    await expect(linkedAngle).not.toHaveText(initialAngle!);
    expect(await readShape(sample.dimension)).toEqual(annotation);
    await page.getByTestId('drawing-undo').click();
    expect(await readShape(sample.target)).toEqual(original);
    await expect(linkedAngle).toHaveText(initialAngle!);

    await task.selectOption('scale');
    const transform = page.getByTestId('drawing-transform');
    await transform.getByRole('checkbox', { name: 'Keep proportions' }).uncheck();
    await transform.getByRole('spinbutton', { name: 'Width (%)', exact: true }).fill('160');
    await transform.getByRole('spinbutton', { name: 'Height (%)', exact: true }).fill('70');
    await transform.getByRole('spinbutton', { name: 'Additional copies' }).fill('1');
    await transform.getByRole('button', { name: 'Review transformation', exact: true }).click();
    await transform.getByRole('button', { name: 'Apply transformation', exact: true }).click();
    await expect(transform.getByRole('status')).toHaveText('Transformation applied.');
    const copy = (await scene(page)).shapes.find(shape => shape.type === 'cad-arc' && shape.id !== sample.target);
    expect(copy.parentId).toBe(sample.group);
    expect(copy.props.radiusY).toBeLessThan(copy.props.radius);
    expect(await readShape(sample.target)).toEqual(original);
    expect(await readShape(sample.dimension)).toEqual(annotation);

    await page.getByTestId('drawing-cad-toggle').click();
    await page.getByTestId('drawing-cad-task').selectOption('files');
    await page.getByTestId('drawing-cad-review').click();
    const ready = page.waitForEvent('download');
    await page.getByTestId('drawing-cad-download').click();
    const dxf = await readFile((await (await ready).path())!, 'utf8');
    const entities = new DxfParser().parseSync(dxf)!.entities;
    expect(entities.map(entity => entity.type).sort()).toEqual(['ARC', 'ELLIPSE']);
    expect(entities.every(entity => entity.layer === 'OMS_OPEN')).toBe(true);
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    expect(await readShape(copy.id)).toEqual(copy);
  });
}

async function selectStraightGuide(page: Page) {
  await page.evaluate(() => (window as any).__drawingFixture.pathRepeatSample());
  await page.getByTestId('drawing-objects-toggle').click();
  await page.getByTestId('drawing-object-tree').getByRole('treeitem', { name: 'Path repeat guide', exact: true }).click();
  await expect.poll(async () => (await scene(page)).selected).toEqual(['shape:path-repeat-guide']);
}

for (const mode of ['idea', 'order']) {
  test(`${mode} reviews a blend, rejects a stale step count and undoes the grouped curves together`, async ({ page }) => {
    await load(page, mode);
    await page.getByTestId('drawing-objects-toggle').click();
    const tree = page.getByTestId('drawing-object-tree');
    await tree.getByRole('treeitem', { name: 'Panel B', exact: true }).click();
    await tree.getByRole('treeitem', { name: 'Panel C', exact: true }).click({ modifiers: ['Control'] });
    const before = await scene(page);
    await page.locator('[data-drawing-menu="effects"] > summary').click();
    await page.locator('[data-drawing-menu="effects"] [data-command="blend"]').click();
    const panel = page.getByTestId('drawing-cad-shaping');
    const count = panel.getByTestId('drawing-blend-count');
    const preview = panel.getByRole('button', { name: 'Prepare preview', exact: true });
    const apply = panel.getByTestId('drawing-cad-apply-plan');
    await count.fill('1');
    await panel.getByTestId('drawing-blend-position').fill('25');
    await preview.click();
    await expect(apply).toBeEnabled();
    await panel.getByTestId('drawing-blend-swap').click();
    await expect(apply).toBeDisabled();
    await count.fill('3');
    await panel.getByTestId('drawing-blend-spacing').selectOption('first');
    await preview.click();
    await expect(panel.getByTestId('drawing-blend-swatches').locator('rect')).toHaveCount(3);
    expect((await scene(page)).shapes).toEqual(before.shapes);
    await apply.click();
    await expect.poll(async () => (await scene(page)).shapes.length).toBe(before.shapes.length + 4);
    const after = await scene(page);
    expect(after.selected).toHaveLength(1);
    const curves = after.shapes.filter((shape: any) => shape.parentId === after.selected[0]);
    expect(curves).toHaveLength(3);
    expect(curves.every((shape: any) => shape.type === 'cad-bezier' && shape.props.contours[0].closed)).toBe(true);
    expect(new Set(curves.map((shape: any) => shape.meta.omsVectorPaint.stroke)).size).toBe(3);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes).toEqual(before.shapes);
  });

  test(`${mode} rotates a Pick line around its midpoint and edits just one absolute coordinate`, async ({ page }) => {
    await load(page, mode);
    await selectStraightGuide(page);
    const guide = async () => (await scene(page)).shapes.find((shape: any) => shape.id === 'shape:path-repeat-guide');
    const before = await guide();
    await page.getByTestId('drawing-pick-line-anchor').selectOption('middle');
    const angle = page.getByRole('spinbutton', { name: /Line direction from start/ });
    await angle.fill('90');
    await angle.press('Enter');
    await expect.poll(async () => (await guide()).props.points[0].y).toBeCloseTo(95);
    const rotated = await guide();
    expect(rotated.props.points[0].x).toBeCloseTo(95);
    expect(rotated.props.points[1].x).toBeCloseTo(95);
    expect(rotated.props.points[1].y).toBeCloseTo(-95);
    await page.getByTestId('drawing-pick-line-coordinates').click();
    const end = page.getByRole('spinbutton', { name: /Line end X/ });
    const x = Number(await end.inputValue()) + 15;
    await end.fill(String(x));
    await end.press('Enter');
    await expect.poll(async () => ((await guide()).props.points[1].x + rotated.x) * 25.4 / 96).toBeCloseTo(x, 5);
    expect((await guide()).props.points[0]).toEqual(rotated.props.points[0]);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(guide).toEqual(rotated);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(guide).toEqual(before);
  });

  test(`${mode} fits drill centres to a maximum pitch and persists a group of native circles`, async ({ page }) => {
    await load(page, mode);
    await selectStraightGuide(page);
    const before = await scene(page);
    await page.getByTestId('drawing-tools-dimension').click();
    await page.getByTestId('drawing-flyout-cad-drill-row').click();
    await page.getByTestId('drawing-drill-mode').selectOption('pitch');
    await page.getByTestId('drawing-drill-pitch').fill('12');
    await page.getByTestId('drawing-drill-offset').fill('3');
    await expect(page.getByTestId('drawing-drill-preview').locator('circle')).toHaveCount(4);
    await expect(page.getByTestId('drawing-drill-actual')).toContainText('10.09 mm');
    const create = page.getByTestId('drawing-drill-create');
    await page.getByTestId('drawing-drill-diameter').fill('11');
    await expect(create).toBeDisabled();
    await page.getByTestId('drawing-drill-diameter').fill('6');
    await create.click();
    await expect.poll(async () => (await scene(page)).shapes.length).toBe(before.shapes.length + 5);
    const group = (await scene(page)).selected[0];
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    const after = await scene(page);
    const holes = after.shapes.filter((shape: any) => shape.parentId === group);
    expect(holes).toHaveLength(4);
    for (const hole of holes) {
      expect(hole.type).toBe('cad-ellipse');
      expect(hole.props.w).toBeCloseTo(6 * 96 / 25.4);
      expect(hole.props.h).toBeCloseTo(hole.props.w);
      expect(hole.meta.omsVectorPaint.hairline).toBe(true);
    }
    const source = (shape: any) => shape.id === 'shape:path-repeat-guide';
    expect(after.shapes.find(source)).toEqual(before.shapes.find(source));
    await page.getByRole('button', { name: 'Toggle read only', exact: true }).click();
    await page.getByTestId('drawing-tools-dimension').click();
    await expect(page.getByTestId('drawing-flyout-cad-drill-row')).toBeDisabled();
  });

  test(`${mode} spaces, mirrors and repeats gradient stops on a letter with a hole`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    const before = await artwork(page);
    await page.getByTestId('drawing-tools-paint').click();
    await page.getByTestId('drawing-flyout-gradient-fill').click();
    const fill = page.getByTestId('gradient-fill-section');
    await fill.getByTestId('gradient-fill-insert-position').fill('25');
    await fill.getByTestId('gradient-fill-insert').click();
    await expect(fill.getByTestId('gradient-fill-position-1')).toHaveValue('25');
    await fill.getByTestId('gradient-fill-space').click();
    await expect(fill.getByTestId('gradient-fill-position-1')).toHaveValue('50');
    await fill.getByTestId('gradient-fill-mirror').click();
    await fill.getByTestId('gradient-fill-review').click();
    const apply = fill.getByTestId('gradient-fill-apply');
    await expect(apply).toBeEnabled();
    await fill.getByTestId('gradient-fill-repeat').click();
    await expect(apply).toBeDisabled();
    expect(await artwork(page)).toEqual(before);
    await fill.getByTestId('gradient-fill-review').click();
    await apply.click();
    const letter = (await artwork(page)).find((shape: any) => shape.id === 'shape:corel-a');
    expect(letter.props.contours).toHaveLength(2);
    expect(letter.meta.omsVectorPaint.gradient.stops.map((stop: any) => stop.offset))
      .toEqual([0, .125, .25, .375, .5, .5, .625, .75, .875, 1]);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(() => artwork(page)).toEqual(before);
  });
}

for (const mode of ['idea', 'order']) {
  test(`${mode} creates a two-sided series with the specified reach and undoes the entire group`, async ({ page }) => {
    await load(page, mode);
    await page.evaluate(() => (window as any).__drawingFixture.dimensionSample(100, 100));
    const before = await scene(page);
    await page.locator('[data-drawing-menu="effects"] > summary').click();
    await page.locator('[data-drawing-menu="effects"] [data-command="contour"]').click();
    const panel = page.getByTestId('drawing-cad-shaping');
    await panel.getByTestId('drawing-contour-side').selectOption('both');
    await panel.getByTestId('drawing-contour-steps').fill('2');
    await panel.getByTestId('drawing-contour-by').selectOption('total');
    const amount = panel.getByTestId('drawing-contour-amount');
    await amount.fill('8');
    const preview = panel.getByRole('button', { name: 'Prepare preview', exact: true });
    const apply = panel.getByTestId('drawing-cad-apply-plan');
    await preview.click();
    await expect(apply).toBeEnabled();
    await amount.fill('10');
    await expect(apply).toBeDisabled();
    await preview.click();
    await expect(panel.getByTestId('drawing-contour-pitch')).toContainText('5 mm');
    expect((await scene(page)).shapes).toEqual(before.shapes);
    await apply.click();
    await expect.poll(async () => (await scene(page)).shapes.length).toBe(before.shapes.length + 5);
    const after = await scene(page);
    const rings = after.shapes.filter((shape: any) => shape.parentId === after.selected[0]);
    expect(rings.every((s: any) => s.type === 'cad-ellipse' && s.meta.omsVectorPaint.hairline)).toBe(true);
    expect(rings.map((s: any) => Math.round(s.props.w * 25.4 / 96)).sort((a: number, b: number) => a - b))
      .toEqual([80, 90, 110, 120]);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes).toEqual(before.shapes);
  });

  test(`${mode} spaces four bolt holes across a clockwise half-circle and rejects overlaps`, async ({ page }) => {
    await load(page, mode);
    await page.evaluate(() => (window as any).__drawingFixture.dimensionSample(100, 100));
    const before = await scene(page);
    await page.getByTestId('drawing-tools-dimension').click();
    await page.getByTestId('drawing-flyout-cad-bolt-circle').click();
    await page.getByTestId('drawing-bolt-count').fill('4');
    await page.getByTestId('drawing-bolt-sweep').fill('-180');
    await expect(page.getByTestId('drawing-bolt-preview').locator('[data-hole]')).toHaveCount(4);
    await expect(page.getByTestId('drawing-bolt-actual')).toContainText('-60');
    const create = page.getByTestId('drawing-bolt-create');
    await page.getByTestId('drawing-bolt-diameter').fill('41');
    await expect(create).toBeDisabled();
    await page.getByTestId('drawing-bolt-diameter').fill('6');
    await create.click();
    await expect.poll(async () => (await scene(page)).shapes.length).toBe(before.shapes.length + 5);
    const group = (await scene(page)).selected[0];
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    const after = await scene(page);
    const holes = after.shapes.filter((s: any) => s.parentId === group);
    expect(holes).toHaveLength(4);
    for (const hole of holes) {
      expect(hole.type).toBe('cad-ellipse');
      expect(hole.props.w * 25.4 / 96).toBeCloseTo(6);
    }
    const source = (shape: any) => shape.id === 'shape:dimension-sample';
    expect(after.shapes.find(source)).toEqual(before.shapes.find(source));
  });

  test(`${mode} draws a clockwise spiral with a fractional turn and editable cubic handles`, async ({ page }) => {
    await load(page, mode);
    const before = await scene(page);
    await page.getByTestId('drawing-tools-shapes').click();
    await page.getByTestId('drawing-flyout-spiral').click();
    await expect(page.getByTestId('parametric-kind')).toHaveValue('spiral');
    await page.getByTestId('parametric-turns').fill('2.25');
    await page.getByTestId('parametric-spacing').selectOption('growing');
    await page.getByTestId('parametric-growth').fill('30');
    await page.getByTestId('parametric-preview').click();
    const apply = page.getByTestId('parametric-apply');
    await expect(apply).toBeEnabled();
    await page.getByTestId('parametric-winding').selectOption('cw');
    await expect(apply).toBeDisabled();
    await page.getByTestId('parametric-preview').click();
    await apply.click();
    await expect.poll(async () => (await scene(page)).shapes.length).toBe(before.shapes.length + 1);
    const after = await scene(page);
    const curve = after.shapes.find((s: any) => s.id === after.selected[0]);
    expect(curve.type).toBe('cad-bezier');
    const [{ nodes, closed }] = curve.props.contours;
    expect(closed).toBe(false);
    expect(nodes[1].mode).toBe('symmetric');
    expect(nodes.at(-1).x - nodes[0].x).toBeCloseTo(0);
    expect((nodes.at(-1).y - nodes[0].y) * 25.4 / 96).toBeCloseTo(50);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes).toEqual(before.shapes);
  });

  test(`${mode} replaces only the reviewed fill on a compound letter and preserves its stroke`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    const before = await artwork(page);
    await page.locator('[data-drawing-menu="edit"] > summary').click();
    await page.locator('[data-drawing-menu="edit"] [data-command="replaceColour"]').click();
    const panel = page.getByTestId('drawing-replace-colour');
    await expect(panel.getByTestId('replace-colour-scope')).toHaveValue('selection');
    await panel.getByTestId('replace-colour-source').selectOption('#2563eb');
    await panel.getByTestId('replace-colour-outline').uncheck();
    const target = panel.getByTestId('replace-colour-hex');
    await target.fill('#ff5500');
    const preview = panel.getByTestId('replace-colour-review');
    const apply = panel.getByTestId('replace-colour-apply');
    await preview.click();
    await expect(apply).toBeEnabled();
    await target.fill('#80ff00');
    await expect(apply).toBeDisabled();
    expect(await artwork(page)).toEqual(before);
    await preview.click();
    await apply.click();
    const letter = (shape: any) => shape.id === 'shape:corel-a';
    await expect.poll(async () => (await artwork(page)).find(letter).meta.omsVectorPaint.fill).toBe('#80ff00');
    const after = await artwork(page);
    expect(after.find(letter).meta.omsVectorPaint.stroke).toBe('#172554');
    expect(after.find(letter).props).toEqual(before.find(letter).props);
    expect(after.filter((shape: any) => !letter(shape))).toEqual(before.filter((shape: any) => !letter(shape)));
    await page.getByTestId('drawing-undo').click();
    await expect.poll(() => artwork(page)).toEqual(before);
  });
}

for (const mode of ['idea', 'order']) {
  test(`${mode} reviews covered objects before Simplify and preserves different inks on the survivors`, async ({ page }) => {
    await load(page, mode);
    await page.evaluate(() => (window as any).__drawingFixture.stackSample());
    const before = await scene(page);
    await page.getByTestId('drawing-pick-simplify').click();
    const panel = page.getByTestId('drawing-cad-shaping');
    const preview = panel.getByRole('button', { name: 'Prepare preview', exact: true });
    const apply = panel.getByTestId('drawing-cad-apply-plan');
    await preview.click();
    await expect(panel.getByTestId('drawing-simplify-results')).toContainText('hidden');
    const piece = panel.getByTestId('drawing-simplify-piece');
    await piece.selectOption('shape:stack-base');
    await expect(panel.locator('path[data-inspected-source="shape:stack-base"]')).toHaveCount(1);
    await expect(apply).toBeDisabled();
    await panel.getByTestId('drawing-simplify-confirm').check();
    await expect(apply).toBeEnabled();
    await panel.getByTestId('drawing-simplify-order').selectOption('back');
    await expect(apply).toBeDisabled();
    await preview.click();
    await expect(panel.getByTestId('drawing-simplify-confirm')).not.toBeChecked();
    await panel.getByTestId('drawing-simplify-confirm').check();
    expect((await scene(page)).shapes).toEqual(before.shapes);
    await apply.click();
    await expect.poll(async () => (await scene(page)).shapes.length).toBe(before.shapes.length - 1);
    const after = await scene(page);
    const selected = after.shapes.filter((s: any) => after.selected.includes(s.id));
    expect(selected).toHaveLength(2);
    expect(selected.find((s: any) => s.id === 'shape:stack-base')).toEqual(before.shapes.find((s: any) => s.id === 'shape:stack-base'));
    const trimmed = selected.find((s: any) => s.type === 'cad-bezier');
    expect(trimmed.meta.omsVectorPaint.fill).toBe('#00aa88');
    const xs = trimmed.props.contours[0].nodes.map((n: any) => n.x + trimmed.x);
    expect(Math.min(...xs)).toBeCloseTo(100, 2);
    expect(Math.max(...xs)).toBeCloseTo(130, 2);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes).toEqual(before.shapes);
  });

  test(`${mode} joins four loose edges at a measured gap, then restores them in one undo`, async ({ page }) => {
    await load(page, mode);
    await page.evaluate(() => (window as any).__drawingFixture.brokenFrameSample());
    const before = await scene(page);
    await page.locator('[data-drawing-menu="object"] > summary').click();
    const menu = page.locator('[data-drawing-menu="object"] [data-drawing-submenu="shapingTools"]');
    await menu.locator(':scope > summary').click();
    await menu.locator('[data-command="joinBatch"]').click();
    const panel = page.getByTestId('drawing-join-batch');
    const preview = panel.getByTestId('drawing-join-batch-review');
    await panel.getByTestId('drawing-join-batch-tolerance').fill('0.01');
    await preview.click();
    const results = panel.getByTestId('drawing-join-batch-results');
    await expect(results.locator('circle')).toHaveCount(3);
    await panel.getByTestId('drawing-join-batch-tolerance').fill('0.1');
    await panel.getByTestId('drawing-join-batch-mode').selectOption('merge');
    const apply = panel.getByTestId('drawing-join-batch-apply');
    await expect(apply).toBeDisabled();
    await preview.click();
    await expect(results.locator('circle')).toHaveCount(4);
    await apply.click();
    await expect.poll(async () => (await scene(page)).selected.length).toBe(1);
    const after = await scene(page);
    const result = after.shapes.find((s: any) => s.id === after.selected[0]);
    expect(result.props.contours).toHaveLength(1);
    expect(result.props.contours[0].closed).toBe(true);
    expect(result.props.contours[0].nodes).toHaveLength(4);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes).toEqual(before.shapes);
  });

  test(`${mode} swaps two panels horizontally with a fresh preview and preserves stack order`, async ({ page }) => {
    await load(page, mode);
    await page.getByTestId('drawing-objects-toggle').click();
    const tree = page.getByTestId('drawing-object-tree');
    await tree.getByRole('treeitem', { name: 'Panel B', exact: true }).click();
    await tree.getByRole('treeitem', { name: 'Panel C', exact: true }).click({ modifiers: ['Control'] });
    const before = await artwork(page);
    await page.locator('[data-drawing-menu="object"] > summary').click();
    const menu = page.locator('[data-drawing-menu="object"] [data-drawing-submenu="transformations"]');
    await menu.locator(':scope > summary').click();
    await menu.locator('[data-command="swapPositions"]').click();
    const preview = page.getByTestId('drawing-swap-preview'), apply = page.getByTestId('drawing-swap-apply');
    await preview.click();
    await expect(page.getByTestId('drawing-swap-results').locator('svg')).toHaveCount(2);
    await page.getByTestId('drawing-swap-axis').selectOption('x');
    await page.getByTestId('drawing-swap-reference-0').click();
    await expect(apply).toBeDisabled();
    await preview.click();
    await apply.click();
    const expected = before.map((shape: any) => shape.id === 'shape:corel-b' ? { ...shape, x: 400 } :
      shape.id === 'shape:corel-c' ? { ...shape, x: 200 } : shape);
    await expect.poll(() => artwork(page)).toEqual(expected);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(() => artwork(page)).toEqual(before);
  });

  test(`${mode} previews a staggered checkerboard and turns two of its four cells`, async ({ page }) => {
    await load(page, mode);
    await pick(page, 'shape:corel-a');
    const before = await scene(page);
    await page.locator('[data-drawing-menu="effects"] > summary').click();
    await page.locator('[data-drawing-menu="effects"] [data-command="repeat"]').click();
    const panel = page.locator('[data-testid="drawing-repeat"]:visible');
    await panel.getByTestId('drawing-repeat-mode').selectOption('manual');
    for (const field of ['columns', 'rows']) await panel.getByTestId('drawing-repeat-' + field).fill('2');
    for (const field of ['gapX', 'gapY']) await panel.getByTestId('drawing-repeat-' + field).fill('10');
    await panel.getByTestId('drawing-repeat-stagger').selectOption('rows');
    await panel.getByTestId('drawing-repeat-shift-by').selectOption('distance');
    await panel.getByTestId('drawing-repeat-shift').fill('4');
    await panel.getByTestId('drawing-repeat-turn').selectOption('checker');
    const preview = panel.getByTestId('drawing-repeat-preview'), apply = panel.getByTestId('drawing-repeat-apply');
    await preview.click();
    await expect(panel.getByTestId('drawing-repeat-turn-count')).toHaveText('2');
    await expect(page.getByTestId('drawing-repeat-overlay').locator('[data-turned]')).toHaveCount(2);
    await panel.getByTestId('drawing-repeat-shift').fill('5');
    await expect(apply).toBeDisabled();
    await preview.click();
    await apply.click();
    await expect.poll(async () => (await scene(page)).shapes.length).toBe(before.shapes.length + 3);
    const copies = (await scene(page)).shapes.filter((s: any) => !before.shapes.some((b: any) => s.id === b.id));
    expect(copies.filter((s: any) => Math.abs(s.rotation - Math.PI) < 1e-6)).toHaveLength(2);
    const upright = copies.find((s: any) => s.rotation === 0);
    expect(upright.x).toBeCloseTo(160 + 15 * 96 / 25.4, 4);
    expect(upright.y).toBeCloseTo(100 + 10 * 96 / 25.4, 4);
    await page.getByTestId('drawing-undo').click();
    await expect.poll(async () => (await scene(page)).shapes).toEqual(before.shapes);
  });
}

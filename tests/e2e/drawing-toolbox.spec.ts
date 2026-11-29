import { expect, test } from '@playwright/test';

for (const mode of ['idea', 'order']) {
  test(`${mode} draws and edits an open B-spline through the Curves flyout`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-tool-select').waitFor();
    const scene = () => page.evaluate(() => (window as any).__drawingFixture.inspect());
    if (mode === 'order') await expect.poll(async () => (await scene()).shapes.some((s: any) => s.type === 'order-details')).toBe(true);
    await page.evaluate(() => (window as any).__drawingFixture.emptyArea());
    await page.getByTestId('drawing-tools-curves').click();
    await page.getByRole('menuitemradio', { name: 'B-spline', exact: true }).click();
    const bounds = await page.locator('.tl-canvas').boundingBox();
    const x = Math.round(bounds!.x + .35 * bounds!.width), y = Math.round(bounds!.y + .45 * bounds!.height);
    for (const [dx, dy] of [[0,0], [35,-75], [80,-70], [130,45], [180,10]]) await page.mouse.click(x + dx, y + dy);
    await page.mouse.move(x + 210, y - 60);
    await expect(page.getByTestId('cad-live-path-length')).toContainText('Total path length ≈');
    await expect(page.getByTestId('cad-bspline-controls')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('cad-bspline-controls')).toHaveCount(0);
    const selectedNodes = async () => {
      const { shapes, selected } = await scene();
      return shapes.find((s: any) => selected.includes(s.id) && s.type === 'cad-bezier')?.props.contours[0].nodes.length;
    };
    await expect.poll(selectedNodes).toBe(3);
    await page.keyboard.press('F10');
    const controls = page.getByTestId('drawing-edit-bspline');
    await controls.click();
    const polygon = page.getByTestId('drawing-bspline-controls');
    await expect(polygon).toBeVisible();
    const saved = async () => {
      const { shapes, selected } = await scene();
      return shapes.find((s: any) => selected.includes(s.id))?.meta.omsBSpline?.controls;
    };
    const before = await saved();
    expect(before).toHaveLength(5);
    const toScreen = (point: number[]) => page.evaluate(p => (window as any).__drawingFixture.pagePoint({ x:p[0], y:p[1] }), point);
    const second = await toScreen(before[1]);
    await page.mouse.move(second.x, second.y); await page.mouse.down();
    await page.mouse.move(second.x + 14, second.y + 21, { steps: 8 }); await page.mouse.up();
    await expect.poll(async () => (await saved())[1]).not.toEqual(before[1]);
    await expect(page.getByRole('spinbutton', { name: 'Control point number' })).toHaveValue('2');
    const coordinate = page.getByRole('spinbutton', { name: 'Control X (mm)' });
    await coordinate.fill('125'); await coordinate.press('Enter');
    await expect(coordinate).toHaveValue('125');
    await page.getByRole('button', { name: 'Insert control between neighbours' }).click();
    await expect.poll(saved).toHaveLength(6);
    await page.keyboard.press('Control+z');
    await expect.poll(saved).toHaveLength(5);
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    await expect.poll(saved).toHaveLength(5);
    await controls.click();
    await page.getByTestId('drawing-cad-nodes').getByRole('button', { name: 'Split next segment', exact: true }).click();
    await expect.poll(selectedNodes).toBe(4);
    expect(await saved()).toBeUndefined();
  });

  test(`${mode} draws an editable three-point curve from a dragged baseline and a curvature pick`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-tool-select').waitFor();
    const scene = () => page.evaluate(() => (window as any).__drawingFixture.inspect());
    if (mode === 'order') await expect.poll(async () => (await scene()).shapes.some((s: any) => s.type === 'order-details')).toBe(true);
    await page.evaluate(() => (window as any).__drawingFixture.emptyArea());
    await page.getByTestId('drawing-tools-curves').click();
    await page.getByRole('menuitemradio', { name: '3-point curve', exact: true }).click();
    const bounds = await page.locator('.tl-canvas').boundingBox();
    const x = Math.round(bounds!.x + .4 * bounds!.width), y = Math.round(bounds!.y + .48 * bounds!.height);
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + 120, y, { steps: 5 }); await page.mouse.up();
    await page.mouse.move(x + 40, y - 40);
    await expect(page.getByTestId('cad-live-path-length')).toContainText('Total path length ≈');
    await page.mouse.click(x + 40, y - 40);
    await expect.poll(async () => {
      const { shapes, selected } = await scene();
      const curve = shapes.find((s: any) => selected.includes(s.id) && s.type === 'cad-bezier');
      const contour = curve?.props.contours[0];
      return contour?.closed === false && contour.nodes.length === 2 && contour.nodes[0].outY < 0;
    }).toBe(true);
    await expect(page.getByTestId('cad-live-path-length')).toHaveCount(0);
    const count = (await scene()).shapes.length;
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await scene()).shapes.length).toBe(count - 1);
  });

  test(`${mode} shows live perimeter and accumulated length while constructing artwork`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-tool-rectangle').waitFor();
    if (mode === 'order') await expect.poll(() => page.evaluate(() =>
      (window as any).__drawingFixture.inspect().shapes.some((shape: any) => shape.type === 'order-details'))).toBe(true);
    await page.evaluate(() => (window as any).__drawingFixture.emptyArea());
    const bounds = await page.locator('.tl-canvas').boundingBox();
    if (!bounds) throw new Error('Missing canvas');
    const x = Math.round(bounds.x + bounds.width * .25), y = Math.round(bounds.y + bounds.height * .4);
    const live = page.getByTestId('cad-live-path-length');
    await page.getByTestId('drawing-tool-rectangle').click();
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + 120, y + 64, { steps: 6 });
    await expect(live).toHaveText('Perimeter 97.37 mm');
    await page.mouse.up();
    await expect(live).toHaveCount(0);
    await page.getByTestId('drawing-tool-ellipse').click();
    await page.mouse.move(x + 168, y); await page.mouse.down();
    await page.mouse.move(x + 328, y + 80, { steps: 4 });
    await expect(live).toHaveText('Perimeter ≈ 102.54 mm');
    await page.mouse.up(); await expect(live).toHaveCount(0);
    await page.getByTestId('drawing-tools-curves').click();
    await page.getByTestId('drawing-flyout-cad-polyline').click();
    await page.mouse.click(x, y + 150); await page.mouse.click(x + 100, y + 150);
    await page.mouse.move(x + 100, y + 225, { steps: 6 });
    await expect(live).toHaveText('Total path length 46.30 mm');
    await page.keyboard.press('Escape'); await expect(live).toHaveCount(0);
    await page.getByTestId('drawing-tools-curves').click();
    await page.getByTestId('drawing-flyout-cad-bezier').click();
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x, y - 80, { steps: 4 }); await page.mouse.up();
    await expect(live).toHaveCount(0);
    await page.mouse.click(x + 100, y);
    await expect(live).toContainText('Total path length ≈');
    const millimetres = Number((await live.textContent() ?? '').match(/[\d.]+/)?.[0]);
    expect(millimetres).toBeGreaterThan(26.46);
    await page.keyboard.press('Enter'); await expect(live).toHaveCount(0);
  });

  test(`${mode} floats a toolbox group and draws a three-point tilted rectangle`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-tool-rectangle').waitFor();
    const scene = () => page.evaluate(() => (window as any).__drawingFixture.inspect());
    if (mode === 'order') await expect.poll(async () => (await scene()).shapes.some((s: any) => s.type === 'order-details')).toBe(true);
    await page.evaluate(() => (window as any).__drawingFixture.emptyArea());
    await page.getByTestId('drawing-tools-rectangle').click();
    await page.getByTestId('drawing-float-tool-group').click();
    const palette = page.getByRole('toolbar', { name: 'Rectangle', exact: true });
    const grip = palette.getByRole('button', { name: 'Move tool palette' });
    const before = await palette.boundingBox();
    await grip.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await palette.boundingBox())?.x).toBe(before!.x + 8);
    await palette.getByTestId('drawing-palette-cad-rectangle-three').click();
    const area = await page.locator('.drawing-viewport').boundingBox();
    const x = area!.x + area!.width * .50, y = area!.y + area!.height * .45;
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + 110, y + 50, { steps: 8 }); await page.mouse.up();
    await page.mouse.click(x + 70, y + 110);
    await expect.poll(async () => {
      const state = await scene();
      const shape = state.shapes.find((s: any) => state.selected.includes(s.id));
      return shape?.type === 'cad-path' && shape.props.closed && Math.abs(shape.rotation) > .1;
    }).toBe(true);
    await expect(palette).toBeVisible();
    await palette.getByRole('button', { name: 'Close' }).click();
    await expect(palette).toHaveCount(0);
  });

  test(`${mode} exposes outline and fill on the rail and navigates the Zoom submenu one level at a time`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await expect(page.getByTestId('drawing-tool-outline')).toBeVisible();
    await expect(page.getByTestId('drawing-paint')).toBeVisible();
    const view = page.locator('[data-drawing-menu="view"]');
    await view.locator('> summary').click();
    const zoom = view.locator('[data-drawing-submenu="zoomViews"]');
    await zoom.locator('> summary').focus();
    await page.keyboard.press('ArrowRight');
    await expect(zoom.locator('[data-command="zoom-in"]')).toBeFocused();
    await page.keyboard.press('End');
    await expect(zoom.locator('[data-command="zoom-reset"]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(zoom.locator('> summary')).toBeFocused();
    await expect(zoom).not.toHaveAttribute('open', '');
    await page.keyboard.press('Escape');
    await expect(view).not.toHaveAttribute('open', '');
  });

  test(`${mode} toolbox switches flyouts on hover and supports one-handed keyboard selection`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await expect(page.getByTestId('drawing-tool-rectangle')).toBeVisible();
    await expect(page.getByTestId('drawing-tool-nodes')).toBeVisible();
    await expect(page.getByTestId('drawing-tool-zoom')).toBeVisible();
    await page.getByTestId('drawing-tools-cut').click();
    await expect(page.getByTestId('drawing-flyout-eraser')).toBeVisible();
    await page.getByTestId('drawing-tool-zoom').hover();
    await expect(page.getByTestId('drawing-flyout-hand')).toBeVisible();
    await expect(page.getByTestId('drawing-flyout-eraser')).toHaveCount(0);
    await page.keyboard.press('Escape');

    const shapes = page.getByTestId('drawing-tool-pentagon');
    await shapes.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('drawing-flyout-pentagon')).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.getByTestId('drawing-flyout-diamond')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(shapes).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('drawing-tool-star')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('drawing-tool-star').focus();
    await page.keyboard.press('Home');
    await expect(page.getByTestId('drawing-tool-select')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('drawing-tool-nodes')).toBeFocused();

    const star = await page.getByTestId('drawing-tool-star').boundingBox();
    if (!star) throw new Error('Missing star tool');
    await page.mouse.move(star.x + 6, star.y + 6);
    await page.mouse.down();
    const diamond = page.getByTestId('drawing-flyout-diamond');
    await expect(diamond).toBeVisible();
    await diamond.hover();
    await page.mouse.up();
    await expect(page.getByTestId('drawing-tool-diamond')).toHaveAttribute('aria-pressed', 'true');
  });
}


test('tool names persist across canvases and automatically make room on narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto('/drawing-workspace.html?mode=idea');
  const toggle = page.getByTestId('drawing-tool-names');
  const name = page.getByTestId('drawing-tool-rectangle').locator('.drawing-rail-tool-name');
  await toggle.click();
  await expect(name).toBeVisible();
  await page.getByTestId('drawing-tools-rectangle').click();
  await expect(page.getByTestId('drawing-flyout-cad-rectangle-three')).toBeVisible();
  await page.goto('/drawing-workspace.html?mode=order');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(name).toBeVisible();
  await page.getByLabel('Workspace width').selectOption({ label: '390 px' });
  await expect(name).toBeHidden();
  await page.getByLabel('Workspace width').selectOption({ label: 'Full width' });
  await expect(name).toBeVisible();
  await toggle.click();
  await expect(name).toBeHidden();
});

test('quick customize hides tool families, keeps Pick and restores the toolbox across canvases', async ({ page }) => {
  await page.setViewportSize({ width: 1080, height: 680 });
  await page.goto('/drawing-workspace.html?mode=idea');
  const customize = page.getByTestId('drawing-customize-tools');
  const dialog = page.getByRole('dialog', { name: 'Customize toolbox' });
  await page.getByTestId('drawing-tool-rectangle').focus();
  await customize.focus();
  await page.keyboard.press('Enter');
  const rectangle = dialog.getByRole('checkbox', { name: 'Rectangle', exact: true });
  await expect(dialog.getByRole('checkbox', { name: 'Pick tools', exact: true })).toBeDisabled();
  await rectangle.focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('drawing-tool-rectangle')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(customize).toBeFocused();
  await expect(page.getByTestId('drawing-tool-select')).toHaveAttribute('tabindex', '0');
  await page.goto('/drawing-workspace.html?mode=order');
  await expect(page.getByTestId('drawing-tool-select')).toBeVisible();
  await expect(page.getByTestId('drawing-tool-rectangle')).toHaveCount(0);
  await customize.click();
  await expect(rectangle).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Restore all tools' }).click();
  await expect(rectangle).toBeChecked();
  await expect(page.getByTestId('drawing-tool-rectangle')).toBeVisible();
});

test('two-column toolbox fits more tools on a laptop and remembers the layout in Order', async ({ page }) => {
  await page.setViewportSize({ width: 1150, height: 650 });
  await page.goto('/drawing-workspace.html?mode=idea');
  const pick = page.getByTestId('drawing-tool-select');
  const shape = page.getByTestId('drawing-tool-nodes');
  const compactPair = async () => {
    const [a, b] = await Promise.all([pick.boundingBox(), shape.boundingBox()]);
    return !!a && !!b && Math.abs(a.y - b.y) < 1 && b.x >= a.x + a.width;
  };
  await page.getByTestId('drawing-customize-tools').click();
  await page.getByRole('combobox', { name: 'Toolbox layout' }).selectOption('two');
  await page.keyboard.press('Escape');
  await expect.poll(compactPair).toBe(true);
  await page.getByTestId('drawing-tools-rectangle').click();
  await expect(page.getByTestId('drawing-flyout-cad-rectangle-three')).toBeVisible();
  await page.goto('/drawing-workspace.html?mode=order');
  await expect.poll(compactPair).toBe(true);
  await page.getByLabel('Workspace width').selectOption({ label: '390 px' });
  await expect.poll(compactPair).toBe(false);
  await page.getByLabel('Workspace width').selectOption({ label: 'Full width' });
  await expect.poll(compactPair).toBe(true);
});

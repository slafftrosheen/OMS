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
  test(`${mode} subdivides selected compound edges from the Shape property bar`, async ({ page }) => {
    await load(page, mode);
    await page.getByTestId('drawing-objects-toggle').click();
    await page.getByTestId('drawing-object-tree').getByRole('treeitem', { name: 'Letter A', exact: true }).click();
    const before = await artwork(page);
    await page.getByTestId('drawing-tool-nodes').click();
    await page.getByTestId('drawing-property-node-arrange').click();
    await page.getByTestId('drawing-cad-node-arrange').getByRole('button', { name: 'Select all nodes', exact: true }).click();
    await expect(page.getByTestId('drawing-selected-segments')).toContainText('8');
    await page.getByTestId('drawing-segments-curve').click();
    await expect(page.getByTestId('drawing-segments-curve')).toBeDisabled();
    await page.getByTestId('drawing-segments-line').click();
    await expect(page.getByTestId('drawing-segments-line')).toBeDisabled();
    expect(await artwork(page)).toEqual(before);
    await page.getByTestId('drawing-segments-split').click();
    await expect.poll(async () => (await artwork(page)).find((shape: any) => shape.id === 'shape:corel-a').props.contours.map((c: any) => c.nodes.length)).toEqual([8, 8]);
    await expect(page.getByTestId('drawing-node-selection-count')).toContainText('8');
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
    await expect(buttons.getByRole('button')).toHaveCount(6);
    const shaping = page.getByTestId('drawing-cad-shaping');
    const operation = shaping.getByRole('combobox', { name: 'Operation', exact: true });
    for (const id of ['weld', 'trim', 'intersect', 'backMinusFront']) {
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

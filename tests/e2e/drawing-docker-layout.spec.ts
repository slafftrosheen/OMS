import { expect, test } from '@playwright/test';

for (const mode of ['order', 'idea']) {
  test(`${mode} names inactive docker tabs and preserves tree selection when the rail collapses`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`/drawing-workspace.html?mode=${mode}&corel-editing=1`);
    await page.getByRole('button', { name: 'Load Corel editing example' }).click();
    const rail = page.locator('.drawing-docker-tabs');
    const objects = rail.getByTestId('drawing-objects-toggle');
    await expect(objects.locator('.drawing-docker-tab-name')).toBeVisible();
    await objects.click();
    const docker = page.locator('.drawing-docker');
    await expect(docker.getByRole('heading', { level: 2, name: 'Objects', exact: true })).toBeVisible();
    const tree = docker.getByRole('tree');
    const row = tree.getByRole('treeitem', { name: 'Letter A', exact: true });
    await row.click();
    await expect(row).toHaveAttribute('aria-selected', 'true');
    await objects.focus();
    await objects.press('End');
    await rail.getByTestId('drawing-clipart-toggle').press('Escape');
    await expect(docker).toBeHidden();
    await expect(objects).toBeFocused();
    await objects.press('Enter');
    await expect(row).toHaveAttribute('aria-selected', 'true');
    await docker.getByRole('searchbox', { name: 'Find objects' }).fill('Panel B');
    await expect(tree.getByRole('treeitem')).toHaveCount(1);
    await docker.getByRole('button', { name: 'Reveal selection' }).click();
    await expect(row).toBeFocused();
    const shortcuts = docker.locator('.drawing-tree-shortcuts');
    await shortcuts.locator('summary').click();
    await expect(shortcuts).toHaveAttribute('open', '');
    await expect(shortcuts.getByText(/Front objects appear first/)).toBeVisible();
  });
}

for (const mode of ['idea', 'order']) {
  test(`${mode} resizes dockers by keyboard and drag, remembers the width and preserves the compact canvas`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 920 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    const splitter = page.getByRole('separator', { name: 'Resize panel' });
    const docker = page.locator('.drawing-docker');
    const drawerWidth = () => docker.evaluate(node => Math.round(node.getBoundingClientRect().width));
    await expect(splitter).toHaveAttribute('aria-valuenow', '280');
    await splitter.press('ArrowLeft');
    await expect.poll(drawerWidth).toBe(288);
    await splitter.press('Shift+ArrowRight');
    await expect.poll(drawerWidth).toBe(256);
    const bounds = await splitter.boundingBox();
    if (!bounds) throw new Error('Splitter was not rendered');
    const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 96, y);
    await page.mouse.up();
    await expect.poll(drawerWidth).toBe(352);
    await page.reload();
    await expect(splitter).toHaveAttribute('aria-valuenow', '352');
    await expect.poll(drawerWidth).toBe(352);
    await page.setViewportSize({ width: 720, height: 920 });
    await expect(splitter).toHaveCount(0);
    await expect.poll(drawerWidth).toBe(280);
    await page.setViewportSize({ width: 1440, height: 920 });
    await expect(splitter).toHaveAttribute('aria-valuenow', '352');
    await splitter.dblclick();
    await expect.poll(drawerWidth).toBe(280);
  });
}

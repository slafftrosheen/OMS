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

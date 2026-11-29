import { expect, test } from '@playwright/test';

for (const mode of ['idea', 'order']) {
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


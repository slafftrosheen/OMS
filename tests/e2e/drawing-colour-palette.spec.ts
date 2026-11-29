import { expect, test } from '@playwright/test';

test('RGB samples keep their colour on native artwork and set the next outline on a calibrated empty page', async ({ page }) => {
  await page.goto('/drawing-workspace.html?mode=idea');
  const samples = page.locator('[data-rgb-sample]');
  await expect(samples).toHaveCount(32);
  await page.getByTestId('drawing-tool-select').click();
  const nativePoint = await page.evaluate(() => (window as any).__drawingFixture.pickStack());
  await page.mouse.click(nativePoint.x, nativePoint.y);
  await expect.poll(() => page.evaluate(() => (window as any).__drawingFixture.inspect().selected.length)).toBe(1);
  const well = page.locator('[data-rgb-sample="#00ffff"]');
  await expect(well).toBeDisabled();
  await expect(well).toHaveCSS('cursor', 'not-allowed');
  await expect(well).toHaveAccessibleDescription(/Exact RGB needs CAD artwork/);
  expect(await samples.evaluateAll(elements => elements.every(element => {
    const rgb = element.getAttribute('data-rgb-sample')!;
    const channels = [1, 3, 5].map(index => parseInt(rgb.slice(index, index + 2), 16));
    const style = getComputedStyle(element);
    return style.opacity === '1' && style.backgroundColor === `rgb(${channels.join(', ')})`;
  }))).toBe(true);
  await page.evaluate(() => {
    (window as any).__drawingFixture.dimensionSample(40, 25);
    (window as any).__drawingFixture.emptyArea();
  });
  await page.locator('.drawing-viewport').click({ position: { x: 80, y: 90 } });
  const scene = () => page.evaluate(() => (window as any).__drawingFixture.inspect());
  await expect.poll(async () => (await scene()).selected.length).toBe(0);
  await expect(well).toHaveAccessibleDescription('Sets the outline colour for the next CAD object.');
  await expect(well).toBeEnabled();
  const before = (await scene()).shapes;
  await well.click();
  await expect.poll(async () => (await scene()).page.meta.omsOutlineDefaults.outline.stroke).toBe('#00ffff');
  expect((await scene()).shapes).toEqual(before);
  await expect(well).toHaveAttribute('data-outline', 'true');
});

for (const mode of ['order', 'idea']) {
  test(`${mode} palette edits CAD fill and outline independently with the mouse and keyboard`, async ({ page }) => {
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    const red = page.getByTestId('drawing-colour-red'), blue = page.getByTestId('drawing-colour-blue');
    const none = page.getByTestId('drawing-colour-none');
    await expect(red).toBeVisible();
    await page.evaluate(() => (window as any).__drawingFixture.pickMoveSample());
    const paint = () => page.evaluate(() => (window as any).__drawingFixture.inspect().shapes
      .find((shape: any) => shape.id === 'shape:pick-source').meta.omsVectorPaint);
    const pureRed = page.getByTestId('drawing-colour-ff0000'), black = page.getByTestId('drawing-colour-000000');
    await black.click();
    expect((await paint()).fill).toBe('#000000');
    await pureRed.click({ button: 'right' });
    expect(await paint()).toMatchObject({ fill: '#000000', stroke: '#ff0000' });
    await red.click();
    const first = await paint();
    await blue.click({ button: 'right' });
    const second = await paint();
    expect(second.fill).toBe(first.fill);
    expect(second.stroke).not.toBe(first.stroke);
    await none.click();
    expect(await paint()).toMatchObject({ fill: 'none', stroke: second.stroke });
    await blue.press('Enter');
    await none.press('Shift+Enter');
    expect(await paint()).toMatchObject({ fill: second.stroke, stroke: 'none' });
    await blue.press('ArrowLeft');
    const shades = page.getByRole('group', { name: 'Colour variations' });
    const tint = shades.getByRole('button').nth(2);
    const hex = await tint.getAttribute('aria-label');
    await tint.press('Shift+Enter');
    expect(await paint()).toMatchObject({ fill: second.stroke, stroke: hex });
    await expect(blue).toBeFocused();
    await blue.press('Home');
    await expect(none).toBeFocused();
    await page.evaluate(() => (window as any).__drawingFixture.roundTrip());
    expect(await paint()).toMatchObject({ fill: second.stroke, stroke: hex });
  });
}

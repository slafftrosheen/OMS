import { expect, test, type Locator } from '@playwright/test';
import { jsPDF } from 'jspdf';

function drawingPdf(colors: [number, number, number][]) {
  const pdf = new jsPDF({ unit: 'pt', format: [440, 320], orientation: 'landscape' });
  colors.forEach((color, index) => {
    if (index) pdf.addPage();
    pdf.setFillColor(...color);
    pdf.rect(0, 0, 440, 320, 'F');
  });
  return { name: 'drawing.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf.output('arraybuffer')) };
}

function pixel(image: Locator) {
  return image.evaluate(async (element: HTMLImageElement) => {
    await element.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d')!;
    context.drawImage(element, 0, 0, 1, 1);
    return Array.from(context.getImageData(0, 0, 1, 1).data);
  });
}

test('CAD imports the PDF page shown in the picker and constrains the selection to the open drawing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto('/drawing-workspace.html?mode=idea');
  await page.getByTestId('drawing-cad-toggle').click();
  await page.getByTestId('drawing-cad-apply').click();
  await page.getByTestId('drawing-cad-task').selectOption('files');
  const intake = page.getByTestId('vector-import');
  const file = intake.getByLabel('Source file', { exact: true });
  const number = intake.getByLabel('Page number', { exact: true });
  const prepare = intake.getByRole('button', { name: 'Prepare preview', exact: true });
  await file.setInputFiles(drawingPdf([[255, 0, 0], [0, 0, 255]]));
  await expect(number).toHaveAttribute('max', '2');
  expect(await pixel(intake.getByRole('img', { name: 'Source page 1' }))).toEqual([255, 0, 0, 255]);
  await intake.getByRole('button', { name: 'Next page' }).click();
  expect(await pixel(intake.getByRole('img', { name: 'Source page 2' }))).toEqual([0, 0, 255, 255]);
  await prepare.click();
  expect(await pixel(intake.getByTestId('vector-review').getByRole('img', { name: 'Original' }))).toEqual([0, 0, 255, 255]);
  await number.fill('3');
  await expect(prepare).toBeDisabled();
  await expect(number).toHaveAttribute('aria-invalid', 'true');

  await file.setInputFiles(drawingPdf([[0, 255, 0]]));
  await expect(number).toHaveValue('1');
  await expect(number).toHaveAttribute('max', '1');
  expect(await pixel(intake.getByRole('img', { name: 'Source page 1' }))).toEqual([0, 255, 0, 255]);
  await expect(intake.getByTestId('vector-review')).toHaveCount(0);
});

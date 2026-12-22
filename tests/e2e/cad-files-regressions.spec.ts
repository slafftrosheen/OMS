import {test,expect} from '@playwright/test';
import DxfParser, { type IEllipseEntity, type ILineEntity, type ILwpolylineEntity } from 'dxf-parser';
import { makePressTestProfile, pressTestRecipe } from '../helpers/press-profile';
import {readFileSync} from 'node:fs';
import {jsPDF} from 'jspdf';
const dxf=readFileSync('tests/fixtures/cad/production-reference.dxf');
const fileId='22222222-2222-4222-8222-222222222222';
for (const mode of ['idea', 'order']) {
  test(`${mode} reviews an endpoint gap and hands it off to batch join`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-cad-toggle').click();
    await page.getByTestId('drawing-cad-apply').click();
    const task = page.getByTestId('drawing-cad-task');
    await task.selectOption('files');
    const intake = page.getByTestId('drawing-cad-import');
    await intake.locator('summary').click();
    const source = [0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES',
      0, 'LINE', 10, 0, 20, 0, 11, 40, 21, 0,
      0, 'LINE', 10, 40.06, 20, 0, 11, 80, 21, 0,
      0, 'CIRCLE', 10, 40, 20, 15, 40, 6, 0, 'ENDSEC', 0, 'EOF', '',
    ].join('\n');
    await intake.getByLabel('DXF file', { exact: true }).setInputFiles({
      name: 'endpoint-gap.dxf', mimeType: 'application/dxf', buffer: Buffer.from(source),
    });
    await intake.getByRole('button', { name: 'Prepare preview', exact: true }).click();
    await intake.getByTestId('drawing-cad-apply-plan').click();
    const scene = () => page.evaluate(() => (window as any).__drawingFixture.inspect());
    const originals = (await scene()).shapes;
    await task.selectOption('preflight');
    const preflight = page.getByTestId('drawing-preflight');
    await preflight.getByRole('checkbox', { name: 'Check endpoint gaps' }).check();
    await preflight.getByLabel('Maximum endpoint gap (mm)').fill('0.075');
    await preflight.getByRole('button', { name: 'Check drawing', exact: true }).click();
    const gap = preflight.getByRole('listitem').filter({ hasText: 'Gap between open ends' });
    await expect(gap).toContainText('0.06 mm');
    await gap.getByRole('button', { name: 'Review join', exact: true }).click();
    await expect(task).toHaveValue('edit');
    const repair = page.getByTestId('drawing-join-batch');
    await expect(repair.getByTestId('drawing-join-batch-tolerance')).toHaveValue('0.075');
    expect((await scene()).selected).toHaveLength(2);
    await repair.getByTestId('drawing-join-batch-review').click();
    expect((await scene()).shapes).toEqual(originals);
    await repair.getByTestId('drawing-join-batch-apply').click();
    const circle = originals.find((shape: any) => shape.type === 'cad-ellipse');
    expect((await scene()).shapes.find((shape: any) => shape.id === circle.id)).toEqual(circle);
    expect((await scene()).selected).toHaveLength(1);
    await task.selectOption('files');
    await page.getByTestId('drawing-cad-review').click();
    const download = page.waitForEvent('download');
    await page.getByTestId('drawing-cad-download').click();
    const [entity] = new DxfParser().parseSync(readFileSync((await (await download).path())!, 'utf8'))!.entities as ILwpolylineEntity[];
    expect(entity.type).toBe('LWPOLYLINE');
    expect(entity.vertices.map(point => point.x)).toEqual([0, 40, 40.06, 80]);
    await page.getByTestId('drawing-undo').click();
    expect((await scene()).shapes).toEqual(originals);
  });
}
for (const mode of ['idea', 'order']) for (const command of ['commonTangents', 'midline'] as const) {
  test(`${mode} reviews and exports ${command === 'midline' ? 'a closed centreline' : 'common tangents'} from Effects`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-cad-toggle').click();
    await page.getByTestId('drawing-cad-apply').click();
    const task = page.getByTestId('drawing-cad-task');
    await task.selectOption('files');
    const intake = page.getByTestId('drawing-cad-import');
    await intake.locator('summary').click();
    const circle = (x: number) => [0, 'CIRCLE', 10, x, 20, 0, 40, 20];
    const loop = (points: number[][]) => [0, 'LWPOLYLINE', 90, points.length, 70, 1, ...points.flatMap(([x, y]) => [10, x, 20, y])];
    const source = [0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES',
      ...(command === 'midline'
        ? [...loop([[0, 0], [100, 0], [100, 40], [0, 40]]), ...loop([[100, 100], [100, 60], [0, 60], [0, 100]])]
        : [...circle(0), ...circle(150)]),
      0, 'ENDSEC', 0, 'EOF', '',
    ].join('\n');
    await intake.getByLabel('DXF file', { exact: true }).setInputFiles({
      name: 'construction.dxf', mimeType: 'application/dxf', buffer: Buffer.from(source),
    });
    await intake.getByRole('button', { name: 'Prepare preview', exact: true }).click();
    await intake.getByTestId('drawing-cad-apply-plan').click();
    const scene = () => page.evaluate(() => (window as any).__drawingFixture.inspect());
    const before = (await scene()).shapes;
    const effects = page.locator('[data-drawing-menu="effects"]');
    await effects.locator(':scope > summary').click();
    await effects.locator(`[data-command="${command}"]`).click();
    const shaping = page.getByTestId('drawing-cad-shaping');
    const prepare = shaping.getByRole('button', { name: 'Prepare preview', exact: true });
    await prepare.click();
    const review = shaping.getByTestId('drawing-cad-plan');
    await expect(review.getByTestId('drawing-cad-source-preview')).toHaveAttribute('d', /^M.+M/s);
    expect((await scene()).shapes).toEqual(before);
    const modeField = command === 'midline' ? 'drawing-midline-matching' : 'drawing-common-tangent-family';
    await shaping.getByTestId(modeField).selectOption(command === 'midline' ? 'length' : 'outer');
    await expect(review.getByTestId('drawing-cad-apply-plan')).toBeDisabled();
    await prepare.click();
    await review.getByTestId('drawing-cad-apply-plan').click();
    const selected = (await scene()).selected;
    expect(selected).toHaveLength(command === 'midline' ? 1 : 2);
    expect((await scene()).shapes.filter((shape: any) => !selected.includes(shape.id))).toEqual(before);
    await task.selectOption('files');
    await page.getByTestId('drawing-cad-review').click();
    const ready = page.waitForEvent('download');
    await page.getByTestId('drawing-cad-download').click();
    const entities = new DxfParser().parseSync(readFileSync((await (await ready).path())!, 'utf8'))!.entities;
    if (command === 'midline') {
      expect(entities).toHaveLength(1);
      const loop = entities[0] as ILwpolylineEntity;
      expect(loop.type).toBe('LWPOLYLINE');
      expect(loop.shape).toBe(true);
      expect(loop.vertices).toHaveLength(4);
      expect(loop.vertices.map(point => point.y).sort((a, b) => a - b)).toEqual([30, 30, 70, 70]);
    } else {
      const lines = entities as ILineEntity[];
      expect(lines).toHaveLength(2);
      for (const line of lines) {
        expect(line.type).toBe('LINE');
        expect(line.vertices.map(point => point.x)).toEqual([0, 150]);
        expect(line.vertices[0].y).toBe(line.vertices[1].y);
        expect(Math.abs(line.vertices[0].y)).toBe(20);
      }
    }
    await page.getByTestId('drawing-undo').click();
    expect((await scene()).shapes).toEqual(before);
  });
}
for (const mode of ['idea', 'order']) {
 test(`${mode} recovers original CDR bytes after editing an imported page`, async ({page}) => {
  const file = Buffer.from([82,73,70,70,8,0,0,0,67,68,82,55,1,2,3,4]);
  const pdf = new jsPDF(); pdf.rect(10,10,35,20,'S');
  await page.route('**/api/canvas/convert-vector?*', route => route.fulfill({ contentType:'application/pdf',body:Buffer.from(pdf.output('arraybuffer')) }));
  await page.setViewportSize({width:1440,height:950});
  await page.goto(`/drawing-workspace.html?mode=${mode}`);
  await page.getByTestId('drawing-tool-select').waitFor();
  await page.getByTestId('drawing-cad-toggle').click();
  await page.getByTestId('drawing-cad-apply').click();
  await page.getByTestId('drawing-cad-task').selectOption('files');
  const intake = page.getByTestId('vector-import');
  await intake.locator('input[type=file]').setInputFiles({ name:'Cut original.cdr',mimeType:'application/vnd.corel-draw',buffer:file });
  // The Idea fixture has no authenticated asset service. Exercise disk verification there.
  if(mode==='idea') await intake.getByLabel('Keep the original CDR as a private attachment').uncheck();
  await intake.getByRole('button',{name:'Prepare preview'}).click();
  await intake.locator('.drawing-cad-warnings + label input').check();
  await intake.getByTestId('vector-apply').click();
  const sources = page.getByTestId('cdr-originals');
  await sources.locator('summary').click();
  await expect(sources.getByText('Imported objects match the import.')).toBeVisible();
  await page.getByTestId('drawing-tool-select').click();
  await page.evaluate(() => {
    // Keep the imported path selected and restore the keyboard focus to the canvas.
    document.querySelector<HTMLElement>('.tl-container')?.focus();
  });
  await page.keyboard.press('ArrowRight');
  await expect(sources.getByText('Imported objects changed, moved, or were removed.')).toBeVisible();
  const beforeDownload = page.waitForEvent('download');
  if(mode==='idea') await sources.locator('input[type=file]').setInputFiles({ name:'Cut original.cdr',mimeType:'application/vnd.corel-draw',buffer:file });
  else await sources.getByRole('button',{name:'Download verified original'}).click();
  const download = await beforeDownload;
  expect(download.suggestedFilename()).toBe('Cut original.cdr');
  expect(readFileSync((await download.path())!)).toEqual(file);
 });
 test(`${mode} locates a self-crossing cut in imported artwork before DXF export`, async ({page}) => {
  await page.setViewportSize({width:1440,height:950});
  await page.goto(`/drawing-workspace.html?mode=${mode}`);
  await page.getByTestId('drawing-tool-select').waitFor();
  await page.getByTestId('drawing-cad-toggle').click();
  await page.getByTestId('drawing-cad-apply').click();
  const task=page.getByTestId('drawing-cad-task');
  await task.selectOption('files');
  const intake=page.getByTestId('drawing-cad-import');
  await intake.locator('summary').click();
  const source=[0,'SECTION',2,'HEADER',9,'$INSUNITS',70,4,0,'ENDSEC',0,'SECTION',2,'ENTITIES',
   0,'LWPOLYLINE',90,4,70,1,10,0,20,0,10,100,20,100,10,0,20,100,10,80,20,0,
   0,'SPLINE',70,8,71,3,72,8,73,4,74,0,...[0,0,0,0,1,1,1,1].flatMap(k=>[40,k]),
   ...[[209,0],[193,3],[193,-10],[209,9]].flatMap(([x,y])=>[10,x,20,y,30,0]),0,'ENDSEC',0,'EOF',''].join('\n');
  await intake.getByLabel('DXF file',{exact:true}).setInputFiles({name:'crossed-part.dxf',mimeType:'application/dxf',buffer:Buffer.from(source)});
  await intake.getByRole('button',{name:'Prepare preview',exact:true}).click();
  await intake.getByTestId('drawing-cad-apply-plan').click();
  await task.selectOption('preflight');
  const check=page.getByTestId('drawing-preflight');
  await check.getByRole('button',{name:'Check drawing',exact:true}).click();
  await expect(check).toContainText('Self-crossing cut',{timeout:3000});
  await check.getByRole('combobox',{name:'Show',exact:true}).selectOption('crossing');
  const findings=check.getByRole('listitem');
  await expect(findings).toHaveCount(2);
  await expect(findings.filter({hasText:'Segment 1 × Segment 3'})).toHaveCount(1);
  const finding=findings.filter({hasText:'Loop within segment'});
  const before=await page.evaluate(()=>(window as any).__drawingFixture.inspect().shapes);
  await finding.getByRole('button',{name:'Locate',exact:true}).click();
  await expect(page.getByTestId('drawing-preflight-highlight').locator('path')).toBeAttached();
  expect(await page.evaluate(()=>(window as any).__drawingFixture.inspect().shapes)).toEqual(before);
  await check.getByTestId('drawing-preflight-open-dxf').click();
  await expect(page.getByRole('combobox',{name:'Export scope',exact:true})).toHaveValue('preflight');
 });
}
test('locates a shared DXF section and previews the exported shared layer',async({page})=>{
 await page.setViewportSize({width:1440,height:950});
 await page.goto('/drawing-workspace.html?mode=idea');
 await page.getByTestId('drawing-cad-toggle').click();
 await page.getByTestId('drawing-cad-apply').click();
 const task=page.getByTestId('drawing-cad-task');
 await task.selectOption('files');
 const intake=page.getByTestId('drawing-cad-import');
 await intake.locator('summary').click();
 const rectangle=(x:number,y:number,w:number,h:number)=>[0,'LWPOLYLINE',90,4,70,1,10,x,20,y,10,x+w,20,y,10,x+w,20,y+h,10,x,20,y+h];
 const source=[0,'SECTION',2,'HEADER',9,'$INSUNITS',70,4,0,'ENDSEC',0,'SECTION',2,'ENTITIES',
  ...rectangle(0,0,100,50),...rectangle(100,10,40,20),0,'ENDSEC',0,'EOF',''].join('\n');
 await intake.getByLabel('DXF file',{exact:true}).setInputFiles({name:'adjacent-parts.dxf',mimeType:'application/dxf',buffer:Buffer.from(source)});
 await intake.getByRole('button',{name:'Prepare preview',exact:true}).click();
 await intake.getByTestId('drawing-cad-apply-plan').click();
 await task.selectOption('preflight');
 const preflight=page.getByTestId('drawing-preflight');
 await preflight.getByRole('button',{name:'Check drawing',exact:true}).click();
 const finding=preflight.getByRole('listitem').filter({hasText:'Shared straight cut'});
 await expect(finding).toHaveCount(1);
 await finding.getByRole('button',{name:'Locate',exact:true}).click();
 const marker=page.getByTestId('drawing-preflight-highlight');
 await expect(marker.locator('circle')).toHaveCount(2);
 const length=await marker.locator('circle').evaluateAll(nodes=>{
  const [a,b]=nodes;
  return Math.hypot(Number(b.getAttribute('cx'))-Number(a.getAttribute('cx')),Number(b.getAttribute('cy'))-Number(a.getAttribute('cy')));
 });
 expect(length*25.4/96).toBeCloseTo(20,7);
 expect(await page.evaluate(()=>(window as any).__drawingFixture.inspect().selected.length)).toBe(2);
 await preflight.getByTestId('drawing-preflight-open-dxf').click();
 await expect(marker).toHaveCount(0);
 const common=page.getByRole('checkbox',{name:'Cut shared edges once',exact:true});
 await common.check();
 await page.getByTestId('drawing-cad-review').click();
 const report=page.getByTestId('drawing-cad-report');
 // The machine-time estimate inside the report repeats cut lengths; read the report's own figures.
 const figure=(text:string)=>report.locator('dd:not([data-testid="drawing-cut-estimate"] *)').filter({hasText:new RegExp(`^${text}$`)});
 await expect(figure('400 mm')).toBeVisible();
 const preview=page.getByTestId('drawing-dxf-preview');
 await expect(preview.locator('[data-dxf-layer="OMS_SHARED"]')).toBeAttached();
 await preview.getByRole('combobox',{name:'Preview layer',exact:true}).selectOption('OMS_SHARED');
 await expect(preview.locator('[data-dxf-layer]')).toHaveCount(1);
 await expect(preview.getByText('20 mm',{exact:true})).toBeVisible();
 await common.uncheck();
 await expect(preview).toHaveCount(0);
 await expect(figure('400 mm')).toHaveCount(0);
 await page.getByTestId('drawing-cad-review').click();
 await expect(figure('420 mm')).toBeVisible();
 await expect(preview.locator('[data-dxf-layer="OMS_CLOSED"]')).toBeAttached();
 await expect(preview.locator('[data-dxf-layer="OMS_SHARED"]')).toHaveCount(0);
});
test('carries the reviewed Production check scope into DXF after clearing the selection',async({page})=>{
 await page.setViewportSize({width:1440,height:950});
 await page.goto('/drawing-workspace.html?mode=idea');
 await page.getByTestId('drawing-cad-toggle').click();
 await page.getByTestId('drawing-cad-apply').click();
 await page.evaluate(()=>(window as any).__drawingFixture.emptyArea());
 const panel=page.getByTestId('drawing-cad-panel'),task=panel.getByTestId('drawing-cad-task');
 await task.selectOption('draw');
 await panel.locator('summary').filter({hasText:/^Exact geometry$/}).click();
 const geometry=panel.locator('form').filter({has:page.getByTestId('drawing-cad-create')});
 await geometry.getByLabel('Width (mm)',{exact:true}).fill('100');
 await geometry.getByLabel('Height (mm)',{exact:true}).fill('60');
 await panel.getByTestId('drawing-cad-create').click();
 const selected=()=>page.evaluate(()=>(window as any).__drawingFixture.inspect().selected.length);
 await expect.poll(selected).toBe(1);
 await task.selectOption('preflight');
 const check=panel.getByTestId('drawing-preflight');
 await check.getByRole('button',{name:'Check drawing',exact:true}).click();
 await page.locator('.drawing-viewport').click({position:{x:18,y:18}});
 await expect.poll(selected).toBe(0);
 await check.getByTestId('drawing-preflight-open-dxf').click();
 await expect(task).toHaveValue('files');
 await expect(panel.getByRole('combobox',{name:'Export scope',exact:true})).toHaveValue('preflight');
 await panel.getByTestId('drawing-cad-review').click();
 await expect(panel.getByTestId('drawing-cad-report')).toContainText('100 × 60');
 await expect(panel.getByTestId('drawing-cad-download')).toBeEnabled();
 await expect.poll(selected).toBe(0);

 await task.selectOption('document');
 await panel.getByLabel('Drawing scale 1 :',{exact:true}).fill('2');
 await panel.getByTestId('drawing-cad-apply').click();
 await task.selectOption('files');
 await expect(panel.getByTestId('drawing-cad-review')).toBeDisabled();
 await expect(panel.getByTestId('drawing-cad-download')).toBeDisabled();
});
for (const mode of ['idea', 'order']) {
  test(`${mode} DXF layer mapping, color export and layer removal work together`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}`);
    await page.getByTestId('drawing-cad-toggle').click();
    await page.getByTestId('drawing-cad-apply').click();
    const panel = page.getByTestId('drawing-cad-panel');
    await panel.getByTestId('drawing-cad-task').selectOption('files');
    const intake = panel.getByTestId('drawing-cad-import');
    await intake.locator('summary').click();

    const line = (layer: string, y: number, rgb = 0x112233) => [0, 'LINE', 8, layer, 420, rgb, 10, 0, 20, y, 11, 100, 21, y];
    const source = [
      0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES',
      ...line('OMS_JOB_CUT', 0, 0xb01020), ...line('Score guides', 10), ...line('Etching', 15), ...line('0', 20), 0, 'ENDSEC', 0, 'EOF', '',
    ].join('\n');
    const inspect = () => page.evaluate(() => (window as any).__drawingFixture.inspect());
    const before = await inspect();
    await intake.getByLabel('DXF file', { exact: true }).setInputFiles({
      name: 'production-layers.dxf', mimeType: 'application/dxf', buffer: Buffer.from(source),
    });
    const preview = intake.getByRole('button', { name: 'Prepare preview', exact: true });
    const apply = intake.getByTestId('drawing-cad-apply-plan');
    await preview.click();
    await expect(apply).toBeEnabled();
    await intake.getByRole('checkbox', { name: 'Preserve DXF layers', exact: true }).check();
    await intake.getByRole('checkbox', { name: 'Keep imported objects together', exact: true }).check();
    await expect(apply).toBeDisabled();
    await preview.click();
    await expect(intake.getByText('Score guides · New layer', { exact: true })).toBeVisible();
    await expect(intake.getByText('Unassigned (DXF layer 0) (1)', { exact: true })).toBeVisible();
    await intake.getByRole('combobox', { name: 'Destination layer · Etching', exact: true }).selectOption('layer:engrave');
    await apply.click();

    const imported = await inspect();
    const layer = imported.page.meta.omsProductionLayers.find((item: any) => item.name === 'Score guides');
    const group = imported.shapes.find((shape: any) => shape.id === imported.selected[0]);
    expect(group.type).toBe('group');
    expect(imported.shapes.filter((shape: any) => shape.parentId === group.id)

      .map((shape: any) => shape.meta.omsProductionLayer ?? '').sort()).toEqual(['', 'cut', 'engrave', layer.id].sort());
    await panel.getByRole('combobox', { name: 'Cutting layers', exact: true }).selectOption('production');
    await panel.getByRole('checkbox', { name: 'Preserve object colors (R2004)', exact: true }).check();
    await panel.getByTestId('drawing-cad-review').click();
    const exportPreview = panel.getByTestId('drawing-dxf-preview');
    await expect(exportPreview.locator('[data-dxf-layer="OMS_JOB_CUT"] [stroke="#B01020"]')).toBeAttached();
    await expect(exportPreview.locator('[data-dxf-layer="OMS_JOB_ENGRAVE"]')).toBeAttached();
    await expect(exportPreview.locator('[data-dxf-layer="OMS_JOB_SCORE_GUIDES"]')).toBeAttached();
    const report = panel.getByTestId('drawing-cad-report');
    await report.getByText('Why objects were excluded', { exact: true }).click();
    await expect(report.getByText('Unassigned objects', { exact: true })).toBeVisible();

    await page.getByTestId('drawing-objects-toggle').click();
    const layers = page.getByTestId('drawing-production-layers');
    await layers.getByText('Production layers', { exact: true }).click();
    await layers.getByRole('combobox', { name: 'Layer settings', exact: true }).selectOption(layer.id);
    await layers.getByRole('button', { name: 'Remove layer', exact: true }).click();
    const remove = layers.getByRole('button', { name: 'Confirm removal', exact: true });
    await expect(remove).toBeDisabled();
    await layers.getByRole('combobox', { name: 'Move objects to', exact: true }).selectOption('layer:bend');
    await remove.click();
    await expect(layers.getByRole('combobox', { name: 'Layer settings', exact: true })).toHaveValue('bend');
    const moved = await inspect();
    expect(moved.page.meta.omsProductionLayers.some((item: any) => item.id === layer.id)).toBe(false);
    expect(moved.shapes.filter((shape: any) => shape.parentId === group.id).some((shape: any) => shape.meta.omsProductionLayer === 'bend')).toBe(true);

    await page.getByTestId('drawing-undo').click();
    expect((await inspect()).page.meta.omsProductionLayers).toEqual(imported.page.meta.omsProductionLayers);
    await page.getByTestId('drawing-undo').click();
    const undone = await inspect();
    expect(undone.shapes.length).toBe(before.shapes.length);
    expect(undone.page.meta.omsProductionLayers).toEqual(before.page.meta.omsProductionLayers);
  });
}
test('new draft previews a DXF with geometry and retains its source file',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',r=>r.fulfill({json:[]}));
 await page.goto('/production-intake.html?new');
 await page.locator('#file-upload').setInputFiles({name:'laser-part.dxf',mimeType:'application/dxf',buffer:dxf});
 await expect(page.getByTestId('dxf-preview-svg')).toBeVisible({timeout:20000});
 const paths = page.getByTestId('dxf-preview-svg').locator('path');
 await expect(paths).toHaveCount(4);
 const contours = await paths.evaluateAll(items => items.reduce((total, item) =>
   total + (item.getAttribute('d')?.match(/M/g)?.length ?? 0), 0));
 expect(contours).toBe(7);
 await expect(page.locator('.file-list-name')).toHaveText('laser-part.dxf');
 expect(errors).toEqual([]);
});
test('production pocket lists permitted files and downloads through the authenticated endpoint',async({page})=>{
 await page.route('**/api/files?**',r=>r.fulfill({headers:{'X-Total-Count':'1'},json:[{id:fileId,originalName:'laser-part.dxf',mimeType:'application/dxf',file_type:'laser'}]}));
 await page.route(`**/api/files/${fileId}/download*`,r=>r.fulfill({body:dxf,contentType:'application/dxf',headers:{'Content-Disposition':'attachment; filename="laser-part.dxf"'}}));
 await page.goto('/drawing-workspace.html?mode=order&persisted');
 const pocket=page.getByTestId('production-pocket-laser');
 await expect(pocket.getByRole('link',{name:/laser-part.dxf/})).toBeAttached({timeout:20000});
 await expect(pocket.getByRole('link',{name:/laser-part.dxf/})).toHaveAttribute('href',`/api/files/${fileId}/download`);
 await page.getByRole('button',{name:'Toggle read only'}).click();
 await expect(pocket.getByRole('link',{name:/laser-part.dxf/})).toBeAttached();
 const downloading=page.waitForEvent('download');
 await pocket.getByRole('link',{name:/laser-part.dxf/}).click();
 expect((await downloading).suggestedFilename()).toBe('laser-part.dxf');
 await page.route('**/api/files?**',r=>r.fulfill({status:403,json:{message:'Forbidden'}}));
 await page.reload();
 await expect(page.getByTestId('production-pocket-laser').getByRole('alert')).toBeAttached();
 await expect(page.getByRole('link',{name:/laser-part.dxf/})).toHaveCount(0);
});
test('native Bézier pointer gestures survive validation and snapshot reload',async({page})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/drawing-workspace.html?mode=idea');
 await page.getByTestId('drawing-cad-toggle').click();
 await page.getByTestId('drawing-cad-apply').click();
 await page.getByTestId('drawing-tools-curves').click();
 await page.getByTestId('drawing-flyout-cad-bezier').click();
 const area=await page.locator('.drawing-viewport').boundingBox();if(!area)throw Error('Canvas missing');
 await page.mouse.click(area.x+100,area.y+120);
 await page.mouse.move(area.x+230,area.y+180);await page.mouse.down();
 await page.mouse.move(area.x+260,area.y+140,{steps:5});await page.mouse.up();
 await page.keyboard.press('Enter');
 const curves=()=>page.evaluate(()=>(window as any).__drawingFixture.inspect().shapes.filter((s:any)=>s.type==='cad-bezier'));
 await expect.poll(async()=>(await curves()).length).toBe(1);
 const curve=(await curves())[0];expect(curve.props.contours[0].nodes).toHaveLength(2);
 for(const node of curve.props.contours[0].nodes)expect(node).not.toHaveProperty('z');
 await page.getByTestId('drawing-undo').click();await expect.poll(async()=>(await curves()).length).toBe(0);
 await page.getByTestId('drawing-redo').click();await expect.poll(async()=>(await curves()).length).toBe(1);
 await page.evaluate(()=>(window as any).__drawingFixture.roundTrip());
 expect((await curves())[0].props.contours).toEqual(curve.props.contours);expect(errors).toEqual([]);
});
test('new draft keeps the selected pocket and canonical download reference after saving',async({page})=>{
 const {default:appConfig}=await import(new URL('../../svelte.config.js',import.meta.url).href);
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const orderId='11111111-1111-4111-8111-111111111111';let uploadPocket='',saved:any=null;
 await page.route('**/api/**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname;
  if(request.method()==='GET')return route.fulfill({json:[]});
  if(path==='/api/draft-orders')return route.fulfill({status:201,json:{order:{id:orderId,updated_at:'2026-11-11T12:00:00Z'}}});
  if(path==='/api/files/upload'){
   const body=await new Response(new Uint8Array(request.postDataBuffer()!),{headers:{'content-type':request.headers()['content-type']}}).formData();
   uploadPocket=String(body.get('file_type'));return route.fulfill({status:201,json:{file:{id:fileId}}});
  }
  if(path.endsWith('/canvas-state')){saved=request.postDataJSON();return route.fulfill({json:{updatedAt:'2026-11-11T12:00:01Z'}});}
  return route.fulfill({status:405,json:{message:'Unexpected test write'}});
 });
 // Match the production policy: local canvas cards fetch their Blob source.
 await page.route('**/production-intake.html?new',async route=>{
  const response=await route.fetch();
  const connect=appConfig.kit?.csp?.directives?.['connect-src']??[];
  return route.fulfill({response,headers:{...response.headers(),'content-security-policy':`connect-src ${connect.join(' ')}`}});
 });
 await page.goto('/production-intake.html?new');
 await page.locator('#clientName').fill('TEST ONLY CAD pocket');await page.locator('#deadline').fill('2099-11-25');
 await page.locator('#file-upload').setInputFiles({name:'router-part.dxf',mimeType:'application/dxf',buffer:dxf});
 await page.getByRole('button',{name:'Drawing',exact:true}).click();
 await expect(page.getByTestId('production-pocket-visuals').getByRole('link',{name:/router-part.dxf/})).toBeAttached({timeout:20000});
 await expect(page.locator('.drawing-viewport').getByTestId('dxf-preview-svg')).toBeAttached();
 await page.getByRole('button',{name:'Form',exact:true}).click();
 await page.getByRole('combobox',{name:'Production file pocket: router-part.dxf'}).selectOption('cnc');
 await page.getByRole('button',{name:'Save draft',exact:true}).click();
 await expect.poll(()=>saved!==null).toBe(true);
 expect(uploadPocket).toBe('cnc');
 const store=saved.snapshot.document?.store??saved.snapshot.store;
 const documents=Object.values(store).filter((record:any)=>record.type==='document') as any[];
 expect(documents).toHaveLength(1);expect(documents[0].props.fileId).toBe(fileId);
 expect(documents[0].props.url).toBe(`/api/files/${fileId}/download`);
 expect(documents[0].meta.omsFilePocket).toBe('cnc');
 expect(store[documents[0].parentId].meta.omsFilePocket).toBe('cnc');expect(errors).toEqual([]);
});
test('initially readonly orders without a saved canvas still list permitted files',async({page})=>{
 await page.route('**/api/files?**',r=>r.fulfill({headers:{'X-Total-Count':'1'},json:[{id:fileId,originalName:'reader-part.dxf',mimeType:'application/dxf',file_type:'bender'}]}));
 await page.goto('/drawing-workspace.html?mode=order&readonly&persisted');
 const pocket=page.getByTestId('production-pocket-bender');
 await expect(pocket.getByRole('link',{name:/reader-part.dxf/})).toBeVisible({timeout:15000});
 await expect(pocket.getByRole('button',{name:'Add files'})).toBeDisabled();
});

test('saves the reviewed DXF to CNC with provenance and reuses the review after retry', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  const uploads: Array<{ review: any; body: Buffer }> = [];
  let attachment: Record<string, unknown> | null = null;
  await page.route('**/api/files?*', async route => {
    await route.fulfill({ json: attachment ? [attachment] : [], headers: { 'X-Total-Count': attachment ? '1' : '0' } });
  });
  await page.route('**/api/files/upload', async route => {
    const body = route.request().postDataBuffer()!;
    const contentType = route.request().headers()['content-type'];
    const parsed = await new Response(new Uint8Array(body), { headers: { 'content-type': contentType } }).formData();
    const review = JSON.parse(String(parsed.get('canvas_dxf_release')));
    uploads.push({ review, body });
    expect(parsed.get('file_type')).toBe('cnc');
    if (uploads.length === 1) {
      await route.fulfill({ status: 503, json: { message: 'Try again' } });
      return;
    }
    attachment = { id: fileId, originalName: 'Panel.dxf', mimeType: 'application/dxf', file_type: 'cnc', canvasDxfRelease: review };
    await route.fulfill({ status: 201, json: { success: true, file: attachment } });
  });
  await page.goto('/drawing-workspace.html?mode=order&persisted');
  await page.getByTestId('drawing-files').click();
  const enable = page.getByRole('button', { name: 'Enable CAD in mm at 1:1', exact: true });
  if (await enable.isVisible()) await enable.click();
  const intake = page.getByTestId('drawing-cad-import');
  await intake.locator('summary').click();
  await intake.getByLabel('DXF file', { exact: true }).setInputFiles({
    name: 'Panel-source.dxf', mimeType: 'application/dxf', buffer: dxf,
  });
  await intake.getByRole('button', { name: 'Prepare preview', exact: true }).click();
  await intake.getByTestId('drawing-cad-apply-plan').click();
  await page.getByTestId('drawing-cad-task').selectOption('preflight');
  const check = page.getByTestId('drawing-preflight');
  await check.getByRole('checkbox', { name: 'Check between contours', exact: true }).check();
  await check.getByRole('button', { name: 'Check drawing', exact: true }).click();
  await check.getByTestId('drawing-preflight-open-dxf').click();
  await page.getByTestId('drawing-cad-cut-order').check();
  await page.getByTestId('drawing-cad-review').click();
  const download = page.waitForEvent('download');
  await page.getByTestId('drawing-cad-download').click();
  const exported = readFileSync((await (await download).path())!);

  const save = page.getByTestId('production-export');
  await save.getByRole('textbox').fill('Panel');
  const release = save.getByRole('button', { name: /Save into CNC/ });
  await release.click();
  await expect.poll(() => uploads.length).toBe(1);
  await expect(release).toBeEnabled();
  await release.click();
  await expect.poll(() => uploads.length).toBe(2);
  expect(uploads[0].review).toEqual(uploads[1].review);
  expect(uploads[1].review).toMatchObject({
    scope: 'preflight', curves: 'spline', toleranceMm: null, omitted: 0,
    preflight: {
      scope: 'selected', checked: expect.any(Number), thresholdMm: .1,
      contourPairs: { crossings: expect.any(Number), contacts: expect.any(Number), incomplete: false },
    },
    cutOrder: { status: expect.stringMatching(/^(kept|reordered)$/), beforeMm: expect.any(Number), afterMm: expect.any(Number) },
  });
  expect(uploads[1].review.revision).toMatch(/^[0-9a-f]{64}$/);
  expect(uploads[1].body.includes(exported)).toBe(true);

  const pocket = page.getByTestId('production-pocket-cnc');
  await expect(pocket.getByRole('link', { name: 'Download Panel.dxf' })).toHaveAttribute('href', `/api/files/${fileId}/download`);
  // The import zooms to the cut geometry. Bring the order frames back into view to open the CNC receipt.
  await page.getByTestId('drawing-fit').click();
  const provenance = pocket.getByText('Reviewed DXF', { exact: true });
  await expect(provenance).toBeInViewport();
  await provenance.click();
  await expect(pocket.getByText(uploads[1].review.revision.slice(0, 12), { exact: true })).toBeVisible();
  await expect(pocket.locator('dt', { hasText: 'Drawing check scope' }).locator('+ dd')).toHaveText('Selection');
  await expect(pocket.locator('dt', { hasText: 'Drawing findings' }).locator('+ dd')).toHaveText(String(uploads[1].review.preflight.issueCount));
  await expect(pocket.locator('dt', { hasText: 'Tool travel before and after' }).locator('+ dd')).toContainText(' → ');
});

for (const mode of ['idea', 'order']) {
  test(`${mode} publishes and previews the named spot plate from the File menu`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`/drawing-workspace.html?mode=${mode}&corel-editing=1`);
    await page.getByTestId('drawing-tool-select').waitFor();
    await page.getByRole('button', { name: 'Load Corel editing example', exact: true }).click();
    const p = await page.evaluate(() => (window as any).__drawingFixture.point('shape:corel-a', .05, .2));
    await page.mouse.click(p.x, p.y);
    const object = page.locator('[data-drawing-menu="object"]');
    await object.locator(':scope > summary').click();
    await object.locator('[data-drawing-submenu="appearance"] > summary').click();
    await object.locator('[data-command="printInks"]').click();
    const ink = page.getByTestId('drawing-print-inks');
    await ink.getByLabel('Ink model').selectOption('spot');
    await ink.getByLabel('Plate name').fill('Sign white');
    await ink.getByLabel('Tint (%)').fill('80');
    await ink.getByLabel('Overprint underlying inks').check();
    await ink.getByRole('button', { name: 'Apply ink', exact: true }).click();
    const file = page.locator('[data-drawing-menu="file"]');
    await file.locator(':scope > summary').click();
    await file.locator('[data-command="printSeparations"]').click();
    const publish = page.getByTestId('vector-export');
    await expect(publish.getByLabel('PDF colours')).toHaveValue('plates');
    await publish.getByLabel('Scope', {exact:true}).selectOption('selected');
    await publish.getByRole('button', {name:'Prepare preview',exact:true}).click();
    const preview = publish.getByTestId('pdf-plate-preview');
    await preview.getByLabel('Preview ink plate').selectOption({ label:'5 · Sign white' });
    await expect(preview.getByRole('img', {name:'Sign white'})).toBeVisible();
    const download = page.waitForEvent('download');
    await publish.getByRole('button', {name:'Download',exact:true}).click();
    const saved = await download;
    expect(saved.suggestedFilename()).toBe('OMS-drawing-separations.pdf');
    expect(readFileSync((await saved.path())!, 'ascii')).toMatch(/\/Count 5\b/);
  });
}

test('press ICC upload converts artwork, embeds the profile and invalidates an old review', async ({ page }) => {
  await page.setViewportSize({width:1440,height:950});
  await page.goto('/drawing-workspace.html?mode=idea&corel-editing=1');
  await page.getByRole('button', {name:'Load Corel editing example',exact:true}).click();
  const point = await page.evaluate(() => (window as any).__drawingFixture.point('shape:corel-a', .05, .2));
  await page.mouse.click(point.x, point.y);
  const file = page.locator('[data-drawing-menu="file"]');
  await file.locator(':scope > summary').click();
  await file.locator('[data-command="printSeparations"]').click();
  const publish = page.getByTestId('vector-export');
  await publish.getByLabel('PDF colours').selectOption('press');
  await publish.getByRole('combobox', {name:'Scope',exact:true}).selectOption('selected');
  const profile = makePressTestProfile();
  const chooser = publish.getByTestId('press-profile-file');
  await chooser.setInputFiles({name:'bad.icc',mimeType:'application/vnd.iccprofile',buffer:Buffer.alloc(144)});
  await expect(publish.getByRole('alert')).toContainText('CMYK');
  const review = publish.getByRole('button', {name:'Prepare preview',exact:true});
  await expect(review).toBeDisabled();
  await chooser.setInputFiles({name:'OMS test press.icc',mimeType:'application/vnd.iccprofile',buffer:Buffer.from(profile)});
  await expect(publish.getByText('OMS test press',{exact:true})).toBeVisible();
  await review.click();
  const download = publish.getByRole('button', {name:'Download',exact:true});
  await expect(download).toBeEnabled();
  const done = page.waitForEvent('download');
  await download.click();
  const text = readFileSync((await (await done).path())!, 'ascii');
  const recipe = pressTestRecipe.map(v => Number((v / 255).toFixed(7))).join(' ');
  expect(text).toContain(recipe + ' k');
  expect(text).toContain(recipe + ' K');
  expect(text).toContain('/OutputIntents');
  expect(text).toContain('/DestOutputProfile');
  expect(text).toContain(Buffer.from(profile).toString('hex') + '>');
  await publish.getByRole('button', {name:'Remove profile'}).click();
  await expect(download).toBeDisabled();
});

for (const mode of ['idea', 'order']) {
 test(`${mode} reviews a tilted DXF arc and exports the projected span natively`, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`/drawing-workspace.html?mode=${mode}`);
  await page.getByTestId('drawing-tool-select').waitFor();
  await page.getByTestId('drawing-cad-toggle').click();
  await page.getByTestId('drawing-cad-apply').click();
  await page.getByTestId('drawing-cad-task').selectOption('files');
  const intake = page.getByTestId('drawing-cad-import');
  await intake.locator('summary').click();
  const source = [
   0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC',
   0, 'SECTION', 2, 'ENTITIES', 0, 'ELLIPSE', 10, 20, 20, 30, 30, 40,
   11, 12, 21, 0, 31, 0, 40, 0.5, 41, 0.3, 42, 1.8, 210, 0, 220, -0.8, 230, 0.6,
   0, 'ENDSEC', 0, 'EOF', '',
  ].join('\n');
  await intake.getByLabel('DXF file', { exact: true }).setInputFiles({
   name: 'tilted-sign-edge.dxf', mimeType: 'application/dxf', buffer: Buffer.from(source),
  });
  const projection = intake.getByRole('combobox', { name: '3D projection', exact: true });
  const preview = intake.getByRole('button', { name: 'Prepare preview', exact: true });
  const apply = intake.getByTestId('drawing-cad-apply-plan');
  await projection.selectOption('yz');
  await preview.click();
  await expect(intake.getByText('Its path may run over the same line twice.', { exact: false })).toBeVisible();
  await expect(apply).toBeDisabled();

  await projection.selectOption('xz');
  await preview.click();
  await expect(intake.getByText('3D geometry is projected into this 2D drawing.', { exact: false })).toBeVisible();
  await expect(intake.getByText('Its path may run over the same line twice.', { exact: false })).toHaveCount(0);
  await intake.getByTestId('drawing-cad-plan').getByRole('checkbox').check();
  await apply.click();
  const snapshot = () => page.evaluate(() => (window as any).__drawingFixture.inspect());
  const imported = await snapshot();
  const shape = imported.shapes.find((item: any) => item.id === imported.selected[0]);
  expect(shape.type).toBe('cad-arc');
  expect(shape.props.radiusY / shape.props.radius).toBeCloseTo(0.4, 10);
  expect(shape.props.startAngle).toBeCloseTo(0.3 * 180 / Math.PI, 7);
  expect(shape.props.endAngle).toBeCloseTo(1.8 * 180 / Math.PI, 7);

  const cad = page.getByTestId('drawing-cad-panel');
  await cad.getByRole('combobox', { name: 'Export scope', exact: true }).selectOption('selected');
  await cad.getByTestId('drawing-cad-review').click();
  const download = page.waitForEvent('download');
  await cad.getByTestId('drawing-cad-download').click();
  const drawing = readFileSync((await (await download).path())!, 'utf8');
  const entities = new DxfParser().parseSync(drawing)!.entities as IEllipseEntity[];
  expect(entities).toHaveLength(1);
  expect(entities[0]).toMatchObject({ type: 'ELLIPSE', layer: 'OMS_OPEN' });
  expect(entities[0].center.x).toBeCloseTo(20, 8);
  expect(entities[0].center.y).toBeCloseTo(40, 8);
  expect(entities[0].axisRatio).toBeCloseTo(0.4, 10);
  expect(entities[0].startAngle).toBeCloseTo(0.3, 10);
  expect(entities[0].endAngle).toBeCloseTo(1.8, 10);
 });
}

for (const mode of ['idea', 'order']) {
 test(`${mode} locates contact between imported contours and exports verified cut order`, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`/drawing-workspace.html?mode=${mode}`);
  await page.getByTestId('drawing-tool-select').waitFor();
  await page.getByTestId('drawing-cad-toggle').click();
  await page.getByTestId('drawing-cad-apply').click();
  const cad = page.getByTestId('drawing-cad-panel'), task = cad.getByTestId('drawing-cad-task');
  await task.selectOption('files');
  const intake = page.getByTestId('drawing-cad-import');
  await intake.locator('summary').click();
  const source = [
   0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES',
   0, 'LWPOLYLINE', 8, 'Concave panel', 90, 8, 70, 1,
   ...[[0,0],[100,0],[100,100],[70,100],[70,30],[30,30],[30,100],[0,100]].flatMap(([x,y]) => [10,x,20,y]),
   0, 'CIRCLE', 8, 'Hole', 10, 15, 20, 60, 40, 5,
   0, 'CIRCLE', 8, 'Loose part', 10, 50, 20, 70, 40, 5,
   0, 'CIRCLE', 8, 'Round reference', 10, 300, 20, 50, 40, 25,
   0, 'LINE', 8, 'Secant', 10, 250, 20, 50, 11, 350, 21, 50,
   0, 'LINE', 8, 'Tangent', 10, 250, 20, 75, 11, 350, 21, 75,
   0, 'ENDSEC', 0, 'EOF', '',
  ].join('\n');
  await intake.getByLabel('DXF file', { exact: true }).setInputFiles({
   name: 'cut-boundaries.dxf', mimeType: 'application/dxf', buffer: Buffer.from(source),
  });
  await intake.getByRole('button', { name: 'Prepare preview', exact: true }).click();
  await intake.getByTestId('drawing-cad-apply-plan').click();
  await task.selectOption('preflight');
  const check = page.getByTestId('drawing-preflight');
  await check.getByRole('checkbox', { name: 'Check between contours', exact: true }).check();
  await check.getByRole('button', { name: 'Check drawing', exact: true }).click();
  await check.getByRole('combobox', { name: 'Show', exact: true }).selectOption('contourContact');
  const findings = check.getByRole('listitem');
  await expect(findings).toHaveCount(1);
  await expect(findings.first()).toContainText('Round reference');
  await expect(findings.first()).toContainText('Tangent');
  const scene = () => page.evaluate(() => (window as any).__drawingFixture.inspect());
  const before = (await scene()).shapes;
  await findings.first().getByRole('button', { name: 'Locate', exact: true }).click();
  await expect(page.getByTestId('drawing-preflight-highlight').locator('path')).toBeAttached();
  const located = await scene();
  expect(located.selected).toHaveLength(2);
  expect(located.shapes).toEqual(before);

  await check.getByTestId('drawing-preflight-open-dxf').click();
  await expect(cad.getByRole('combobox', { name: 'Export scope', exact: true })).toHaveValue('preflight');
  await cad.getByTestId('drawing-cad-cut-order').check();
  await cad.getByTestId('drawing-cad-review').click();
  await expect(cad.getByTestId('drawing-cad-rapid')).toBeVisible();
  await cad.locator('summary').getByText('Production check', { exact: true }).click();
  await expect(cad.locator('dt', { hasText: 'Crossings between contours' }).locator('+ dd')).toHaveText('2');
  await expect(cad.locator('dt', { hasText: 'Contacts between contours' }).locator('+ dd')).toHaveText('1');
  const ready = page.waitForEvent('download');
  await cad.getByTestId('drawing-cad-download').click();
  const entities = new DxfParser().parseSync(readFileSync((await (await ready).path())!, 'utf8'))!.entities;
  expect(entities).toHaveLength(6);
  expect(entities.slice(0, 3).map(entity => entity.type)).toEqual(['CIRCLE', 'LWPOLYLINE', 'CIRCLE']);
  expect(entities[0]).toMatchObject({ center: { x: 15, y: 60 } });
  expect(entities[2]).toMatchObject({ center: { x: 50, y: 70 } });
 });
}

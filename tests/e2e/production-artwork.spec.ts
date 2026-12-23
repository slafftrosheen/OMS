import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { buildNativeCdr } from '../../src/lib/components/canvas/cad-native-cdr';
import { nodeAt } from '../../src/lib/components/canvas/cad-curves';
import { convertVectorFile } from '../../src/lib/server/cad/convert-vector';

const cdr = Buffer.from(buildNativeCdr({widthMm:160, heightMm:90, paths:[{
  contours:[{closed:true,nodes:[[10,10],[150,10],[80,80]].map(([x,y])=>nodeAt({x,y}))}],
  fill:'#d42a55',stroke:'none',strokeWidthMm:0
}]}));
const eps = readFileSync('tests/fixtures/cad-external/artwork.eps');
const dxf = readFileSync('tests/fixtures/cad/production-reference.dxf');
const files = [
  {name:'Cutting plate.CDR',mimeType:'application/x-cdr',buffer:cdr},
  {name:'Artwork.eps',mimeType:'text/plain',buffer:eps},
  {name:'Frame.dfx',mimeType:'text/plain',buffer:dxf}
];

async function routing(page: Page) {
  const calls: string[] = [];
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if(path === '/api/canvas/convert-vector') {
      calls.push(path);
      const data = route.request().postDataBuffer()!;
      expect(data.equals(eps)).toBe(true);
      return route.fulfill({ contentType:'application/pdf', body:await convertVectorFile(data,1) });
    }
    const card = /^\/api\/files\/card-(\d)\/download$/.exec(path);
    if(card) return route.fulfill({body:files[Number(card[1])].buffer});
    return route.fulfill({json:[],headers:{'X-Total-Count':'0'}});
  });
  return calls;
}
for (const width of [1440,390]) test('production artwork on the order form at '+width, async ({page},info) => {
  await page.setViewportSize({width,height:900});
  const calls = await routing(page);
  await page.goto('/production-intake.html?new');
  await page.locator('#file-upload').setInputFiles(files);
  const proof=page.locator('.preview-section');
  await expect(proof.locator('[data-vector-preview=cdr] img')).toBeVisible();
  await expect(proof.getByText('Vector preview')).toBeVisible();
  await proof.screenshot({path:info.outputPath('cdr-'+width+'.png')});
  await proof.getByRole('button',{name:'Next attachment'}).click();
  await expect(proof.locator('canvas.viewer')).toBeVisible();
  await expect.poll(()=>proof.locator('canvas.viewer').evaluate((c:any)=>c.width>1&&c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((x:number,i:number)=>i%4===0&&x>10&&x<240))).toBe(true);
  await proof.screenshot({path:info.outputPath('eps-'+width+'.png')});
  await proof.getByRole('button',{name:'Next attachment'}).click();
  await expect(proof.getByTestId('dxf-preview-svg').locator('path')).toHaveCount(4);
  await proof.screenshot({path:info.outputPath('dxf-'+width+'.png')});
  expect(calls).toHaveLength(1);
  await expect(page.locator('.file-list-name')).toHaveCount(3);
  expect(await proof.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(3);
  // New uploads, including a revised file with the same name, own the preview.
  await page.locator('#file-upload').setInputFiles(files[0]);
  await expect(proof.locator('[data-vector-preview=cdr] img')).toBeVisible();
  await expect(proof.locator('.navigation')).toContainText('4 / 4');
});
test('production artwork on saved sketch cards', async ({page},info) => {
  const calls=await routing(page);
  await page.goto('/order-canvas-bridge.html');
  await expect(page.getByTestId('editor-mounts')).toHaveText('1',{timeout:60000});
  for(const [i,entry] of files.entries()){
    await page.evaluate(([id,name,mime])=>(window as any).__orderCanvasBridge.focusFileCard(id,name,mime),
      ['card-'+i,entry.name,entry.mimeType]);
    const card=page.locator('[id="shape:card-'+i+'"]');
    if(i===0) await expect(card.locator('[data-vector-card=cdr] img')).toBeVisible();
    if(i===1){
      await card.getByRole('button',{name:'Render page'}).click();
      await expect.poll(()=>card.locator('canvas').evaluateAll(nodes=>nodes.some((el:any)=>el.width>=900))).toBe(true);
    }
    if(i===2) await expect(card.getByTestId('dxf-preview-svg')).toBeVisible();
    await page.waitForTimeout(450);
    await card.screenshot({path:info.outputPath('card-'+i+'.png')});
  }
  expect(calls).toHaveLength(1);
});

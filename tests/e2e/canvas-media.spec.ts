import { openCanvasAssistant, closeCanvasAssistant } from './canvas-assistant';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { CANVAS_VIDEO_BYTES } from '../ui/canvas-video-fixture';
import { readFileSync } from 'node:fs';
import { archive } from '../fixtures/preview-archive';

const boardId = '152f8b54-b90a-438a-8427-71a96299b7b3';
const assetId = 'a9796329-77f6-435b-8b89-3e4dabd137c7';

async function mountCanvas(page: Page) {
  // Bundled Chromium on ARM lacks H.264. Exercise playback with VP8 there,
  // while retaining the MP4 path in browsers with an H.264 decoder.
  const supportsMp4 = await page.evaluate(() => !!document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'));
  const clip = supportsMp4
    ? { name: 'clip.mp4', mimeType: 'video/mp4', buffer: CANVAS_VIDEO_BYTES }
    : { name: 'clip.webm', mimeType: 'video/webm', buffer: readFileSync(new URL('../fixtures/canvas-video.webm', import.meta.url)) };
  const saved: any[] = [];
  const board: any = { id:boardId,title:'Media study',revision:0,created_at:'2026-10-22T12:00:00Z',updated_at:'2026-10-22T12:00:00Z',payload:{version:1,snapshot:null} };
  let uploaded: any = null;
  await page.route('**/api/**', async route => {
    const request = route.request(); const url = new URL(request.url());
    const path = url.pathname; const method = request.method();
    const reply = (value: unknown, status = 200) => route.fulfill({status,contentType:'application/json',body:JSON.stringify(value)});
    if (path === '/api/toolkit/models') return reply({models:[{id:'openrouter/free',label:'Free router',isDefault:true}],web:{searxng:true},media:{}});
    if (path === '/api/ai/canvas') return reply({items:[board]});
    if (path === `/api/ai/canvas/${boardId}`) {
      if (method === 'PATCH') { const body = request.postDataJSON(); board.payload = body.payload; board.revision++; saved.push(body); }
      return reply({canvas:board});
    }
    if (path === `/api/toolkit/conversations/${boardId}`) return reply({messages:[],proposals:[],legacyThreads:{}});
    if (path === `/api/toolkit/assets/${boardId}/library`) return reply({files:uploaded ? [uploaded] : []});
    if (path === `/api/toolkit/assets/${boardId}`) {
      if (method === 'POST') {
        uploaded = {id:assetId,fileName:clip.name,mime:clip.mimeType,bytes:clip.buffer.length,url:`/api/toolkit/assets/${boardId}/${assetId}`};
        return reply(uploaded,201);
      }
      return reply({ready:true});
    }
    if (path === `/api/toolkit/assets/${boardId}/${assetId}`) return route.fulfill({status:200,contentType:clip.mimeType,body:clip.buffer});
    if (path === '/api/toolkit/link-preview') {
      const body = request.postDataJSON();
      return reply({url:body.url,title:body.url.includes('youtu') ? 'Workshop film' : 'Reference article',description:'Useful production reference',siteName:body.url.includes('youtu') ? 'YouTube' : 'Example',previewAvailable:true});
    }
    return reply({error:`Unmocked request ${path}`},404);
  });
  await page.goto('/canvas-media.html');
  await expect(page.getByTestId('canvas-content-bar')).toBeVisible({timeout:45_000});
  await expect(page.getByTestId('drawing-tool-select')).toBeEnabled({timeout:45_000});
  return {saved,board,clip};
}

async function insertLink(page: Page, url: string) {
  await page.getByRole('button',{name:'Insert',exact:true}).click();
  await page.getByLabel('Website or media link').fill(url);
  await page.getByRole('button',{name:'Add link',exact:true}).click();
}

async function waitForCanvasPaint(page: Page, content: Locator) {
  await expect(content).toBeInViewport();
  // tldraw positions its HTML shapes on animation frames. Capture after a
  // completed paint, rather than treating a visible DOM box as painted pixels.
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect.poll(() => content.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    const hit = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    return !!hit && !!element.closest('.tl-shape')?.contains(hit);
  })).toBe(true);
}

test('order form updates reuse the editor, preserve saved shapes and refresh callback bindings', async ({page}) => {
  await page.goto('/order-canvas-bridge.html');
  await expect(page.getByTestId('editor-mounts')).toHaveText('1', {timeout:45_000});
  const inspect = () => page.evaluate(() => (window as any).__orderCanvasBridge.inspect());
  await expect.poll(async () => (await inspect()).shapes.filter((shape: any) => shape.type === 'order-details').length).toBe(1);
  await page.evaluate(() => (window as any).__orderCanvasBridge.annotate());
  const previousSaves = Number(await page.getByTestId('snapshot-saves').textContent());
  await page.getByRole('button', {name:'Update seed',exact:true}).click();
  await expect.poll(async () => (await inspect()).shapes.find((shape: any) => shape.type === 'order-details').props.title).toBe('Updated live order');
  await expect.poll(async () => Number(await page.getByTestId('snapshot-saves').textContent())).toBeGreaterThan(previousSaves);
  const current = await inspect();
  expect(current.sameEditor).toBe(true);
  expect(current.selected).toEqual(['shape:fixture-note']);
  expect(current.shapes.map((shape: any) => shape.id).sort()).toEqual([...current.initialIds, 'shape:fixture-note'].sort());
  expect(current.shapes.find((shape: any) => shape.type === 'order-details').props).toMatchObject({
    title:'Updated live order',clientName:'Updated client',poNumber:'PO-200',notes:'Keep these notes'
  });
  expect(current.shapes.find((shape: any) => shape.type === 'order-address').props.deliveryEmail).toBe('updated@example.com');
  await expect(page.getByTestId('editor-mounts')).toHaveText('1');

  await page.getByRole('button',{name:'Replace callbacks',exact:true}).click();
  await expect(page.getByTestId('callback-version')).toHaveText('current');
  await page.getByRole('button',{name:'Use callbacks',exact:true}).click();
  await expect(page.getByTestId('callback-events')).toHaveText('current:order:fixture-order|current:profile:fixture-order|current:asset:fixture-order');

  await page.getByRole('button',{name:'Restore saved canvas',exact:true}).click();
  await expect(page.getByTestId('editor-mounts')).toHaveText('2', {timeout:45_000});
  await page.getByRole('button',{name:'Update seed',exact:true}).click();
  await expect.poll(async () => (await inspect()).shapes.find((shape: any) => shape.type === 'order-details').props.title).toBe('Updated restored order');
  const restored = await inspect();
  expect(restored.shapes.map((shape: any) => shape.id).sort()).toEqual(current.shapes.map((shape: any) => shape.id).sort());
  expect(restored.shapes.find((shape: any) => shape.type === 'profile-7st').props.quantity).toBe(2);
  expect(restored.firstBridgePresent).toBe(false);
  expect(restored.bridgePresent).toBe(true);
});

test('technical node buttons and the toolbar share one request without erasing pending edits', async ({page}) => {
  const {saved} = await mountCanvas(page);
  await closeCanvasAssistant(page);
  await page.getByRole('button',{name:'Projects',exact:true}).click();
  let release!: () => void;
  const provider = new Promise<void>(resolve => { release = resolve; });
  const requests: any[] = [];
  await page.route('**/api/ai/web-search', async route => {
    requests.push(route.request().postDataJSON());
    await provider;
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
      backend:'fixture',query:'Initial query',hits:[{title:'Search result',url:'https://example.com/result',snippet:'Useful reference',engine:null}]
    })});
  });
  await page.getByRole('button',{name:'Insert',exact:true}).click();
  await page.getByText('Technical tools',{exact:true}).click();
  await page.getByRole('button',{name:'Web search',exact:true}).click();
  await page.getByText('🔎 Web search',{exact:true}).click();
  const query = page.getByPlaceholder('What do you want to know?');
  await query.fill('Initial query');
  await page.getByRole('button',{name:'Run',exact:true}).click();
  await expect.poll(() => requests.length).toBe(1);
  await query.fill('Edited while waiting');
  await page.getByRole('button',{name:'Run selected tool',exact:true}).click();
  expect(requests).toHaveLength(1);
  release();
  await expect(page.getByRole('link',{name:'Search result',exact:true})).toBeVisible();
  await expect(query).toHaveValue('Edited while waiting');
  await expect.poll(() => saved.at(-1)?.payload?.snapshot?.document?.store &&
    Object.values(saved.at(-1).payload.snapshot.document.store).find((shape: any) => shape.type === 'web-search')).toMatchObject({
      props:{query:'Edited while waiting',status:'done'}
    });
  expect(requests[0].query).toBe('Initial query');
  expect(requests).toHaveLength(1);
});

test('Toolkit conversation switches keep drafts and late reads or replies in the correct session', async ({page}) => {
  const sessions = ['a','b'].map(id => ({id,title:`Conversation ${id.toUpperCase()}`,persona:null,model:null,
    pinned:false,archived:false,last_message_at:null,created_at:'2026-10-22T12:00:00Z'}));
  const history: Record<string, any[]> = Object.fromEntries(['a','b'].map(id => [id,[{
    id:`${id}-initial`,role:'assistant',content:`History ${id.toUpperCase()}`,created_at:'2026-10-22T12:00:00Z'
  }]]));
  let delayB = true;
  let releaseRead!: () => void;
  const pendingRead = new Promise<void>(resolve => { releaseRead = resolve; });
  let releaseReply!: () => void;
  const pendingReply = new Promise<void>(resolve => { releaseReply = resolve; });
  let sent = 0;
  await page.route('**/api/ai/sessions**', async route => {
    const path = new URL(route.request().url()).pathname;
    const reply = (data: unknown) => route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
    if (path === '/api/ai/sessions') return reply({items:sessions});
    const id = path.split('/')[4];
    if (path.endsWith('/messages')) {
      sent++;
      const content = route.request().postDataJSON().content;
      history[id].push({id:`${id}-question`,role:'user',content,created_at:'2026-10-22T12:01:00Z'});
      await pendingReply;
      history[id].push({id:`${id}-reply`,role:'assistant',content:'Reply only for A',created_at:'2026-10-22T12:02:00Z'});
      return reply({content:'Reply only for A',model:'fixture'});
    }
    if (id === 'b' && delayB) {
      delayB = false;
      await pendingRead;
      // Switching views cancels this request; fulfillment may race cancellation.
      try { await reply({messages:history.b}); } catch { /* Request was cancelled by the view. */ }
      return;
    }
    return reply({messages:history[id]});
  });
  await page.goto('/toolkit-chat.html');
  await expect(page.getByText('History A',{exact:true})).toBeVisible();
  const input = page.locator('textarea');
  await input.fill('Draft for A');
  await page.getByRole('button',{name:/^Conversation B\b/}).click();
  await expect(input).toBeDisabled();
  await page.getByRole('button',{name:/^Conversation A\b/}).click();
  await expect(input).toHaveValue('Draft for A');
  releaseRead();
  await expect(page.getByText('History A',{exact:true})).toBeVisible();
  await expect(page.getByText('History B',{exact:true})).toHaveCount(0);
  await input.press('Enter');
  await expect.poll(() => sent).toBe(1);
  await page.getByRole('button',{name:/^Conversation B\b/}).click();
  await expect(page.getByText('History B',{exact:true})).toBeVisible();
  await expect(input).toBeEnabled();
  await input.fill('Draft for B');
  releaseReply();
  await expect.poll(() => history.a.length).toBe(3);
  await expect(page.getByText('Reply only for A',{exact:true})).toHaveCount(0);
  await expect(page.getByText('History B',{exact:true})).toBeVisible();
  await expect(input).toHaveValue('Draft for B');
  await page.getByRole('button',{name:/^Conversation A\b/}).click();
  await expect(page.getByText('Reply only for A',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:/^Conversation B\b/}).click();
  await expect(input).toHaveValue('Draft for B');
});

test('canvas has one compact tool selector and native drawing remains operational', async ({page}) => {
  const {saved} = await mountCanvas(page);
  await expect(page.getByRole('toolbar',{name:'Drawing tools'})).toHaveCount(1);
  await expect(page.locator('.node-toolbar')).toHaveCount(0);
  await expect(page.locator('.tlui-toolbar')).toHaveCount(0);
  await expect(page.getByTestId('drawing-tool-cad-freehand')).toHaveCount(1);
  await closeCanvasAssistant(page);
  await page.getByRole('button',{name:'Projects',exact:true}).click();
  await page.getByTestId('drawing-tools-curves').click();
  await page.getByTestId('drawing-flyout-draw').click();
  await expect(page.getByTestId('drawing-tool-draw')).toHaveAttribute('aria-pressed','true');
  const canvas = await page.getByTestId('canvas').boundingBox();
  if (!canvas) throw new Error('Canvas not rendered');
  await page.mouse.move(canvas.x + 100, canvas.y + 140); await page.mouse.down();
  await page.mouse.move(canvas.x + 230, canvas.y + 210,{steps:8}); await page.mouse.up();
  await expect.poll(() => JSON.stringify(saved)).toContain('"type":"draw"');
  await page.getByTestId('drawing-tool-rectangle').click();
  await page.mouse.move(canvas.x + 300, canvas.y + 120); await page.mouse.down();
  await page.mouse.move(canvas.x + 420, canvas.y + 210,{steps:5}); await page.mouse.up();
  await expect.poll(() => JSON.stringify(saved)).toContain('"type":"geo"');
});

test('canvas links, embedded video and uploaded clips persist then native text remains usable', async ({page}) => {
  await page.setViewportSize({width:1440,height:1000});
  const {saved,clip} = await mountCanvas(page);
  await closeCanvasAssistant(page);
  await page.getByRole('button',{name:'Projects',exact:true}).click();
  await insertLink(page,'https://example.com/article');
  await expect(page.getByText('Reference article',{exact:true}).last()).toBeVisible();
  await expect(page.getByRole('link',{name:/Open original.*example\.com/})).toHaveAttribute('href','https://example.com/article');
  await insertLink(page,'https://youtu.be/dQw4w9WgXcQ');
  await expect(page.getByRole('button',{name:'Play video',exact:true})).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
  await page.route('https://www.youtube-nocookie.com/**', route => route.fulfill({status:200,contentType:'text/html',body:'<p>Embedded player fixture</p>'}));
  await page.getByRole('button',{name:'Play video',exact:true}).click();
  await expect(page.locator('iframe')).toHaveAttribute('src','https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0');
  await page.getByLabel('Choose images, PDFs, video or audio').setInputFiles(clip);
  await expect(page.locator('video')).toHaveAttribute('src',`/api/toolkit/assets/${boardId}/${assetId}`);
  await expect.poll(() => page.locator('video').evaluate(video => (video as HTMLVideoElement).readyState), {timeout:15_000}).toBeGreaterThanOrEqual(1);
  const openClip = page.getByRole('button', {name: 'Open ' + clip.name, exact: true});
  await openClip.click();
  const clipDialog = page.getByRole('dialog', {name: clip.name});
  await expect(clipDialog.locator('video')).toHaveAttribute('src', `/api/toolkit/assets/${boardId}/${assetId}`);
  await expect(clipDialog.getByRole('link', {name: 'Download'})).toHaveAttribute('href', `/api/toolkit/assets/${boardId}/${assetId}?download=1`);
  await page.keyboard.press('Escape');
  await expect(clipDialog).toHaveCount(0);
  await expect(openClip).toBeFocused();
  await page.locator('video').evaluate(async element => { const video = element as HTMLVideoElement; video.muted = true; await video.play(); });
  await expect.poll(() => page.locator('video').evaluate(video => (video as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
  await page.locator('video').evaluate(video => (video as HTMLVideoElement).pause());
  await waitForCanvasPaint(page,page.locator('video'));
  await page.screenshot({path:'/tmp/oms-canvas-media-playing.png'});
  await expect.poll(() => JSON.stringify(saved)).toContain('"kind":"video"');
  await page.getByTestId('drawing-tool-text').click();
  const canvas = await page.getByTestId('canvas').boundingBox();
  if (!canvas) throw new Error('Canvas not rendered');
  await page.mouse.click(canvas.x + 80,canvas.y + 120);
  await page.keyboard.type('After media'); await page.keyboard.press('Escape');
  await expect.poll(() => JSON.stringify(saved)).toContain('After media');
  await page.reload();
  await expect(page.locator('video')).toHaveAttribute('src',`/api/toolkit/assets/${boardId}/${assetId}`,{timeout:45_000});
});

test('canvas pasted URLs use the same preview flow and never create duplicate native bookmarks', async ({page}) => {
  const {saved} = await mountCanvas(page);
  await page.getByTestId('canvas').click({position:{x:100,y:150}});
  await page.getByTestId('canvas').evaluate(element => {
    const clipboard = new DataTransfer(); clipboard.setData('text/plain','https://example.com/pasted');
    element.dispatchEvent(new ClipboardEvent('paste',{clipboardData:clipboard,bubbles:true,cancelable:true}));
  });
  await expect.poll(() => JSON.stringify(saved)).toContain('https://example.com/pasted');
  expect(JSON.stringify(saved)).not.toContain('"type":"bookmark"');
});

for (const width of [320,1440]) {
  test(`canvas toolbar fits ${width}px and remains readable in three themes`, async ({page}) => {
    test.setTimeout(120_000);
    await page.setViewportSize({width,height:1000});
    await mountCanvas(page);
    await insertLink(page,'https://example.com/reference');
    await expect(page.getByRole('link',{name:/Open original.*example\.com/})).toBeVisible();
    await page.locator('.drawing-menu > summary').filter({hasText:/^View$/}).click();
    await page.getByRole('button',{name:'Fit',exact:true}).click();
    for (const theme of ['LightVim','DarkVim','HighContrastVim']) {
      await page.getByLabel('Theme',{exact:true}).selectOption(theme);
      await expect(page.locator('.tl-container')).toHaveClass(theme === 'LightVim' ? /tl-theme__light/ : /tl-theme__dark/);
      const dock = page.getByTestId('canvas-content-bar');
      await dock.scrollIntoViewIfNeeded();
      const bounds = await dock.boundingBox();
      expect(bounds?.x).toBeGreaterThanOrEqual(0);
      expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(width);
      await waitForCanvasPaint(page,page.getByRole('link',{name:/Open original.*example\.com/}));
      // Capture the actual viewport: Chromium full-page capture can omit
      // composited tldraw layers even while hit-testing remains correct.
      await page.screenshot({path:`/tmp/oms-canvas-preview-${width}-${theme}.png`});
      await page.getByRole('button',{name:'Insert',exact:true}).click();
      const panel = page.getByRole('dialog',{name:'Insert',exact:true});
      await expect(panel).toBeVisible();
      const panelBounds = await panel.boundingBox();
      expect(panelBounds?.x).toBeGreaterThanOrEqual(0);
      expect((panelBounds?.x ?? 0) + (panelBounds?.width ?? 0)).toBeLessThanOrEqual(width);
      await page.screenshot({path:`/tmp/oms-canvas-${width}-${theme}.png`});
      await page.getByRole('button',{name:'Close tools',exact:true}).click();
    }
    await page.getByLabel('Language',{exact:true}).selectOption('ru');
    await expect(page.getByRole('toolbar',{name:'Содержимое и автоматизация холста'})).toBeVisible();
    await page.getByLabel('Language',{exact:true}).selectOption('lv');
    await expect(page.getByRole('toolbar',{name:'Audekla saturs un automatizācija'})).toBeVisible();
  });
}

test('canvas OpenRouter edits native shapes atomically, reads real drawing pixels, and undoes the complete set', async ({page}) => {
  test.setTimeout(150_000);
  const {saved} = await mountCanvas(page);
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  let requestCount=0; let visualRequest:any=null;
  await page.route('**/api/toolkit/brainstorm',async route=>{
    const body=route.request().postDataJSON(); requestCount++;
    const rectangles=body.scene.shapes.filter((shape:any)=>shape.type==='geo');
    const actions=requestCount===1 ? [
      {kind:'create',shape:{type:'geo',x:100,y:100,props:{geo:'rectangle',w:200,h:120,text:'Start',color:'black',fill:'solid'}},reason:'First step'},
      {kind:'create',shape:{type:'geo',x:440,y:100,props:{geo:'rectangle',w:200,h:120,text:'Finish',color:'black'}},reason:'Second step'},
      {kind:'create',shape:{type:'text',x:100,y:30,props:{text:'Workshop flow',font:'sans',size:'l'}},reason:'Heading'}
    ] : [
      {kind:'update',target:rectangles[0].id,patch:{props:{text:'Ready',color:'violet'}},reason:'Clarify start'},
      {kind:'move',targets:[rectangles[1].id],dx:100,dy:40,reason:'Make room'},
      {kind:'resize',target:rectangles[1].id,width:300,height:160,reason:'Improve layout'},
      {kind:'connect',from:rectangles[0].id,to:rectangles[1].id,label:'Next',reason:'Show flow'},
      {kind:'group',targets:rectangles.map((shape:any)=>shape.id),reason:'Keep the steps together'}
    ];
    if(requestCount===2) visualRequest=body;
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({reply:'Review the proposed drawing changes.',cards:[],actions,
      model:'fixture/vision',scene:{visibleShapes:body.scene.shapes.length,totalShapes:body.scene.totalShapes,truncated:false},
      vision:{requested:body.includeImages,included:0,skipped:0,drawing:!!body.drawing,drawingShapes:body.drawing?.shapeIds.length??0,drawingOmitted:0}})});
  });
  const records=()=>Object.values(saved.at(-1)?.payload?.snapshot?.document?.store??{}).filter((record:any)=>record.typeName==='shape') as any[];
  await openCanvasAssistant(page);
  await page.locator('#toolkit-prompt').fill('Create a two-step workshop diagram and a heading');
  await page.locator('#toolkit-prompt').press('Enter');
  await page.getByRole('button',{name:'Apply all edits',exact:true}).click();
  await expect.poll(()=>records().length).toBe(3);
  await expect(page.getByText('Canvas changes applied. Undo is available.',{exact:true})).toBeVisible();
  const originals=records().map(shape=>({id:shape.id,type:shape.type,x:shape.x,y:shape.y,props:shape.props}));
  await page.locator('.assistant-options > summary').click();
  await page.locator('.canvas-image-option input').check();
  await openCanvasAssistant(page);
  await page.locator('#toolkit-prompt').fill('Inspect the drawing, clarify the labels, connect the steps and group them');
  await page.locator('#toolkit-prompt').press('Enter');
  await expect(page.getByRole('button',{name:'Apply all edits',exact:true})).toBeVisible({timeout:30_000});
  expect(visualRequest?.scene.shapes).toHaveLength(3);
  expect(visualRequest?.drawing?.dataUrl).toMatch(/^data:image\/png;base64,/);
  expect(visualRequest.drawing.shapeIds).toHaveLength(3);
  expect(visualRequest.drawing.width).toBeLessThanOrEqual(1600);
  expect(visualRequest.drawing.height).toBeLessThanOrEqual(1600);
  await page.getByRole('button',{name:'Apply all edits',exact:true}).click();
  await expect.poll(()=>records().some(shape=>shape.type==='group')).toBe(true);
  expect(records().find(shape=>shape.type==='arrow')?.props.text).toBe('Next');
  expect(records().find(shape=>shape.type==='geo'&&shape.props.text==='Ready')?.props.color).toBe('violet');
  expect(records().find(shape=>shape.type==='geo'&&shape.props.text==='Finish')?.props.w).toBe(300);
  await page.getByTestId('drawing-undo').click();
  await expect.poll(()=>records().filter(shape=>shape.type==='group'||shape.type==='arrow').length).toBe(0);
  expect(records().map(shape=>({id:shape.id,type:shape.type,x:shape.x,y:shape.y,props:shape.props}))).toEqual(originals);
  expect(errors).toEqual([]);
});

test('native order canvas edits real production configuration and preserves custom warning badges on restore',async({page})=>{
 await page.route('**/api/materials?**',route=>route.fulfill({json:[]}));
 await page.goto('/order-canvas-bridge.html');
 await expect(page.getByTestId('editor-mounts')).toHaveText('1',{timeout:45000});
 await expect.poll(()=>page.evaluate(()=>(window as any).__orderCanvasBridge.inspect().shapes.filter((s:any)=>s.type==='profile-7st').length)).toBe(1);
 await page.evaluate(()=>(window as any).__orderCanvasBridge.focusProfile());
 const depth=page.getByLabel('DEPTH',{exact:true});
 await expect(depth).toHaveValue('120');await depth.fill('85');await depth.press('Tab');
 await expect.poll(()=>page.evaluate(()=>(window as any).__orderCanvasBridge.inspect().shapes.find((s:any)=>s.type==='profile-7st').props.data.BENDER.depth)).toBe(85);
 await expect(page.getByTestId('callback-events')).toContainText('original:profile:fixture-order');
 await page.evaluate(()=>(window as any).__orderCanvasBridge.focusDetails());
 const client=page.getByLabel('Client',{exact:true});
 await client.fill('Canvas client');
 await expect.poll(()=>page.evaluate(()=>(window as any).__orderCanvasBridge.inspect().shapes.find((s:any)=>s.type==='order-details').props.clientName)).toBe('Canvas client');
 await expect(page.getByTestId('callback-events')).toContainText('original:order:fixture-order');
 await page.route('**/api/files/upload',r=>r.fulfill({json:{file:{id:'saved-image',mimeType:'image/png'}}}));
 const fileChooser = page.waitForEvent('filechooser');
 await page.getByTestId('drawing-import').click();
 await (await fileChooser).setFiles({name:'Reference.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=','base64')});
 await expect.poll(()=>page.evaluate(()=>(window as any).__orderCanvasBridge.inspect().shapes.find((s:any)=>s.type==='document')?.props.url)).toBe('/api/files/saved-image/download');
 await page.getByRole('button',{name:'Warning',exact:true}).click();
 await page.getByRole('textbox',{name:'Badge icon'}).fill('★');
 await page.getByRole('textbox',{name:'Annotation',exact:true}).fill('Confirm mounting location');
 await page.getByRole('button',{name:'Restore saved canvas'}).click();
 await expect(page.getByTestId('editor-mounts')).toHaveText('2');
 await expect.poll(()=>page.evaluate(()=>(window as any).__orderCanvasBridge.inspect().shapes.find((s:any)=>s.type==='order-annotation').props)).toMatchObject({icon:'★',kind:'warning',text:'Confirm mounting location'});
 await expect.poll(()=>page.evaluate(()=>(window as any).__orderCanvasBridge.inspect().shapes.find((s:any)=>s.type==='document').props.fileId)).toBe('saved-image');
 await page.getByRole('button',{name:'Toggle read only canvas'}).click();
 await expect(page.getByTestId('drawing-import')).toBeDisabled();
 await page.evaluate(()=>(window as any).__orderCanvasBridge.focusDetails());
 await expect(page.getByLabel('Client',{exact:true})).toBeDisabled();

});

test('native order canvas opens production pocket previews on demand for readers', async ({page}) => {
  const name='Rīga proof.svg', id='proof-image';
  let reads=0;
  await page.route('**/api/files?**',route=>route.fulfill({
    json:[{id, originalName:name, mimeType:'image/svg+xml', file_type:'cnc'}], headers:{'X-Total-Count':'1'}
  }));
  await page.route('**/api/files/proof-image/download**',route=>{
    reads++;
    return route.fulfill({contentType:'image/svg+xml', body:'<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1600"><path d="M0 0L2400 1600" stroke="black"/></svg>'});
  });
  await page.goto('/order-canvas-bridge.html');
  await expect(page.getByTestId('editor-mounts')).toHaveText('1',{timeout:45000});
  await expect.poll(()=>page.evaluate(()=>(window as any).__orderCanvasBridge.inspect().shapes.some((s:any)=>s.meta?.omsFilePocket==='cnc'))).toBe(true);
  await page.evaluate(()=>(window as any).__orderCanvasBridge.focusPocket('cnc'));
  await page.getByRole('button',{name:'Toggle read only canvas'}).click();
  const pocket=page.getByTestId('production-pocket-cnc'), open=pocket.getByRole('button',{name, exact:true});
  await expect(pocket.getByRole('button',{name:'Add files'})).toBeDisabled();
  await expect(open).toBeVisible();
  expect(reads).toBe(0);
  await open.click();
  const dialog=page.getByRole('dialog',{name});
  await expect(dialog.getByRole('img',{name})).toBeVisible();
  const region = dialog.getByRole('region', { name: /Artwork preview/ });
  const image = dialog.getByRole('img', { name });
  const fit = dialog.getByRole('button', { name: 'Fit', exact: true });
  await expect(fit).toBeEnabled();
  await expect.poll(() => image.evaluate(el => el.getBoundingClientRect().width)).toBeLessThan(2400);
  await dialog.getByRole('button', { name: 'Actual pixels' }).click();
  await expect.poll(() => image.evaluate(el => el.getBoundingClientRect().width)).toBe(2400);
  await region.evaluate(el => { el.scrollLeft = 0; el.scrollTop = 0; });
  await region.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => region.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  await fit.click();
  await expect.poll(() => region.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect.poll(()=>reads).toBe(1);
  await expect(dialog.getByRole('link',{name:'Download'})).toHaveAttribute('href','/api/files/proof-image/download');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
});


test('a saved order document opens production instructions on demand in read-only mode', async ({page}) => {
  await page.route('**/api/files?**', route => route.fulfill({json: [], headers: {'X-Total-Count':'0'}}));
  let reads = 0;
  await page.route('**/api/files/shop-notes/download?inline=true', route => {
    reads++;
    return route.fulfill({contentType: 'text/plain', body: 'Mask the face before routing.'});
  });
  await page.goto('/order-canvas-bridge.html');
  await expect(page.getByTestId('editor-mounts')).toHaveText('1', {timeout:45000});
  await page.evaluate(() => (window as any).__orderCanvasBridge.focusFileCard());
  await page.getByRole('button', {name:'Toggle read only canvas'}).click();
  const open = page.getByRole('button', {name: 'Open Shop notes.txt', exact: true});
  await expect(open).toBeVisible();
  expect(reads).toBe(0);
  await open.click();
  const dialog = page.getByRole('dialog', {name: 'Shop notes.txt'});
  await expect(dialog.getByText('Mask the face before routing.')).toBeVisible();
  await expect(dialog.getByRole('link', {name: 'Download'})).toHaveAttribute('href', '/api/files/shop-notes/download');
  expect(reads).toBe(1);
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
});

test('the PDF card and its full viewer share one live source', async ({page}) => {
  const body = readFileSync(new URL('../fixtures/cad-external/advanced-effects.pdf', import.meta.url));
  let reads = 0;
  await page.route('**/api/files?**', route => route.fulfill({json: [], headers: {'X-Total-Count':'0'}}));
  await page.route('**/api/files/drawing-proof/download?inline=true', route => {
    reads++;
    return route.fulfill({contentType: 'application/pdf', body});
  });
  await page.goto('/order-canvas-bridge.html');
  await expect(page.getByTestId('editor-mounts')).toHaveText('1', {timeout:45000});
  await page.evaluate(() => (window as any).__orderCanvasBridge.focusFileCard('drawing-proof', 'Drawing proof.pdf', 'application/pdf'));
  const painted = (canvas: Locator) => canvas.evaluate((node: HTMLCanvasElement) =>
    node.width > 0 && node.height > 0 && node.getContext('2d')!.getImageData(0, 0, 1, 1).data[3] > 0);
  const card = page.locator('.tl-shape canvas[aria-label]');
  await expect.poll(() => painted(card)).toBe(true);
  expect(reads).toBe(1);
  const open = page.getByRole('button', {name:'Open Drawing proof.pdf', exact:true});
  for (let visit = 0; visit < 2; visit++) {
    await open.click();
    const dialog = page.getByRole('dialog', {name:'Drawing proof.pdf'});
    await expect.poll(() => painted(dialog.locator('canvas.viewer'))).toBe(true);
    expect(reads).toBe(1);
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
  }
});

test('a production CDR card renders current pages on open and labels saved images after access denial', async ({ page }) => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=', 'base64');
  const metadata = Buffer.from('<x xmlns="http://namespace.corel.com/cdr/metadata/1.0/fileinfo/"><NumPages>2</NumPages></x>');
  const source = Buffer.from(archive([
    ['content/root.dat', Buffer.alloc(32), 0], ['META-INF/metadata.xml', metadata, 8],
    ['previews/page1.png', png, 8], ['previews/page2.png', png, 8]
  ]));
  await page.route('**/api/files?**', route => route.fulfill({ json: [], headers: { 'X-Total-Count': '0' } }));
  await page.route('**/api/files/cdr-proof/download**', route => route.fulfill({ body: source }));
  const converted: string[] = [];
  await page.route('**/api/canvas/convert-vector?*', route => {
    converted.push(new URL(route.request().url()).searchParams.get('page')!);
    return route.fulfill({ status: 403 });
  });
  await page.goto('/order-canvas-bridge.html');
  await expect(page.getByTestId('editor-mounts')).toHaveText('1', { timeout: 45000 });
  await page.evaluate(() => (window as any).__orderCanvasBridge.focusFileCard('cdr-proof', 'Cut layout.cdr', 'application/vnd.corel-draw'));
  await expect(page.locator('[data-vector-card=cdr] img')).toBeVisible();
  expect(converted).toEqual([]);
  await page.getByRole('button', {name: 'Open Cut layout.cdr', exact: true}).click();
  const dialog = page.getByRole('dialog', {name: 'Cut layout.cdr'});
  await expect(dialog.getByText('Saved page preview · 1')).toBeVisible();
  await expect(dialog.getByText('Saved image may be outdated.')).toBeVisible();
  expect(converted).toEqual(['1']);
  await dialog.getByRole('button', {name: 'Next page', exact: true}).click();
  await expect(dialog.getByText('Saved page preview · 2')).toBeVisible();
  await expect(dialog.getByRole('button', {name: 'Next page', exact: true})).toBeDisabled();
  expect(converted).toEqual(['1','2']);
  await dialog.getByRole('button', {name: 'Try again'}).click();
  await expect.poll(() => converted.slice()).toEqual(['1', '2', '2']);
  await expect(dialog.getByRole('alert')).toContainText('Server rendering');
  await expect(dialog.getByRole('img', {name: 'Cut layout.cdr'})).toBeVisible();
});

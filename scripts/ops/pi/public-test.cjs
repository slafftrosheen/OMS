const {chromium}=require('@playwright/test');
const fs=require('node:fs');
(async()=>{
const browser=await chromium.launch({executablePath:process.env.OMS_QA_CHROMIUM_EXECUTABLE || undefined,args:['--disable-dev-shm-usage','--disable-gpu']});
try {
 const page=await browser.newPage({viewport:{width:1280,height:850}});
 page.on('pageerror',e=>console.log('Page error',e.message.slice(0,125)));
 page.on('response',r=>{if(r.status()>=400)console.log(r.status(),new URL(r.url()).pathname.slice(0,90))});
 page.on('requestfailed',r=>console.log('failed',new URL(r.url()).pathname.slice(0,90),r.failure()?.errorText));
 const origin=fs.readFileSync('/run/oms-preview/origin','utf8').trim();
 await page.goto(origin+'/',{timeout:90000,waitUntil:'domcontentloaded'});
 await page.locator('input[type=password]').first().waitFor({state:'visible',timeout:60000});
 await page.waitForTimeout(1400);
 console.log(await page.title(),(await page.locator('body').innerText()).slice(0,260));
 console.log('signup controls:',await page.locator('.toggle-section').count());
 if(await page.locator('.toggle-section').count() || !await page.locator('input[type=email]').count())throw Error('Incorrect login page');
 console.log('public browser test OK');
} finally { await browser.close() }
})().catch(e=>{console.error(e.message);process.exitCode=1});

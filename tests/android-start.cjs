// Run with the extracted APK's assets directory as the first argument.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const assets = process.argv[2];
const profile = {server:'demo',jellyfin:'https://library.test',local:'https://library.test',pairing:'https://login.test'};
(async()=>{
    const browser = await chromium.launch({channel:'chrome'});
    try {
        for (const kind of ['private','public','saved']) {
            const page = await browser.newPage();
            page.setDefaultTimeout(5000);
            let calls = 0;
            await page.addInitScript(({kind,profile})=>{
                window.FastTV = {version:()=> '1.3.0',discover:()=>{},
                    profile:()=>JSON.stringify(kind==='public'?null:profile)};
                if (kind==='saved') localStorage.setItem('connected_servers', JSON.stringify({
                    other:{id:'other',baseurl:'https://other.test',auto_connect:false,Name:'Other'}
                }));
            },{kind,profile});
            await page.route('**/*',route=>{
                const u = new URL(route.request().url());
                if (u.hostname==='appassets.androidplatform.net') {
                    const file = path.join(assets,u.pathname.slice('/assets/'.length));
                    return fs.existsSync(file)?route.fulfill({path:file}):route.abort();
                }
                calls++;
                assert.equal(u.href,profile.jellyfin+'/System/Info/Public');
                return route.fulfill({json:{Id:'demo',ServerName:'Demo'},headers:{'access-control-allow-origin':'*'}});
            });
            await page.goto('https://appassets.androidplatform.net/assets/index.html');
            if (kind==='private') {
                await page.getByText('Войти через Authentik',{exact:true}).waitFor();
                await page.getByText('Быстрое подключение',{exact:true}).waitFor();
                assert.equal(calls,1);
                assert(await page.locator('#auto_connect').isChecked());
            } else {
                assert.equal(await page.locator('#baseurl').inputValue(),kind==='saved'?'https://other.test':'');
                assert.equal(calls,0);
            }
            console.log('PASS',kind);
            await page.close();
        }
    } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});

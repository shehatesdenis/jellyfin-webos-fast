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
                window.FastTV = {version:()=> '1.4.2',discover:()=>{},
                    pair:(id,action)=>setTimeout(()=>androidReply(id,action==='new'?{ticket:'example'}:{pending:true}),0),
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
                await page.waitForFunction(()=>document.querySelector('.qrSlot img')?.naturalWidth>0);
                await page.getByText('Быстрое подключение',{exact:true}).waitFor();
                assert.equal(calls,1);
                assert(await page.locator('#auto_connect').isChecked());
                const events = await page.evaluate(async () => {
                    const log = [];
                    Object.assign(FastTV, {
                        play(id) { window.androidPlayback(id,'playing',1000,25000); },
                        caption() {}, pause() {}, stop() {},
                        skipLabel(label) { log.push(label); },
                        seek(id,ms) { log.push(ms); window.androidPlayback(id,'seeked',ms,25000); }
                    });
                    window.tv = {
                        credentials:()=>({id:'demo',AccessToken:'test'}),
                        url:p=>p,
                        api:async p=>p.startsWith('/MediaSegments/') ? {Items:[
                            {Type:'Intro',StartTicks:0,EndTicks:60000000},
                            {Type:'Outro',StartTicks:150000000,EndTicks:210000000}
                        ]} : {MediaSources:[{Id:'demo',SupportsDirectPlay:true}]}
                    };
                    player.play({Id:'episode',Name:'Episode'},0,undefined,-1,false,()=>{});
                    await Promise.resolve();
                    androidKey(38,false);
                    androidKey(39,false);
                    androidKey(38,false);
                    player.stop();
                    return log;
                });
                assert.deepEqual(events,['Пропустить интро ↑',6000,'',16000,'Пропустить титры ↑',21000,'']);
            } else {
                assert.equal(await page.locator('#baseurl').inputValue(),kind==='saved'?'https://other.test':'');
                if (kind==='saved') {
                    assert.equal(await page.locator('.server_card_url').textContent(),'https://other.test');
                    assert.equal(await page.locator('.server_card button').getAttribute('value'),'https://other.test');
                }
                assert.equal(calls,0);
            }
            console.log('PASS',kind);
            await page.close();
        }
    } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});

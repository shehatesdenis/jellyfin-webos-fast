const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
(async()=>{
    const browser = await chromium.launch({channel:'chrome'});
    const page = await browser.newPage({viewport:{width:1280,height:720}});
    const errors=[];
    page.on('pageerror', e=>errors.push(e.message));
    page.setDefaultTimeout(5000);
    try {
        await page.addInitScript(()=>{
            window.webOS={deviceInfo:cb=>cb({}),fetchAppInfo:cb=>cb({version:'1.6.0'}),
                service:{request:(_,o)=>{
                    const p=o.parameters?.custom;
                    if(o.method==='transport') o.onSuccess(p ? {configured:true,profile:p,
                        endpoints:{server:p.server,local:'https://relay.test',jellyfin:'https://'+p.jellyfinHost}} : {configured:false});
                    if(o.method==='checkProfile') {
                        const data=o.parameters.profile;
                        if(data.dnsMode!=='system') o.onSuccess({error:'dns'});
                        else o.onSuccess({server:'a'.repeat(32)});
                    }
                    if(o.method==='updates')o.onFailure();
                }}};
        });
        await page.route('**/*',route=>{
            const url=new URL(route.request().url());
            if(url.hostname==='relay.test' && url.pathname==='/System/Info/Public')
                return route.fulfill({json:{Id:'a'.repeat(32),ServerName:'Test'},headers:{'access-control-allow-origin':'*'}});
            return url.hostname==='client.test' && !url.pathname.includes('webOSTV') && fs.existsSync('frontend'+url.pathname)
                ? route.fulfill({path:'frontend'+url.pathname}) : route.abort();
        });
        await page.goto('https://client.test/index.html');
        const click = name=>page.getByRole('button',{name,exact:true}).click();
        await click('Настройки подключения');
        await page.getByLabel('Сервер Jellyfin').fill('https://media.test:8920/');
        await page.getByLabel('Адрес DNS · HTTPS или IPv4').fill('https://dns.test/');
        await page.locator('textarea').fill('-----BEGIN PRIVATE KEY-----');
        await click('Проверить');
        await page.getByText(/без приватного ключа/).waitFor();
        await click('Использовать системные сертификаты');
        await click('Системный DNS');
        await click('Проверить');
        await page.getByText(/Jellyfin отвечает через системный DNS/).waitFor();
        await click('DNS через HTTPS · резерв системный');
        await click('Сохранить и подключиться');
        await page.getByText(/Проверьте DNS/).waitFor();
        assert.equal(await page.evaluate(()=>storage.exists('fast:network:1')),false);
        const resolver = page.getByLabel('Адрес DNS · HTTPS или IPv4');
        await resolver.fill('https://192.0.2.1/dns-query');
        await click('Только DNS через HTTPS');
        assert.equal(await resolver.inputValue(),'192.0.2.1');
        await resolver.fill('999.0.2.1');
        await click('Проверить');
        await page.getByText(/только IPv4-адрес/).waitFor();
        await resolver.fill('192.0.2.1');
        await click('Обычный DNS · UDP 53 без шифрования');
        await click('Системный DNS');
        assert.equal(await resolver.inputValue(),'https://192.0.2.1/dns-query');
        await click('DNS через HTTPS · резерв системный');
        await click('Только DNS через HTTPS');
        await click('Обычный DNS · UDP 53 без шифрования');
        await click('Сохранить и подключиться');
        await page.getByText('Вход в Jellyfin',{exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>transport.defaultServer()),'https://media.test:8920');
        await page.locator('#screen').getByText('Настройки подключения').click();
        assert.equal(await page.getByLabel('Сервер Jellyfin').inputValue(),'media.test:8920');
        await click('Вернуть исходные настройки');
        await click('Сбросить подключение');
        await page.waitForFunction(()=>!document.querySelector('#screen') && document.querySelector('#connect')?.offsetWidth);
        assert.equal(await page.evaluate(()=>storage.exists('fast:network:1')),false);
        assert.deepEqual(errors,[]);
        console.log('PASS settings, invalid input, strict DNS failure, save, reconnect and reset');
    } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});

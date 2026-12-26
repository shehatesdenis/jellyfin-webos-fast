// Disposable loopback server only. Users Test (with photo) and Second share the test password.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = 'http://127.0.0.1:' + Number(process.env.JF_TEST_PORT || 18097);
const password = process.env.JF_TEST_PASSWORD;
assert(password);
(async()=>{
    const browser = await chromium.launch({channel:'chrome'});
    const page = await browser.newPage({viewport:{width:1280,height:720}});
    const errors=[];
    page.on('pageerror', e=>errors.push(e.message));
    page.setDefaultTimeout(6000);
    try {
        await page.route(base+'/client/**', route=>{
            const path = new URL(route.request().url()).pathname.slice(7);
            if (path.includes('webOSTV')) return route.fulfill({contentType:'text/javascript',
                body:'window.webOS={deviceInfo:cb=>cb({}),fetchAppInfo:cb=>cb({version:"1.6.0"}),service:{request:(_,o)=>o.onFailure&&o.onFailure()}}'});
            return fs.existsSync('frontend'+path) ? route.fulfill({path:'frontend'+path}) : route.abort();
        });
        const click = name=>page.getByRole('button',{name,exact:true}).click();
        const login = async name=>{
            await page.fill('#screen input[type=password]',password);
            await page.getByPlaceholder('Имя пользователя').fill(name);
            await click('Войти');
            await click('Профиль');
            await page.waitForFunction(n=>tv.credentials()?.name===n,name);
        };
        await page.goto(base+'/client/index.html');
        await page.fill('#baseurl',base);
        await page.check('#auto_connect');
        await page.click('#connect');
        await login('Test');
        await page.waitForFunction(()=>document.querySelector('.avatar img')?.naturalWidth>0);
        // Restore the pre-1.6 single-account record without signing the user out.
        await page.evaluate(()=>{
            const k = Object.keys(localStorage).find(key=>key.startsWith('fast:http:') && storage.get(key).viewers);
            const {AccessToken,id,name,deviceId} = tv.credentials();
            storage.set('_deviceId2',deviceId);
            storage.set(k,{AccessToken,id,name});
        });
        await page.reload();
        await click('Профиль');
        assert.equal(await page.evaluate(()=>tv.credentials().name),'Test');
        const first=await page.evaluate(()=>appInfo.deviceId);
        await click('Добавить аккаунт');
        await login('Second');
        assert.notEqual(await page.evaluate(()=>appInfo.deviceId),first);
        await page.reload();
        await page.getByText('Кто смотрит?',{exact:true}).waitFor();
        await page.locator('.viewer .avatar img').waitFor();
        assert.equal(await page.locator('.viewer').count(),2);
        await page.locator('.viewer').filter({hasText:'Test'}).click();
        await click('Профиль');
        assert.equal(await page.evaluate(()=>tv.credentials().name),'Test');
        assert.equal(await page.evaluate(()=>appInfo.deviceId),first);
        await click('Выйти из аккаунта');
        assert.equal(await page.locator('.viewer').count(),1);
        await page.locator('.viewer').click();
        await click('Профиль');
        assert.equal(await page.evaluate(()=>tv.credentials().name),'Second');
        assert.deepEqual(errors,[]);
        console.log('PASS migration, avatars, distinct devices, restart, viewer selection and isolated logout');
    } finally { await browser.close(); }
})().catch(err=>{console.error(err); process.exitCode=1;});

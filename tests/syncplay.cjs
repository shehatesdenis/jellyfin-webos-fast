// Run only against a disposable loopback Jellyfin instance with a 25-second test movie.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = 'http://127.0.0.1:' + Number(process.env.JF_TEST_PORT || 18097);
const password = process.env.JF_TEST_PASSWORD;
assert(password, 'Set JF_TEST_PASSWORD for the local Test account');
(async () => {
    const browser = await chromium.launch({channel:'chrome', args:['--autoplay-policy=no-user-gesture-required']});
    const pages = [];
    const errors = [];
    try {
        for (let i=0; i<2; i++) {
            const page = await browser.newPage();
            pages.push(page);
            await page.context().grantPermissions(['local-network-access'],{origin:base});
            page.setDefaultTimeout(7500);
            page.on('pageerror', e => errors.push(e.message));
            page.on('response', r => {
                const p = new URL(r.url()).pathname;
                if (r.status()>=400 && !p.includes('/Images/') && /^\/(SyncPlay|Videos|Items|GetUtcTime)/.test(p))
                    console.error(i,p,r.status());
            });
            await page.route(base+'/client/**', route => {
                const path = new URL(route.request().url()).pathname.slice(7);
                if (path.includes('webOSTV')) return route.fulfill({contentType:'text/javascript',
                    body:'window.webOS={deviceInfo:cb=>cb({}),fetchAppInfo:cb=>cb({version:"1.5.0"}),service:{request:(_,o)=>o.onFailure&&o.onFailure()}}'});
                return fs.existsSync('frontend'+path) ? route.fulfill({path:'frontend'+path}) : route.abort();
            });
            await page.goto(base+'/client/index.html');
            await page.fill('#baseurl',base);
            await page.click('#connect');
            await page.fill('#screen input[type=password]',password);
            await page.getByPlaceholder('Имя пользователя').fill('Test');
            await page.getByText('Войти',{exact:true}).click();
            await page.getByText('Профиль',{exact:true}).click();
            await page.getByText(/SyncPlay ·/).click();
            if (!i) {
                await page.getByPlaceholder('Название группы').fill('Test watch');
                await page.getByText('Создать группу').click();
            } else await page.getByText(/Войти · Test watch/).click();
            await page.getByText(/Вы в группе/).waitFor();
            await page.getByText('К каталогу').click();
        }
        const [a,b] = pages;
        await a.getByText('Фильмы',{exact:true}).click();
        await a.locator('article .tile').first().click();
        await a.getByRole('button',{name:/^(С начала|Смотреть)$/}).first().click();
        const both = predicate => Promise.all(pages.map(page => page.waitForFunction(predicate)));
        await both(()=>document.querySelector('video')?.currentTime>1);
        await b.keyboard.press('Space');
        await both(()=>document.querySelector('video')?.paused);
        await a.keyboard.press('ArrowRight');
        await both(()=>document.querySelector('video')?.currentTime>10);
        await a.keyboard.press('Space');
        await both(()=>document.querySelector('video')?.currentTime>12 && !document.querySelector('video').paused);
        const times = await Promise.all(pages.map(p=>p.locator('video').evaluate(v=>v.currentTime)));
        assert(Math.abs(times[0]-times[1])<0.7);
        await b.keyboard.press('Escape');
        await b.waitForFunction(()=>!syncPlay.group() && !document.querySelector('#cinema'));
        assert(await a.evaluate(()=>!!syncPlay.group()));
        await a.keyboard.press('ArrowRight');
        await a.waitForFunction(()=>!document.querySelector('#cinema') && !!syncPlay.group());
        await a.getByText('Выйти из группы',{exact:true}).click();
        await a.waitForFunction(()=>!syncPlay.group());
        assert.deepEqual(errors,[]);
        console.log('PASS SyncPlay create, join, playback, peer pause, seek, resume, leave. Seconds:',times);
    } catch (e) {
        for (const p of pages) console.error(await p.evaluate(()=>[document.querySelector('#screen')?.innerText,
            document.activeElement?.id,document.querySelector('video')?.currentTime]).catch(()=>null));
        console.error(errors);
        throw e;
    } finally { await browser.close(); }
})().catch(err=>{console.error(err); process.exitCode=1;});

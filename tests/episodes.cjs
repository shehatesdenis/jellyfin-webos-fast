// Disposable loopback Jellyfin only. The first series needs three short MP4s
// (S01E01, S01E02 and S02E01). This test changes the Test user's watch history.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = 'http://127.0.0.1:' + Number(process.env.JF_TEST_PORT || 18097);
const password = process.env.JF_TEST_PASSWORD;
assert(password);
(async()=>{
    const browser = await chromium.launch({channel:'chrome', args:['--autoplay-policy=no-user-gesture-required']});
    const errors = [], pages = [], starts = [], stops = [], queues = [];
    try {
        async function open() {
            const page = await browser.newPage();
            pages.push(page);
            await page.context().grantPermissions(['local-network-access'],{origin:base});
            const playing = [];
            starts.push(playing);
            page.setDefaultTimeout(11000);
            page.on('pageerror', e=>errors.push(e.message));
            page.on('request',req=>{
                const path=new URL(req.url()).pathname;
                if(path==='/SyncPlay/SetNewQueue') queues.push(req.postDataJSON().PlayingQueue);
                if(path==='/Sessions/Playing') playing.push(req.postDataJSON().ItemId);
                if(path==='/Sessions/Playing/Stopped') stops.push(req.postDataJSON());
            });
            await page.route(base+'/client/**', route=>{
                const path=new URL(route.request().url()).pathname.slice(7);
                if(path.includes('webOSTV')) return route.fulfill({contentType:'text/javascript',
                    body:'window.webOS={deviceInfo:cb=>cb({}),fetchAppInfo:cb=>cb({version:"1.6.1"}),service:{request:(_,o)=>o.onFailure&&o.onFailure()}}'});
                return fs.existsSync('frontend'+path) ? route.fulfill({path:'frontend'+path}) : route.abort();
            });
            await page.goto(base+'/client/index.html');
            await page.fill('#baseurl',base);
            await page.click('#connect');
            await page.fill('#screen input[type=password]',password);
            await page.getByPlaceholder('Имя пользователя').fill('Test');
            await page.getByText('Войти',{exact:true}).click();
            await page.getByText('Профиль',{exact:true}).waitFor();
            return page;
        }
        const a = await open();
        const episodes = await a.evaluate(async()=>{
            const uid=tv.credentials().id;
            const show=(await tv.api('/Items?recursive=true&includeItemTypes=Series&userId='+uid)).Items[0];
            return (await tv.api('/Shows/'+show.Id+'/Episodes?userId='+uid)).Items;
        });
        assert.deepEqual(episodes.map(e=>[e.ParentIndexNumber,e.IndexNumber]),[[1,1],[1,2],[2,1]]);
        const ids=episodes.map(e=>e.Id);
        async function playFirst() {
            await a.evaluate(id=>tv.details(id),ids[0]);
            await a.getByRole('button',{name:/^(С начала|Смотреть)$/}).first().click();
        }
        const waitFor = (page,index)=>page.waitForFunction(id=>{
            const v=document.querySelector('#cinema video');
            return v && v.src.includes('/Videos/'+id+'/') && v.currentTime>0.3 && !v.paused;
        },ids[index]);
        const end = page=>page.evaluate(()=>{
            const video=document.querySelector('#cinema video');
            video.currentTime=video.duration-0.35;
        });
        await playFirst();
        for (let i=0;i<3;i++) {
            await waitFor(a,i);
            await end(a);
        }
        await a.locator('#cinema').waitFor({state:'detached'});
        await a.getByText('Отметить непросмотренным',{exact:true}).waitFor();
        assert.deepEqual(starts[0],ids);
        assert.deepEqual(stops.map(s=>[s.ItemId,s.PositionTicks]), episodes.map(e=>[e.Id,e.RunTimeTicks]));
        console.log('PASS natural video ended, next episode, season boundary, finale, exact stop positions');
        await a.keyboard.press('Escape');
        const b=await open();
        for (const page of [a,b]) {
            await page.getByText('Профиль',{exact:true}).click();
            await page.getByText(/SyncPlay ·/).click();
            if (page===a) {
                await page.getByPlaceholder('Название группы').fill('Episode test');
                await page.getByText('Создать группу').click();
            } else await page.getByText(/Войти · Episode test/).first().click();
            await page.getByText(/Вы в группе/).waitFor();
            await page.getByText('К каталогу').click();
        }
        // Back while Jellyfin is still resolving the series must cancel the group start.
        const delayed=new Promise(resolve=>a.route('**/Shows/*/Episodes?**',route=>resolve(route),{times:1}));
        await playFirst();
        const pending=await delayed;
        await a.keyboard.press('Escape');
        await a.locator('#screen').waitFor({state:'detached'});
        await pending.continue();
        await pending.request().response();
        // Exercise the early transition from the second participant's remote.
        for (const page of pages) await page.route(base+'/MediaSegments/'+ids[0],route=>route.fulfill({
            json:{Items:[{Type:'Outro',StartTicks:90000000,EndTicks:240000000}]}
        }));
        await playFirst();
        for (let i=0;i<3;i++) {
            await Promise.all(pages.map(page=>waitFor(page,i)));
            for (const target of (i===0 ? [10] : [10,20])) {
                await a.keyboard.press('ArrowRight');
                await Promise.all(pages.map(page=>page.waitForFunction(t=>{
                    const v=document.querySelector('video');
                    return v && !v.paused && !v.seeking && v.currentTime>=t;
                },target)));
            }
            if (i===0) {
                await Promise.all(pages.map(page=>page.getByText('Запуск следующей серии ↑').waitFor()));
                await b.keyboard.press('ArrowUp');
            }
            // Let the remaining videos reach their actual end on both clients.
        }
        await Promise.all(pages.map(page=>page.waitForFunction(()=>!document.querySelector('#cinema') && !!syncPlay.group())));
        assert.deepEqual(queues,[ids]);
        assert.deepEqual(starts, [ids.concat(ids),ids]);
        assert.deepEqual(stops.filter(s=>s.ItemId===ids[0]).map(s=>s.PositionTicks),Array(3).fill(episodes[0].RunTimeTicks));
        assert.deepEqual(errors,[]);
        console.log('PASS both SyncPlay participants advance once, cross seasons and stop at the finale');
    } catch (e) {
        for(const page of pages) console.error(await page.evaluate(()=>[document.querySelector('#screen')?.innerText,
            document.querySelector('video')?.currentTime]).catch(()=>null));
        console.error(starts,errors);
        throw e;
    } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});

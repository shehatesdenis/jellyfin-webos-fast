const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
(async () => {
    const browser = await chromium.launch({channel:'chrome',headless:true});
    try {
        const page = await browser.newPage({viewport:{width:1920,height:1080}});
        page.setDefaultTimeout(4500);
        const errors = [], calls = [];
        page.on('pageerror', err => { errors.push(err.message); console.error(err.message); });
        const item = { Id:'a', Name:'Тест', Type:'Movie', UserData:{ PlaybackPositionTicks:20000000 }, RunTimeTicks:250000000 };
        await page.route('**/*', async route => {
            const req = route.request(), u = new URL(req.url()), p = u.pathname;
            if (u.hostname === 'app.test') {
                if (p.includes('webOSTV')) return route.fulfill({contentType:'text/javascript',body:'window.webOS={deviceInfo:cb=>cb({}),fetchAppInfo:cb=>cb({version:"1.2.3"}),service:{request:()=>null}}'});
                return fs.existsSync('frontend'+p) ? route.fulfill({path:'frontend'+p}) : route.abort();
            }
            const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,DELETE,OPTIONS'};
            if (req.method()==='OPTIONS') return route.fulfill({headers:{...headers,'access-control-allow-headers':'Authorization,Content-Type'},status:204});
            calls.push([p,req.postData()]);
            let json;
            if(p==='/System/Info/Public') json={Id:'server',ServerName:'Test'};
            else if(p==='/QuickConnect/Initiate') json={Code:'123456',Secret:'fake'};
            else if(p==='/QuickConnect/Connect') json={Authenticated:true};
            else if(p==='/Users/AuthenticateByName'||p==='/Users/AuthenticateWithQuickConnect') json={User:{Id:'me',Name:'Test'},AccessToken:'test'};
            else if(p==='/Users/Me') json={Id:'me',Name:'Test'};
            else if(p==='/Items' && u.searchParams.get('includeItemTypes')==='Series') json={Items:[{Id:'series',Name:'Сериал A',Type:'Series'}],TotalRecordCount:1};
            else if(p==='/Items/series') json={Id:'series',Name:'Сериал A',Type:'Series'};
            else if(p==='/Shows/series/Seasons') json={Items:[{Id:'season',Name:'Сезон 1'}]};
            else if(p==='/Shows/series/Episodes') json={Items:[{Id:'a',Name:'Пилот',IndexNumber:1}],TotalRecordCount:1};
            else if(p==='/Items' && u.searchParams.has('searchTerm')) json={Items:[],TotalRecordCount:0};
            else if(p==='/Items') json={Items:Array.from({length:12},(_,i)=>({...item,Name:'Фильм '+i})),TotalRecordCount:26};
            else if(p==='/Items/a') json=item;
            else if(p==='/Items/a/PlaybackInfo') json={MediaSources:[{Id:'a',SupportsDirectPlay:true}],PlaySessionId:'s'};
            else if(p==='/Videos/a/stream') {
                const file=fs.readFileSync('build/test.mp4');
                const start=Number((req.headers().range||'').match(/bytes=(\d+)/)?.[1]||0);
                return route.fulfill({status:206,body:file.subarray(start),contentType:'video/mp4',
                    headers:{...headers,'accept-ranges':'bytes','content-range':'bytes '+start+'-'+(file.length-1)+'/'+file.length}});
            }
            else if(p.endsWith('/search') || p.endsWith('/discover/trending')) json={results:[{name:'Дюна',mediaType:'tv',id:42},{mediaType:'person'}],totalPages:1};
            else if(p.endsWith('/request')) json={id:1};
            else if(p.startsWith('/Sessions/') || p.startsWith('/MediaSegments/')) json={Items:[]};
            else return route.fulfill({status:404,headers});
            return route.fulfill({json,headers});
        });
        await page.goto('http://app.test/index.html');
        const click = text => page.getByRole('button',{name:text,exact:true}).first().click();
        const key = name => page.keyboard.press(name);
        assert.equal(await page.locator('#baseurl').inputValue(), '');
        await page.locator('#baseurl').fill('https://media.test');
        await page.locator('#connect').click();
        await page.getByPlaceholder('Имя пользователя').fill('Test');
        await click('Войти');
        await page.waitForSelector('.tile');
        assert.equal(await page.locator('.tile').count(),12);
        assert.equal(await page.locator('.tile').evaluateAll(nodes=>new Set(nodes.map(n=>n.offsetTop)).size),2);
        assert(await page.locator('#fast nav').evaluate(n=>n.scrollWidth<=n.clientWidth));
        await page.screenshot({path:'build/menu.png'});
        const before = calls.length;
        await key('ArrowRight');
        const result = await page.evaluate(()=>{
            const first = document.querySelector('.tile');
            const t = performance.now();
            for(let i=0;i<500;i++) document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,keyCode:i%2?37:39}));
            return [performance.now()-t,first===document.activeElement,first===document.querySelector('.tile')];
        });
        assert(result[1] && result[2]);
        assert.equal(calls.length,before);
        console.log('500 synthetic arrow events, ms, same focus/node',result);
        await key('Enter');
        await page.getByText(/Продолжить ·/).click();
        await page.waitForFunction(()=>document.querySelector('video')?.currentTime>2.1);
        await key('Space');
        await page.waitForFunction(()=>document.querySelector('video')?.paused);
        await key('ArrowRight');
        await page.waitForFunction(()=>document.querySelector('video')?.currentTime>11);
        await key('Escape');
        await page.getByText(/Продолжить ·/).waitFor();
        await key('Escape');
        await click('Поиск');
        await page.getByPlaceholder('Поиск в Jellyfin и Seerr').fill('Дюна');
        await page.locator('.tile').filter({hasText:'Дюна'}).waitFor();
        await click('Seerr · 1');
        await key('Enter');
        assert.equal(calls.filter(([p])=>p.endsWith('/request')).length,0);
        await key('ArrowRight');
        await key('Enter');
        await page.getByText('Заявка отправлена',{exact:true}).waitFor();
        assert.equal(calls.filter(([p])=>p.endsWith('/request')).length,1);
        assert(calls.find(([p])=>p==='/Sessions/Playing/Stopped'));
        await key('Escape');
        await click('Seerr');
        await page.locator('.tile').filter({hasText:'Дюна'}).waitFor();
        await click('Сериалы');
        await page.locator('.tile').first().click();
        await click('Сезоны и серии');
        await click('Сезон 1');
        await click('1. Пилот');
        await page.getByText(/Продолжить ·/).waitFor();
        for (const text of ['1. Пилот','Сезон 1','Сезоны и серии','Сериал A']) {
            await key('Escape');
            await page.getByText(text,{exact:true}).waitFor();
        }
        await click('Профиль');
        await click('Выйти из аккаунта');
        await click('Быстрое подключение');
        await page.waitForSelector('.tile');
        await page.reload();
        await page.locator('#connect').click();
        await page.waitForSelector('.tile');
        assert(calls.some(([p])=>p==='/Users/Me'));
        assert(!calls.some(([p])=>p.includes('/web/')));
        assert.deepEqual(errors,[]);
        console.log('PASS login, grid, details, video, seek, stop, search, request');
    } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});

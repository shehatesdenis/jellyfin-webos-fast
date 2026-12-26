const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
(async () => {
    const browser = await chromium.launch({channel:'chrome',headless:true});
    try {
        const page = await browser.newPage({viewport:{width:1920,height:1080}});
        page.setDefaultTimeout(4500);
        const errors = [], calls = [];
        let authorized = false, downloaded = false, stoppedAttempts = 0;
        let finishedEpisode = false;
        page.on('pageerror', err => { errors.push(err.message); console.error(err.message); });
        const item = { Id:'a', Name:'Тест', Type:'Movie', UserData:{ PlaybackPositionTicks:20000000 }, RunTimeTicks:250000000 };
        await page.route('**/*', async route => {
            const req = route.request(), u = new URL(req.url()), p = u.pathname;
            if (u.hostname === 'app.test') {
                if (p.includes('webOSTV')) return route.fulfill({contentType:'text/javascript',body:'window.webOS={deviceInfo:cb=>cb({}),fetchAppInfo:cb=>cb({version:"1.4.2"}),service:{request:(uri,o)=>{if(o.method==="updates")o.onFailure();if(o.method==="transport")o.onSuccess({configured:true,endpoints:{server:"server",jellyfin:"https://media.test",pairing:"https://signin.test",local:"https://media.test"}})}}}'});
                return fs.existsSync('frontend'+p) ? route.fulfill({path:'frontend'+p}) : route.abort();
            }
            const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,DELETE,OPTIONS'};
            if (req.method()==='OPTIONS') return route.fulfill({headers:{...headers,'access-control-allow-headers':'Authorization,Content-Type'},status:204});
            calls.push([p,req.postData()]);
            let json;
            const episode = (id, season, number, userData) => ({
                Id:id, Type:'Episode', Name:id, SeriesId:'series', SeriesName:'Сериал A',
                ParentIndexNumber:season, IndexNumber:number, UserData:userData,
                ImageTags:{Primary:'frame'},SeriesPrimaryImageTag:userData?'series-art':undefined
            });
            if(p==='/System/Info/Public') json={Id:'server',ServerName:'Test'};
            else if(p==='/pair/v1/new') json={ticket:'fixture',secret:'private-fixture'};
            else if(p==='/pair/v1/poll') json=authorized ? {User:{Id:'me',Name:'Test'},AccessToken:'test'} : {pending:true};
            else if(p==='/pair/v1/cancel') json={};
            else if(p==='/QuickConnect/Initiate') json={Code:'123456',Secret:'fake'};
            else if(p==='/QuickConnect/Connect') json={Authenticated:authorized};
            else if(p==='/Users/AuthenticateByName'||p==='/Users/AuthenticateWithQuickConnect') json={User:{Id:'me',Name:'Test'},AccessToken:'test'};
            else if(p==='/Users/Me') json={Id:'me',Name:'Test'};
            else if(p==='/UserItems/Resume') {
                const old = episode('old',2,3,{LastPlayedDate:'2026-12-19',PlayedPercentage:30});
                const latest = episode('ep2',3,3,{LastPlayedDate:'2026-12-20',PlayedPercentage:65});
                json={Items:finishedEpisode ? [old] : [old, latest]};
            }
            else if(p==='/Shows/NextUp') json={Items:[
                finishedEpisode ? episode('next',3,4) : episode('ep2',3,3)
            ]};
            else if(p==='/Sessions/Playing/Stopped') {
                if (stoppedAttempts++ === 0) return route.fulfill({status:503,headers});
                if (JSON.parse(req.postData()).ItemId === 'ep2') finishedEpisode = true;
                return route.fulfill({status:204,headers});
            }
            else if(p==='/Items' && u.searchParams.get('includeItemTypes')==='Series') json={Items:[{Id:'series',Name:'Сериал A',Type:'Series'}],TotalRecordCount:1};
            else if(p==='/Items/series') json={Id:'series',Name:'Сериал A',Type:'Series'};
            else if(p==='/Shows/series/Seasons') json={Items:[{Id:'season',Name:'Сезон 1'}]};
            else if(p==='/Shows/series/Episodes' && u.searchParams.has('startItemId')) {
                assert.equal(u.searchParams.get('isMissing'),'false');
                assert.equal(u.searchParams.get('limit'),'2');
                assert(!u.searchParams.has('seasonId'));
                const ids=['ep1','ep2','ep3'];
                const index=ids.indexOf(u.searchParams.get('startItemId'));
                json={Items:ids.slice(index,index+2).map((id,i)=>episode(id,id==='ep1'?1:2,index+i+1))};
            }
            else if(p==='/Shows/series/Episodes') json={Items:[
                {Id:'ep1',Name:'Пилот',IndexNumber:1},{Id:'ep2',Name:'Продолжение',IndexNumber:2},
                {Id:'ep3',Name:'Без студии А',IndexNumber:3}],TotalRecordCount:3};
            else if(/^\/Items\/ep[123]$/.test(p)) {
                const first=p.endsWith('1');
                const a={Type:'Audio',Index:first?2:8,Title:first?'Студия А':'СТУДИЯ   А',Language:'rus',DisplayTitle:first?'Русский AC3 5.1':'Русский AAC 2.0'};
                const b={Type:'Audio',Index:first?8:2,Title:'Студия Б',Language:'rus',DisplayTitle:'Русский AC3 5.1'};
                json={...item,Id:p.split('/').pop(),Type:'Episode',SeriesId:'series',ParentIndexNumber:first?1:2,
                    MediaStreams:[...(first?[a,b]:p.endsWith('3')?[b]:[b,a]),
                        {Type:'Subtitle',Language:'rus',Index:first?15:19}]};
                if (finishedEpisode && p.endsWith('2')) json.UserData={Played:true,PlaybackPositionTicks:0};
            }
            else if(p==='/Items' && u.searchParams.has('searchTerm')) json={Items:[],TotalRecordCount:0};
            else if(p==='/Items') json={Items:Array.from({length:12},(_,i)=>({...item,Name:'Фильм '+i})),TotalRecordCount:26};
            else if(p==='/Items/a') json={...item,MediaStreams:[
                {Type:'Audio',Index:2,DisplayTitle:'Русский AC3 5.1'},
                {Type:'Audio',Index:7,DisplayTitle:'Русский AC3 5.1'},
                {Type:'Audio',Index:9,Title:'Original',DisplayTitle:'Original · English'},
                {Type:'Audio',Index:11,Language:'eng',Codec:'aac'},
                {Type:'Subtitle',Index:15,Language:'rus'}
            ],MediaSources:[{MediaStreams:[
                {Type:'Audio',Index:2,Title:'Студия А'},
                {Type:'Audio',Index:7,Title:'Студия Б'}
            ]}]};
            else if(/^\/Items\/(a|ep[123])\/PlaybackInfo$/.test(p)) json={MediaSources:[{Id:'a',SupportsDirectPlay:true,TranscodingUrl:'/Videos/a/stream?audio=7'}],PlaySessionId:'s'};
            else if(/^\/Videos\/(a|ep[123])\/stream$/.test(p)) {
                const file=fs.readFileSync('build/test.mp4');
                const start=Number((req.headers().range||'').match(/bytes=(\d+)/)?.[1]||0);
                return route.fulfill({status:206,body:file.subarray(start),contentType:'video/mp4',
                    headers:{...headers,'accept-ranges':'bytes','content-range':'bytes '+start+'-'+(file.length-1)+'/'+file.length}});
            }
            else if(p.endsWith('/search') || p.endsWith('/discover/trending')) json={results:[{name:'Дюна',mediaType:'tv',id:42},{mediaType:'person'}],totalPages:1};
            else if(p.endsWith('/user-status')) json={jellyseerrUserId:88};
            else if(p.endsWith('/request') && req.method()==='GET') json={results:[
                {type:'movie',requestedBy:{id:99},media:{tmdbId:17},status:2},
                {type:'movie',requestedBy:{id:88},media:downloaded ? {tmdbId:21,status:5,jellyfinMediaId:'a'} : {tmdbId:21,status:3},status:2}
            ]};
            else if(p.endsWith('/movie/21')) json={title:'В пути',mediaInfo:downloaded ? {status:5,jellyfinMediaId:'a'} :
                {status:3,downloadStatus:[{size:200,sizeLeft:50},{size:100,sizeLeft:25}]}};
            else if(p.endsWith('/tv/42')) json={name:'Дюна',mediaInfo:{status:2}};
            else if(p.endsWith('/request')) json={id:1};
            else if(/^\/MediaSegments\/(a|ep[123])$/.test(p)) {
                assert(!u.searchParams.has('includeSegmentTypes'));
                json={Items:[{Type:'Intro',StartTicks:0,EndTicks:60000000},
                    {Type:'Recap',StartTicks:60000000,EndTicks:90000000},
                    {Type:'Outro',StartTicks:150000000,EndTicks:210000000},
                    {Type:'Outro',StartTicks:220000000,EndTicks:210000000}]};
            }
            else if(p.startsWith('/Sessions/') || p.startsWith('/MediaSegments/')) json={Items:[]};
            else return route.fulfill({status:404,headers});
            return route.fulfill({json,headers});
        });
        await page.addInitScript(() => {
            const timeout = window.setTimeout;
            window.setTimeout = function (cb,delay,...args) {
                if (delay === 30000 && cb.name === 'syncQueue') window.tickQueue = cb;
                return timeout(cb,delay,...args);
            };
        });
        await page.goto('http://app.test/index.html');
        const click = text => page.getByRole('button',{name:text,exact:true}).first().click();
        const key = name => page.keyboard.press(name);
        await page.waitForFunction(()=>document.querySelector('.qrSlot img')?.naturalWidth>0);
        assert.equal(await page.locator('#screen button:focus').textContent(),'Быстрое подключение');
        assert.equal(await page.getByText('Войти через Authentik',{exact:true}).count(),0);
        await page.getByPlaceholder('Имя пользователя').fill('Test');
        await click('Войти');
        await page.waitForSelector('.tile');
        await page.locator('#queue .tile').filter({hasText:'75%'}).waitFor();
        assert.equal(await page.locator('#queue .tile').count(),1);
        assert(!calls.some(([p])=>p.endsWith('/movie/17')));
        await key('ArrowDown');
        await key('ArrowRight');
        await key('Enter');
        await page.getByText('Загрузка · 75%',{exact:true}).waitFor();
        await key('Escape');
        downloaded = true;
        await page.evaluate(()=>{ window.beforePoll = document.activeElement; window.tickQueue(); });
        await page.locator('#queue .tile').filter({hasText:'Смотреть'}).waitFor();
        assert(await page.evaluate(()=>window.beforePoll===document.activeElement));
        await click('Заявки');
        await page.locator('article .tile').filter({hasText:'Смотреть'}).click();
        await page.getByText(/Продолжить ·/).waitFor();
        await key('Escape');
        await click('Фильмы');
        await page.waitForSelector('article .tile');
        assert.equal(await page.locator('.tile').count(),12);
        assert.equal(await page.locator('.tile').evaluateAll(nodes=>new Set(nodes.map(n=>n.offsetTop)).size),2);
        assert(await page.locator('#fast nav').evaluate(n=>n.scrollWidth<=n.clientWidth));
        await page.screenshot({path:'build/menu.png'});
        const before = calls.length;
        await key('ArrowDown');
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
        await click('Звук · Авто');
        const options = page.locator('.audioPicker button');
        assert.equal(await options.count(),5);
        assert.deepEqual(await options.allTextContents(),['✓  Авто','1.  Студия А · Русский AC3 5.1',
            '2.  Студия Б · Русский AC3 5.1','3.  Original · English','4.  eng · AAC']);
        await key('ArrowDown');
        await key('ArrowDown');
        await key('Enter');
        const chosen = 'Звук · Студия Б · Русский AC3 5.1';
        assert.equal(await page.evaluate(()=>document.activeElement.textContent),chosen);
        await key('Enter');
        await key('ArrowUp');
        await key('Escape');
        assert.equal(await page.evaluate(()=>document.activeElement.textContent),chosen);
        await page.getByText(/Продолжить ·/).click();
        await page.waitForFunction(()=>document.querySelector('video')?.currentTime>2.1);
        assert.equal(JSON.parse(calls.find(([p])=>p.endsWith('/PlaybackInfo'))[1]).AudioStreamIndex,7);
        await key('Space');
        await page.waitForFunction(()=>document.querySelector('video')?.paused);
        const skip = page.locator('#cinema button');
        await skip.waitFor({state:'visible'});
        assert.equal(await skip.textContent(),'Пропустить интро ↑');
        await key('ArrowUp');
        await page.waitForFunction(()=>Math.abs(document.querySelector('video').currentTime-6)<0.1);
        await key('ArrowRight');
        await skip.waitFor({state:'visible'});
        assert.equal(await skip.textContent(),'Пропустить титры ↑');
        await skip.click();
        await page.waitForFunction(()=>Math.abs(document.querySelector('video').currentTime-21)<0.1);
        await key('Escape');
        await page.getByText('Jellyfin не подтвердил сохранение просмотра').waitFor();
        await click('Сохранить просмотр');
        await page.getByText(/Продолжить ·/).waitFor();
        await page.getByText(chosen,{exact:true}).waitFor();
        await key('Escape');
        await click('Поиск');
        await page.getByPlaceholder('Поиск в Jellyfin и Seerr').fill('Дюна');
        await page.locator('.tile').filter({hasText:'Дюна'}).waitFor();
        await click('Seerr · 1');
        await key('Enter');
        assert.equal(calls.filter(([p,body])=>p.endsWith('/request') && body).length,0);
        await key('ArrowRight');
        await key('Enter');
        await page.getByText('Заявка отправлена',{exact:true}).waitFor();
        assert.equal(calls.filter(([p,body])=>p.endsWith('/request') && body).length,1);
        assert(calls.find(([p])=>p==='/Sessions/Playing/Stopped'));
        const [failedStop, retriedStop] = calls.filter(([p])=>p==='/Sessions/Playing/Stopped');
        assert.deepEqual(failedStop, retriedStop);
        await key('Escape');
        await click('Главная');
        await page.locator('#queue .tile').filter({hasText:'Дюна'}).waitFor();
        await click('Seerr');
        await page.locator('.tile').filter({hasText:'Дюна'}).waitFor();
        await click('Продолжить');
        await page.locator('.tile').filter({hasText:'65% · S3E3'}).waitFor();
        const art = () => page.locator('article .tile .art').first().evaluate(n=>n.style.backgroundImage);
        assert.match(await art(),/Items\/series\/Images\/Primary.*tag=series-art/);
        await page.locator('.tile').filter({hasText:'S3E3'}).click();
        await page.getByText(/Продолжить ·/).click();
        await page.waitForFunction(()=>document.querySelector('video')?.currentTime>2.1);
        await page.evaluate(()=>{const v=document.querySelector('video');v.currentTime=v.duration-0.25;});
        await page.waitForFunction(()=>document.querySelector('video')?.src.includes('/Videos/ep3/stream') && document.querySelector('video').currentTime>0);
        assert.equal(calls.filter(([p])=>p==='/Items/ep3/PlaybackInfo').length,1);
        assert.equal(JSON.parse(calls.filter(([p])=>p==='/Sessions/Playing/Stopped').at(-1)[1]).PositionTicks, item.RunTimeTicks);
        await key('Escape');
        await page.locator('#screen button:focus').filter({hasText:'Продолжить ·'}).waitFor();
        await key('Escape');
        await page.locator('.tile').filter({hasText:'Далее · S3E4'}).waitFor();
        assert.match(await art(),/Items\/series\/Images\/Primary/);
        assert(!/frame/.test(await art()));
        assert.equal(await page.locator('article .tile').count(),1);
        finishedEpisode = false;
        await click('Сериалы');
        await page.locator('.tile').first().click();
        await click('Сезоны и серии');
        await click('Сезон 1');
        await click('1. Пилот');
        await page.getByText(/Продолжить ·/).waitFor();
        await click('Звук · Авто');
        await options.nth(1).click();
        await page.getByText('Звук · Студия А · Русский AC3 5.1',{exact:true}).waitFor();
        await key('Escape');
        await click('3. Без студии А');
        await click('Звук · Авто');
        await page.getByText(/Сохранённая озвучка не найдена/).waitFor();
        await key('Escape');
        await key('Escape');
        await click('1. Пилот');
        await click('Субтитры · Выкл');
        await page.getByText(/Продолжить ·/).click();
        await page.waitForFunction(()=>document.querySelector('video')?.currentTime>2.1);
        await page.evaluate(()=>{const v=document.querySelector('video');v.currentTime=v.duration-0.25;});
        await page.waitForFunction(()=>document.querySelector('video')?.currentTime>0 && document.querySelector('video').currentTime<2);
        assert.equal(JSON.parse(calls.filter(([p])=>p==='/Items/ep2/PlaybackInfo').at(-1)[1]).SubtitleStreamIndex,19);
        await page.getByText(/Звук · СТУДИЯ +А · Русский AAC/).waitFor();
        await skip.waitFor({state:'visible'});
        assert.equal(await skip.textContent(),'Пропустить интро ↑');
        assert.equal(JSON.parse(calls.filter(([p])=>p==='/Items/ep2/PlaybackInfo').at(-1)[1]).AudioStreamIndex,8);
        await key('Space');
        await page.waitForFunction(()=>document.querySelector('video').paused);
        await key('ArrowUp');
        await page.waitForFunction(()=>Math.abs(document.querySelector('video').currentTime-6)<0.1);
        await skip.waitFor({state:'hidden'});
        await key('ArrowRight');
        await skip.waitFor({state:'visible'});
        assert.equal(await skip.textContent(),'Запуск следующей серии ↑');
        await key('ArrowUp');
        await page.waitForFunction(()=>document.querySelector('video')?.currentTime>0 && document.querySelector('video').currentTime<2);
        assert.equal(calls.filter(([p])=>p==='/Items/ep3/PlaybackInfo').length,2);
        const ended=JSON.parse(calls.filter(([p])=>p==='/Sessions/Playing/Stopped').at(-1)[1]);
        assert.equal(ended.ItemId,'ep2');
        assert.equal(ended.PositionTicks,item.RunTimeTicks);
        await key('Space');
        await page.evaluate(()=>{document.querySelector('video').currentTime=16;});
        await page.waitForFunction(()=>!document.querySelector('video').seeking);
        await skip.waitFor({state:'hidden'});
        await key('Escape');
        await page.locator('#screen button:focus').filter({hasText:'Продолжить ·'}).waitFor();
        await page.locator('.audioChoice').click();
        await options.first().click();
        await key('Escape');
        await click('1. Пилот');
        await page.getByText('Звук · Авто',{exact:true}).waitFor();
        console.log('PASS film intro and outro, series autoplay, next button, finale, reordered audio and subtitles');
        for (const text of ['1. Пилот','Сезон 1','Сезоны и серии','Сериал A']) {
            await key('Escape');
            await page.getByText(text,{exact:true}).waitFor();
        }
        await click('Профиль');
        await click('Войти через Authentik');
        await page.waitForFunction(()=>document.querySelector('#screen img')?.naturalWidth>0);
        assert.equal(await page.locator('#screen h2').count(),0);
        assert(!calls.some(([p])=>p.includes('QuickConnect')));
        await key('Escape');
        await click('Выйти из аккаунта');
        await page.waitForFunction(()=>document.querySelector('.qrSlot img')?.naturalWidth>0);
        authorized = true;
        await page.waitForSelector('.tile');
        assert(calls.some(([p])=>p==='/pair/v1/cancel'));
        assert(calls.some(([p])=>p==='/pair/v1/poll'));
        assert(!calls.some(([p])=>p.includes('QuickConnect')));
        await click('Профиль');
        await click('Выйти из аккаунта');
        await click('Быстрое подключение');
        await page.waitForSelector('.tile');
        await page.reload();
        await page.waitForSelector('.tile');
        assert(calls.some(([p])=>p==='/Users/Me'));
        assert(!calls.some(([p])=>p.includes('/web/')));
        await page.evaluate(() => {
            window.focusBeforeOffer = document.activeElement;
            window.installCalls = 0;
            transport.canUpgrade = () => true;
            webOS.service.request = (uri, opts) => {
                if (opts.method === 'updates') opts.onSuccess({version:'1.6.0',hash:'abc',url:'https://example.test/fast.ipk'});
                if (opts.method === 'install') { window.installCalls++; opts.onSuccess({finished:true}); }
            };
            tv.checkOnLaunch();
        });
        await page.locator('#screen.updateOffer button:focus').waitFor();
        assert.equal(await page.locator('#screen button:focus').textContent(),'Обновить');
        await key('Enter');
        await page.getByText('Обновление установлено.',{exact:false}).waitFor();
        assert.equal(await page.evaluate(()=>window.installCalls),1);
        await key('Escape');
        assert(await page.evaluate(()=>document.activeElement===window.focusBeforeOffer));
        assert.deepEqual(errors,[]);
        console.log('PASS login, grid, details, video, seek, stop, search, request');
    } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});

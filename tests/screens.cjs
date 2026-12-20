// Render the shipped UI with fictional titles and local vector poster artwork.
const { chromium } = require('playwright');
const fs = require('node:fs');
const names = ['Орбита','Тихий перевал','Свет маяка','После дождя','Берег','Красная луна','Глубина','Северный ветер','Город снов','Полдень','Восход','Сквозь туман'];
const colors = ['131429 f07952','14465c a1d9bf','1f3154 f6ce84','352451 e084b0','115656 ffc887','320f20 f34743','101739 258fc0','203154 84d9e7','1a1742 d36552','a84322 fbd49b','302959 ffabb2','13202d 89aa99'];
function poster(i) {
    const [a,b]=colors[i].split(' ').map(c=>'#'+c);
    const repeat=(n,fn)=>Array.from({length:n},(_,j)=>fn(j)).join('');
    const stars=repeat(72,j=>`<circle cx="${(j*97+i*23)%401}" cy="${(j*j*17+3*j)%360}" r="${j%3===0?1.4:0.6}" fill="white" opacity=".66"/>`);
    const ridges=repeat(4,k=>`<path fill="${a}" opacity="${.36+k*.19}" d="M0 600 ${repeat(27,x=>'L'+x*16+' '+Math.round(350+k*50+44*Math.sin(x/4+i+k*2)+19*Math.sin(x*5+i+k)))}V600Z"/>`);
    const city=repeat(22,j=>`<g transform="translate(${j*20-10} ${220+(j*79)%190})"><rect width="22" height="410" fill="${a}"/>${repeat(8,y=>`<rect x="4" y="${y*19+5}" width="9" height="3" fill="${b}" opacity="${(j+y)%3?.25:.95}"/>`)}</g>`);
    const light=`<path d="M190 252L-20 174V286L190 266Z" fill="#ffefc2" opacity=".64"/><path d="M164 440L184 250H216L236 440Z M172 245L200 216L228 245Z" fill="${a}"/><rect x="187" y="249" width="26" height="20" fill="#fff3ba"/>`;
    const planet=`<g transform="rotate(-25 200 285)"><circle cx="200" cy="285" r="118" fill="url(#p)"/><ellipse cx="200" cy="285" rx="211" ry="25" fill="none" stroke="${b}" stroke-width="8"/><ellipse cx="200" cy="285" rx="221" ry="33" fill="none" stroke="white" stroke-width="2"/></g>`;
    const sun=`<circle cx="${i%2?250:155}" cy="${i%3?261:308}" r="${i===5?163:103}" fill="${i===5?b:'#fff3ce'}" opacity=".9"/>`;
    const text=names[i].toUpperCase().split(' ');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${a}"/><stop offset=".68" stop-color="${b}"/><stop offset="1" stop-color="${a}"/></linearGradient><linearGradient id="p" x2=".8" y2=".6"><stop stop-color="#ffcf96"/><stop offset=".35" stop-color="${b}"/><stop offset=".8" stop-color="${a}"/></linearGradient></defs>
    <rect width="400" height="600" fill="url(#g)"/>${stars}${[0,6].includes(i)?planet:sun}${i===2?light:''}${[3,8].includes(i)?city:ridges}
    <g fill="white" text-anchor="middle" font-family="Arial,sans-serif"><text x="200" y="52" letter-spacing="5" font-size="12">STUDIO   /   ${('0'+(i+1)).slice(-2)}</text>${text.map((word,n)=>`<text x="200" y="${111+n*45}" font-size="${word.length>7?35:43}" letter-spacing="3" font-weight="bold">${word}</text>`).join('')}<text x="200" y="559" letter-spacing="6" font-size="13">•   ${2026-i%5}   •</text></g></svg>`;
}
(async()=>{
    const browser=await chromium.launch({channel:'chrome'});
    try {
        const page=await browser.newPage({viewport:{width:1600,height:900}});
        page.setDefaultTimeout(5000);
        const items=names.map((Name,i)=>({Name,Id:String(i),Type:i%4===3?'Series':'Movie',ImageTags:{Primary:'art'},ProductionYear:2026-i%5,UserData:{}}));
        const overview='Хранитель маяка находит в старом журнале координаты исчезнувшего острова. Чтобы разгадать тайну, ему предстоит выйти в море до первого осеннего шторма.';
        await page.route('**/*',r=>{
            const u=new URL(r.request().url()),p=u.pathname;
            if(u.host==='demo.test'){
                if(p.includes('webOSTV'))return r.fulfill({contentType:'text/javascript',body:'window.webOS={deviceInfo:cb=>cb({}),fetchAppInfo:cb=>cb({version:"1.4.2"}),service:{request:(uri,o)=>o.onSuccess({configured:true,endpoints:{server:"demo",jellyfin:"https://library.example.org",local:"https://library.example.org",pairing:"https://login.example.org"}})}}'});
                return fs.existsSync('frontend'+p)?r.fulfill({path:'frontend'+p}):r.abort();
            }
            const headers={'access-control-allow-origin':'*','access-control-allow-headers':'Authorization,Content-Type','access-control-allow-methods':'GET,POST,OPTIONS'};
            if(r.request().method()==='OPTIONS')return r.fulfill({headers,status:204});
            const image=p.match(/Items\/(\d+)\/Images|\/(\d+)\.jpg/);
            if(image)return r.fulfill({headers,contentType:'image/svg+xml',body:poster(Number(image[1]||image[2]))});
            const json=p==='/pair/v1/new'?{ticket:'example'}:p==='/pair/v1/poll'?{pending:true}:p==='/System/Info/Public'?{Id:'demo',ServerName:'Demo'}:
                p==='/Users/AuthenticateByName'?{User:{Id:'demo',Name:'Demo'},AccessToken:'fixture'}:
                p.endsWith('/user-status')?{jellyseerrUserId:1}:
                p.endsWith('/request')?{results:[7,9].map(n=>({status:2,type:'movie',requestedBy:{id:1},media:{tmdbId:n,status:3}}))}:
                p.includes('/movie/')?{title:names[+p.split('/').pop()],posterPath:'/'+p.split('/').pop()+'.jpg',mediaInfo:{status:3,downloadStatus:[{size:100,sizeLeft:p.endsWith('7')?32:76}]}}:
                u.searchParams.get('sortBy')==='Random'?{Items:[{...items[2],Overview:overview,Genres:['Приключения','Драма'],CommunityRating:8.7,BackdropImageTags:['hero']}]}:
                p==='/Items/2'?{...items[2],CommunityRating:8.7,RunTimeTicks:64200000000,UserData:{PlaybackPositionTicks:12500000000},Overview:overview,MediaStreams:[
                    {Type:'Audio',Index:1,Title:'Дубляж · Студия «Маяк»',DisplayTitle:'Русский · AC3 5.1'},
                    {Type:'Audio',Index:3,Title:'Закадровый · Северный звук',DisplayTitle:'Русский · AC3 5.1'},
                    {Type:'Audio',Index:5,Title:'Original',DisplayTitle:'English · DTS 5.1'},
                    {Type:'Subtitle',Index:6,Language:'rus'}]}:
                p.endsWith('/search')?{results:items.slice(2,7).map((o,i)=>({title:o.Name,id:i+1,mediaType:'movie',posterPath:'/'+o.Id+'.jpg',releaseDate:String(o.ProductionYear),overview})),totalPages:1}:
                {Items:u.searchParams.has('searchTerm')?[]:items,TotalRecordCount:12};
            return r.fulfill({headers,json});
        });
        async function shot(name){
            await page.evaluate(()=>document.fonts.ready);
            await page.waitForTimeout(200);
            await page.screenshot({path:'docs/screens/'+name+'.jpg',quality:90});
        }
        await page.goto('http://demo.test/index.html');
        await page.waitForFunction(()=>document.querySelector('.qrSlot img')?.naturalWidth>0);
        await shot('login');
        if (process.argv.includes('--login')) return;
        await page.getByRole('button',{name:'Войти',exact:true}).click();
        await page.waitForSelector('#queue .tile img');
        await page.locator('#fast header section button').focus();
        await shot('home');
        await page.getByRole('button',{name:'Фильмы',exact:true}).click();
        await page.locator('article .tile').nth(2).focus();
        await shot('library');
        await page.keyboard.press('Enter');
        await page.waitForSelector('#screen img');
        await page.getByText('Звук · Авто').click();
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Enter');
        await shot('audio');
        await page.keyboard.press('Escape');
        await shot('details');
        await page.keyboard.press('Escape');
        await page.getByRole('button',{name:'Поиск'}).click();
        await page.locator('#fast input').fill('Свет');
        await page.waitForSelector('.tile img');
        await page.locator('.tile').first().click();
        await page.getByRole('button',{name:'Запросить фильм'}).focus();
        await shot('seerr');
    } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

// SPDX-License-Identifier: MPL-2.0
// Local-only Jellyfin stand-in for an emulator connected with adb reverse.
const http = require('node:http');
const fs = require('node:fs');
const movie = fs.readFileSync('build/test.mp4');
const item = { Id:'a', Name:'Тест', Type:'Movie', UserData:{ PlaybackPositionTicks:20000000 }, RunTimeTicks:250000000 };
const user = {Id:'me',Name:'Demo'};
http.createServer(async (req,res) => {
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Headers','Authorization,Content-Type,X-Emby-Authorization');
    res.setHeader('Access-Control-Allow-Methods','GET,POST,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network','true');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    const p = new URL(req.url,'http://localhost').pathname;
    console.log(req.method,p);
    let json;
    if (p === '/System/Info/Public') json = {Id:'server',ServerName:'Demo',ProductName:'Jellyfin Server'};
    else if (p === '/QuickConnect/Initiate') json = {Code:'123456',Secret:'fake'};
    else if (p === '/QuickConnect/Connect') json = {Authenticated:true};
    else if (p.startsWith('/Users/Authenticate')) json = {User:user,AccessToken:'test'};
    else if (p === '/Users/Me') json = user;
    else if (p === '/Items') json = {Items:Array.from({length:12},(_,i)=>({...item,Name:'Фильм '+i})),TotalRecordCount:12};
    else if (p === '/Items/a') json = item;
    else if (p === '/Items/a/PlaybackInfo') json = {MediaSources:[{Id:'a',SupportsDirectPlay:true}],PlaySessionId:'s'};
    else if (p === '/Videos/a/stream') {
        const start = Number((req.headers.range||'').match(/bytes=(\d+)/)?.[1]||0);
        res.writeHead(206,{'Content-Type':'video/mp4','Accept-Ranges':'bytes','Content-Length':movie.length-start,
            'Content-Range':'bytes '+start+'-'+(movie.length-1)+'/'+movie.length});
        return res.end(movie.subarray(start));
    } else if (p.startsWith('/Sessions/')) {
        let body = '';
        for await (const chunk of req) body += chunk;
        const data = JSON.parse(body||'{}');
        console.log('paused',data.IsPaused,'ticks',data.PositionTicks);
        json = {};
    } else if (p.startsWith('/MediaSegments/')) json = {Items:[{Type:'Intro',StartTicks:0,EndTicks:80000000},{Type:'Outro',StartTicks:170000000,EndTicks:230000000}]};
    else if (p.endsWith('/search') || p.endsWith('/discover/trending')) json = {results:[{name:'Дюна',mediaType:'tv',id:42}],totalPages:1};
    else if (p.endsWith('/request')) json = {id:1};
    else return res.writeHead(404).end();
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(json));
}).listen(18096,'127.0.0.1');

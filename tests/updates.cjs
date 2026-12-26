const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const release = require('../services/updates');
const feed = fs.readFileSync('updates.json','utf8');
const item = release.decode(feed);
const opts = release.requestOptions();
assert.equal(opts.hostname,'raw.githubusercontent.com');
assert.equal(opts.servername,'raw.githubusercontent.com');
assert.equal(opts.port,443);
assert.equal(opts.path,'/shehatesdenis/jellyfin-fast/main/updates.json');
assert.equal(item.url, `https://github.com/shehatesdenis/jellyfin-fast/releases/download/v${item.version}/org.jellyfin.webos.fast_${item.version}_all.ipk`);
assert.equal(opts.rejectUnauthorized,true);
assert.equal(opts.agent,false);
assert(Array.isArray(opts.ca) && opts.ca.length);
for (const pem of opts.ca) assert.equal(pem.match(/BEGIN CERTIFICATE/g).length,1);
assert.equal(new (require('node:crypto').X509Certificate)(opts.ca[0]).subject.split('CN=')[1],'ISRG Root X1');
assert.equal(item.version,JSON.parse(JSON.parse(feed).payload).android.version);
const altered = JSON.parse(feed);
altered.payload += ' ';
assert.throws(()=>release.decode(JSON.stringify(altered)),/signature/);

const saved = new Map();
const profile = {server:'demo',ca:'fixture',pairHost:'login.test',jellyfinHost:'media.test'};
let installs = 0;
function launch(bundled,broken=false) {
    const context = {
        storage:{get:k=>saved.get(k),set:(k,v)=>{if(broken) throw Error(); saved.set(k,v);}},
        window:{},appInfo:{appVersion:'1.0.0'},setTimeout:()=>0,clearTimeout:()=>{}
    };
    context.webOS = context.window.webOS = {service:{request:(uri,o)=>{
        if(o.method==='updates') return o.onSuccess(item);
        if(o.method==='install'){
            assert.equal(o.parameters.ipkHash,item.hash);
            assert.equal(o.parameters.ipkUrl,item.url);
            installs++;
            return o.onSuccess({finished:true});
        }
        const data = bundled ? profile : o.parameters.profile;
        assert.deepEqual(data,profile);
        o.onSuccess({configured:true,profile:data,endpoints:{server:data.server,
            pairing:'https://'+data.pairHost,jellyfin:'https://'+data.jellyfinHost,local:'http://localhost'}});
    }}};
    vm.createContext(context);
    for(const f of ['transport','updates']) vm.runInContext(fs.readFileSync('frontend/js/'+f+'.js','utf8'),context);
    context.transport.init(()=>{});
    assert.equal(context.transport.pairing('demo').origin,'https://login.test');
    assert.equal(context.transport.defaultServer(),'https://media.test');
    return context;
}
const failed=launch(true,true);
failed.updates.install(item,r=>assert(r.profileError));
assert.equal(installs,0);
assert(launch(true).transport.canUpgrade());
const {updates}=launch(false);
assert(updates.newer('1.10.0','1.9.9'));
assert(!updates.newer('1.3.2','1.3.2'));
assert(!updates.newer('1.3.1','1.3.2'));
updates.check(r=>updates.install(r,result=>assert(result.installed)));
assert.equal(installs,1);
console.log('PASS signed feed, tamper rejection, profile restore, failed write, Homebrew install request');

const native = launch(false);
const pending = [], events = [];
native.window.FastTV = {
    checkUpdate:id=>pending.push(id), profileSaved:()=>true,
    installUpdate:(version,id)=>{ assert.equal(version,item.version); pending.push(id); }
};
native.updates.check(r=>events.push(r.version));
native.updates.check(r=>events.push(r.version));
assert.equal(pending.length,1);
native.updates.android(pending[0],item);
native.updates.install(item,r=>events.push(r.progress || r.installer));
native.updates.android(pending[0],{error:true});
native.updates.android(pending[1],{progress:50});
native.updates.android(pending[1],{installer:true});
assert.deepEqual(events,[item.version,item.version,50,true]);
console.log('PASS concurrent update checks, late Android callback, progress and installer');

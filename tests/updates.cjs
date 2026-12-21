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
assert.equal(opts.rejectUnauthorized,true);
assert.equal(opts.agent,false);
if (fs.existsSync('/etc/ssl/cert.pem') || fs.existsSync('/etc/ssl/certs/ca-certificates.crt')) {
    assert(typeof opts.ca === 'string' && opts.ca.includes('BEGIN CERTIFICATE'));
}
assert.equal(item.version,require('../frontend/appinfo.json').version);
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

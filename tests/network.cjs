// Isolated HTTPS fixture. Never resolve a real Home hostname or use a private CA.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');
const {spawn,execFileSync} = require('node:child_process');
const network = require('../services/network');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'fast-test-'));
const serverId = 'a'.repeat(32);
const question = network.question('media.test');
const reply = Buffer.concat([question,Buffer.from('c00c000100010000025800047f000001','hex')]);
reply.writeUInt16BE(0x8180,2);
reply.writeUInt16BE(1,6);
assert.deepEqual(network.answer(reply,question),{ip:'127.0.0.1',ttl:300});
for (const packet of [reply.subarray(0,-1),question,Buffer.alloc(500),Buffer.alloc(0)])
    assert.throws(()=>network.answer(packet,question));
assert.throws(()=>network.answer(reply,network.question('other.test')));
const p = {server:serverId,jellyfinHost:'media.test',dnsMode:'strict',dns:'https://127.0.0.1'};
for (const bad of [{dns:'http://dns.test'},{dns:'https://login:password@dns.test'},
    {jellyfinHost:'domain.test:443/path'},{ca:'-----BEGIN PRIVATE KEY-----'},{dnsMode:'bad'},{dnsMode:'udp',dns:'dns.test'},{dnsMode:'udp',dns:'256.1.1.1'}])
    assert.throws(()=>network.profileFields({...p,...bad}));
async function main() {
    const key = dir+'/key.pem', cert = dir+'/cert.pem';
    execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
        '-keyout',key,'-out',cert,'-subj','/CN=media.test','-addext','subjectAltName=DNS:media.test,IP:127.0.0.1'],{stdio:'ignore'});
    const ca = fs.readFileSync(cert,'utf8');
    const requests = [];
    const fixture = https.createServer({key:fs.readFileSync(key),cert:ca},(req,res)=>{
        requests.push(req.url);
        assert.equal(req.headers.authorization,undefined);
        if (req.url==='/System/Info/Public') {
            assert.equal(req.socket.servername,'media.test');
            assert.equal(req.headers.host,'media.test');
            return res.end(JSON.stringify({Id:serverId}));
        }
        if (req.url==='/bad') return res.end('invalid');
        assert.equal(req.url,'/dns-query');
        const parts = [];
        req.on('data',data=>parts.push(data));
        req.on('end',()=>{
            assert.deepEqual(Buffer.concat(parts),question);
            res.setHeader('content-type','application/dns-message');
            res.end(reply);
        });
    });
    await new Promise(resolve=>fixture.listen(0,'127.0.0.1',resolve));
    try {
        const script = `
            var assert=require('assert'),https=require('https'),send=https.request;
            var ca=require('fs').readFileSync(${JSON.stringify(cert)},'utf8');
            require('./services/updates').requestOptions=function(){return {ca:ca};};
            https.request=function(opts,cb){
                assert.equal(opts.hostname,'127.0.0.1');
                assert.equal(opts.rejectUnauthorized,true);
                opts.port=${fixture.address().port};
                return send.call(https,opts,cb).on('error',function(err){console.error(err.message);});
            };
            var net=require('./services/network'),p=${JSON.stringify(p)};
            p.ca=ca;
            // Enter the loop before starting timers on the original webOS runtime.
            setImmediate(function(){ net.check(p,function(error,id){
                assert.ifError(error);
                assert.equal(id,p.server);
                p.dns+='/bad';
                p.dnsMode='auto';
                net.check(p,function(e){
                    assert.equal(e,'dns');
                    p.dnsMode='udp';
                    p.dns='192.0.2.1';
                    var udp=require('dgram'), EventEmitter=require('events').EventEmitter;
                    udp.createSocket=function(){
                        var socket=new EventEmitter();
                        socket.close=function(){};
                        socket.send=function(data,start,len,port,address,cb){
                            assert.equal(port,53); assert.equal(address,p.dns);
                            var result=new Buffer('${reply.toString('hex')}','hex');
                            cb();
                            data.copy(result,0,0,2);
                            socket.emit('message',result,{address:'192.0.2.2',port:53});
                            socket.emit('message',result,{address:address,port:53});
                        };
                        return socket;
                    };
                    net.check(p,function(err,id){assert.ifError(err);assert.equal(id,p.server);});
                });
            }); });`;
        const child = spawn(process.env.WEBOS_NODE || process.execPath,['-e',script],{stdio:'inherit'});
        const code = await new Promise(resolve=>child.on('close',resolve));
        assert.equal(code,0,JSON.stringify(requests));
        assert.deepEqual(requests,['/dns-query','/System/Info/Public','/bad','/System/Info/Public']);
        console.log('PASS isolated UDP and DNS over HTTPS, TLS, Host, malformed reply and strict connection probe');
    } finally { fixture.close(); }
}
main().finally(()=>fs.rmSync(dir,{recursive:true,force:true})).catch(e=>{console.error(e);process.exitCode=1;});

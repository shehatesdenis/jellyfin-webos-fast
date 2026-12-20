// SPDX-License-Identifier: MPL-2.0
// Usage: node tools/sign-updates.js /path/to/private-key /path/to/public-artifacts
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const [key,dir] = process.argv.slice(2);
const version = require('../frontend/appinfo.json').version;
function asset(name) {
    const data = fs.readFileSync(path.join(dir,name));
    return {version,sha256:crypto.createHash('sha256').update(data).digest('hex')};
}
const payload = JSON.stringify({
    webos:asset('org.jellyfin.webos.fast_'+version+'_all.ipk'),
    android:asset('Jellyfin-Fast-Android-TV-'+version+'.apk')
});
const signature = crypto.sign('sha256',Buffer.from(payload),fs.readFileSync(key)).toString('base64');
const envelope = JSON.stringify({payload,signature},null,2)+'\n';
require('../services/updates').decode(envelope);
fs.writeFileSync('updates.json',envelope);

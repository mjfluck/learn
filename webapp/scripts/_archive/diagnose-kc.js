const https = require('https');

const COOKIE = require('./config/115-video-map.js').COOKIE;
if (!COOKIE) { console.error('❌ Cookie为空'); process.exit(1); }

function api(url, method = 'GET', body = null) {
    return new Promise((resolve, reject) => {
        const u = new URL(url);
        const opt = {
            hostname: u.hostname, port: u.port || 443,
            path: u.pathname + u.search, method,
            headers: { 'Cookie': COOKIE, 'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json', 'Referer': 'https://115.com/' }
        };
        if (body) { opt.headers['Content-Type'] = 'application/x-www-form-urlencoded'; opt.headers['Content-Length'] = Buffer.byteLength(body); }
        const r = https.request(opt, res => { let d = ''; res.on('data', c => d += c); res.on('end', () => { try { resolve(JSON.parse(d)); } catch { resolve({ raw: d }); } }); });
        r.on('error', reject); r.setTimeout(15000, () => { r.destroy(); reject(new Error('timeout')); });
        if (body) r.write(body); r.end();
    });
}

async function main() {
    // 1. 获取kc文件夹中第一个mp4文件的完整字段
    console.log('📂 kc文件夹文件详情：');
    const r = await api('https://webapi.115.com/files?cid=3420184620002442516&offset=0&limit=10&show_dir=1&type=4&order=file_name&asc=1');
    const mp4 = (r.data || []).filter(d => d.fid && d.n && d.n.endsWith('.mp4'));
    if (mp4.length > 0) {
        console.log('第一个mp4文件完整字段:');
        // 打印所有字段但不展开很大很长的
        const item = mp4[0];
        for (const [k, v] of Object.entries(item)) {
            const vs = typeof v === 'string' ? (v.length > 100 ? v.substring(0, 100) + '...' : v) : JSON.stringify(v);
            console.log(`   ${k}: ${vs}`);
        }
        console.log(`\n文件名: ${item.n}`);
        console.log(`fid: ${item.fid}`);
        console.log(`pick_code(pc): ${item.pc || '无'}`);
        
        // 2. 测试pick_code播放
        if (item.pc) {
            console.log(`\n🔗 测试 v.115.com/${item.pc}:`);
            try {
                const r2 = await api(`https://v.115.com/${item.pc}`);
                console.log(`   响应:`, JSON.stringify(r2).substring(0, 300));
            } catch(e) { console.log(`   ❌ ${e.message}`); }
        }
        
        // 3. 尝试直接用v.115.com请求（可能是302跳转到实际视频地址）
        console.log(`\n🔗 测试 v.115.com/${item.fid}:`);
        try {
            const u = new URL(`https://v.115.com/${item.fid}`);
            const opt = {
                hostname: u.hostname, port: 443, path: u.pathname, method: 'GET',
                headers: { 'Cookie': COOKIE, 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://115.com/' }
            };
            console.log(`   请求头: Cookie前30=${COOKIE.substring(0, 30)}...`);
            const r = https.request(opt, res => {
                console.log(`   状态码: ${res.statusCode}`);
                console.log(`   响应头 Location: ${res.headers.location || '无'}`);
                console.log(`   响应头 Content-Type: ${res.headers['content-type'] || '无'}`);
                let d = '';
                res.on('data', c => { d += c; if (d.length > 2000) res.destroy(); });
                res.on('end', () => console.log(`   响应体(前500): ${d.substring(0, 500)}`));
            });
            r.on('error', e => console.log(`   ❌ ${e.message}`));
            r.end();
        } catch(e) { console.log(`   ❌ ${e.message}`); }
    } else {
        console.log('kc文件夹中没有找到mp4文件');
    }
}

main().catch(e => console.error(e));

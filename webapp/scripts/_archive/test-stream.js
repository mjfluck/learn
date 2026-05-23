// 测试直接从115流式传输视频
const https = require('https');
const http = require('http');
const COOKIE = require('./config/115-video-map.js').COOKIE;

async function testEndpoint(url, method = 'GET', body = null) {
    return new Promise((resolve) => {
        const u = new URL(url);
        const options = {
            hostname: u.hostname, port: u.port || 443,
            path: u.pathname + u.search, method,
            headers: {
                'Cookie': COOKIE,
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Accept': '*/*',
                'Referer': 'https://115.com/',
                'Range': 'bytes=0-99999'
            }
        };
        if (body) {
            options.headers['Content-Type'] = 'application/x-www-form-urlencoded';
            options.headers['Content-Length'] = Buffer.byteLength(body);
        }
        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', chunk => { data += chunk; if (data.length > 2000) req.destroy(); });
            res.on('end', () => {
                console.log(`\n📍 ${method} ${url}`);
                console.log(`   状态码: ${res.statusCode}`);
                console.log(`   Content-Type: ${res.headers['content-type'] || '无'}`);
                console.log(`   Content-Length: ${res.headers['content-length'] || '无'}`);
                console.log(`   Content-Range: ${res.headers['content-range'] || '无'}`);
                console.log(`   Location: ${res.headers['location'] || '无'}`);
                if (res.headers['set-cookie']) console.log(`   Set-Cookie: ${res.headers['set-cookie'].join('; ').substring(0, 100)}`);
                if (res.statusCode === 200 || res.statusCode === 206) {
                    console.log(`   ✅ 成功！可接收文件内容 (前100字节): ${data.substring(0, 100)}`);
                    resolve(true);
                } else if (res.statusCode === 302 || res.statusCode === 301) {
                    resolve({ redirect: res.headers['location'] });
                } else {
                    console.log(`   ❌ 失败, 响应: ${data.substring(0, 200)}`);
                    resolve(false);
                }
            });
        });
        req.on('error', e => { console.log(`   ❌ 错误: ${e.message}`); resolve(false); });
        req.setTimeout(10000, () => { req.destroy(); resolve(false); });
        if (body) req.write(body);
        req.end();
    });
}

async function main() {
    const fid = '3420197064863121174';
    const pc = 'dhmks6fhfqdxqx5hw';
    
    console.log('测试各种方式从115流式传输视频...\n');
    
    // 1. v.115.com/pickcode (已经测试过返回302)
    let result = await testEndpoint(`https://v.115.com/${pc}`, 'GET');
    
    // 如果返回302，跟踪重定向
    if (result && result.redirect) {
        console.log(`\n🔄 跟踪重定向: ${result.redirect}`);
        const redirectUrl = result.redirect;
        
        if (redirectUrl.startsWith('http')) {
            const u = new URL(redirectUrl);
            const mod = u.protocol === 'https:' ? https : http;
            const opts = {
                hostname: u.hostname, port: u.port || 443,
                path: u.pathname + u.search, method: 'GET',
                headers: {
                    'Cookie': COOKIE,
                    'User-Agent': 'Mozilla/5.0',
                    'Range': 'bytes=0-99999'
                }
            };
            await new Promise(resolve => {
                const r = mod.request(opts, res => {
                    let d = '';
                    res.on('data', c => { d += c; if (d.length > 2000) r.destroy(); });
                    res.on('end', () => {
                        console.log(`   状态码: ${res.statusCode}`);
                        console.log(`   Content-Type: ${res.headers['content-type'] || '无'}`);
                        console.log(`   Content-Length: ${res.headers['content-length'] || '无'}`);
                        console.log(`   Content-Range: ${res.headers['content-range'] || '无'}`);
                        console.log(`   响应(前200): ${d.substring(0, 200)}`);
                        resolve();
                    });
                });
                r.on('error', e => console.log(`   ❌ ${e.message}`));
                r.end();
            });
        }
    }
    
    // 2. 尝试files端点的不同方式
    console.log('\n--- 尝试更多端点 ---');
    await testEndpoint(`https://webapi.115.com/files/download?fid=${fid}&pick_code=${pc}`, 'GET');
    
    // 3. GET方式的getdownloadurl
    await testEndpoint(`https://webapi.115.com/files/getdownloadurl?fid=${fid}&pick_code=${pc}`, 'GET');
    
    // 4. 文件直接访问
    await testEndpoint(`https://webapi.115.com/files?fid=${fid}`, 'GET');
    
    console.log('\n✅ 诊断完成');
}

main().catch(e => console.error(e));

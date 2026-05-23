// 最终测试 - 用各种方式下载115文件
const https = require('https');
const http = require('http');
const COOKIE = require('./config/115-video-map.js').COOKIE;

function request(url, method = 'GET', body = null, followRedirect = false) {
    return new Promise((resolve) => {
        const u = new URL(url);
        const isHttps = u.protocol === 'https:';
        const mod = isHttps ? https : http;
        const options = {
            hostname: u.hostname, port: u.port || (isHttps ? 443 : 80),
            path: u.pathname + u.search, method,
            headers: {
                'Cookie': COOKIE,
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Accept': '*/*',
                'Referer': 'https://115.com/',
            }
        };
        if (body) {
            options.headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
            options.headers['Content-Length'] = Buffer.byteLength(body);
        }
        
        // 用于视频流，添加Range头
        if (method === 'GET' && !followRedirect) {
            options.headers['Range'] = 'bytes=0-99999';
        }

        const req = mod.request(options, (res) => {
            let data = '';
            res.on('data', chunk => { data += chunk; if (data.length > 3000) req.destroy(); });
            res.on('end', () => {
                const location = res.headers['location'];
                
                if (followRedirect && (res.statusCode === 302 || res.statusCode === 301) && location) {
                    console.log(`   跟踪: ${url} -> ${location}`);
                    request(location, 'GET', null, false).then(resolve);
                    return;
                }
                
                resolve({
                    status: res.statusCode,
                    type: res.headers['content-type'] || '',
                    length: res.headers['content-length'] || '',
                    range: res.headers['content-range'] || '',
                    location: location,
                    data: data.substring(0, 500)
                });
            });
        });
        req.on('error', e => resolve({ status: 0, error: e.message }));
        req.setTimeout(15000, () => { req.destroy(); resolve({ status: 0, error: 'timeout' }); });
        if (body) req.write(body);
        req.end();
    });
}

async function main() {
    const fid = '3420197064863121174';
    const pc = 'dhmks6fhfqdxqx5hw';
    const sha = '3BCD18E3C5E07BA75FACDBA25BE2302741D2B847';
    
    const tests = [
        // 直接访问v.115.com
        { n: 'v.115.com pick_code', m: 'GET', u: `https://v.115.com/${pc}` },
        // 跟随重定向后的v.115.com
        { n: 'v.115.com pick_code (follow)', m: 'GET', u: `https://v.115.com/${pc}`, f: true },
        // proapi GET
        { n: 'proapi GET chrome/down', m: 'GET', u: `https://proapi.115.com/app/chrome/down?fid=${fid}` },
        // proapi POST
        { n: 'proapi POST chrome/down', m: 'POST', u: 'https://proapi.115.com/app/chrome/down', b: `fid=${fid}` },
        // webapi download with pick_code and user_id
        { n: 'webapi GET download', m: 'GET', u: `https://webapi.115.com/files/download?pick_code=${pc}` },
        // webapi user download
        { n: 'webapi user download', m: 'GET', u: `https://webapi.115.com/u/340884705/download?pick_code=${pc}` },
        // 115.com direct video player
        { n: '115.com video player', m: 'GET', u: `https://115.com/?ct=file&ac=video&fid=${fid}` },
        // 增加sign参数的下载
        { n: 'webapi sign download', m: 'GET', u: `https://webapi.115.com/files/download?pick_code=${pc}&user_id=340884705` },
        // 携帯版
        { n: 'm.115.com video', m: 'GET', u: `https://m.115.com/video/${pc}` },
    ];

    for (const t of tests) {
        console.log(`\n🔄 ${t.n}`);
        const r = await request(t.u, t.m, t.b, t.f || false);
        if (r.status === 206) {
            console.log(`   ✅ 成功! 状态: 206, Type: ${r.type}, Range: ${r.range}`);
            console.log(`   前100字节: ${r.data.substring(0, 100)}`);
        } else if (r.status === 200) {
            console.log(`   ✅ 成功! 状态: 200, Type: ${r.type || '二进制数据'}, Length: ${r.length}`);
            if ((r.type || '').includes('video') || (r.type || '').includes('octet') || (r.type || '').includes('mp4')) {
                console.log(`   ✅ 这是视频流数据!`);
            }
            if (r.data.length > 0 && !r.type.includes('html')) {
                console.log(`   数据(前100): ${r.data.substring(0, 100)}`);
            }
        } else if (r.location) {
            console.log(`   302 -> ${r.location}`);
        } else {
            console.log(`   ❌ 状态: ${r.status}, 响应: ${r.data.substring(0, 200)}`);
        }
        if (r.error) console.log(`   ❌ 错误: ${r.error}`);
    }
    
    console.log('\n✅ 测试完成');
}

main().catch(e => console.error(e));

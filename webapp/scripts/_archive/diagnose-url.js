const https = require('https');
const fs = require('fs');
const path = require('path');

const COOKIE = require('./config/115-video-map.js').COOKIE;
if (!COOKIE) { console.error('❌ Cookie为空'); process.exit(1); }

function apiRequest(url, method = 'GET', body = null, extraHeaders = {}) {
    return new Promise((resolve, reject) => {
        const u = new URL(url);
        const options = {
            hostname: u.hostname, port: u.port || 443,
            path: u.pathname + u.search, method,
            headers: {
                'Cookie': COOKIE,
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Accept': 'application/json, text/plain, */*',
                'Referer': 'https://115.com/',
                ...extraHeaders
            }
        };
        if (body) {
            options.headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
            options.headers['Content-Length'] = Buffer.byteLength(body);
        }
        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try { resolve(JSON.parse(data)); }
                catch { resolve({ raw: data, statusCode: res.statusCode, headers: res.headers }); }
            });
        });
        req.on('error', reject);
        req.setTimeout(15000, () => { req.destroy(); reject(new Error('timeout')); });
        if (body) req.write(body);
        req.end();
    });
}

async function main() {
    // 从kc文件夹获取第一个mp4文件
    const r = await apiRequest('https://webapi.115.com/files?cid=3420184620002442516&offset=0&limit=50&show_dir=1&type=4&order=file_name&asc=1');
    const files = (r.data || []).filter(d => d.fid && d.n && d.n.endsWith('.mp4'));
    
    if (files.length === 0) {
        console.log('❌ 在kc文件夹中未找到mp4文件');
        return;
    }
    
    const testFile = files[0];
    console.log('测试文件:', testFile.n);
    console.log('fid:', testFile.fid);
    console.log('pick_code:', testFile.pc);
    console.log('sha:', testFile.sha);
    console.log('');

    // 尝试各种API获取播放URL
    const tests = [
        // 1. proapi down (不是download!)
        { name: 'proapi /app/chrome/down', url: 'https://proapi.115.com/app/chrome/down', body: `fid=${testFile.fid}` },
        // 2. proapi files/download
        { name: 'proapi /files/download', url: 'https://proapi.115.com/files/download', body: `fid=${testFile.fid}&pick_code=${testFile.pc}` },
        // 3. webapi getdownloadurl with pickcode
        { name: 'webapi /files/getdownloadurl', url: 'https://webapi.115.com/files/getdownloadurl', body: `pick_code=${testFile.pc}` },
        // 4. webapi video play url
        { name: 'webapi /video/play/url', url: `https://webapi.115.com/video/play/url?fid=${testFile.fid}`, body: null },
        // 5. webapi video/{pickcode}
        { name: 'webapi /video/' + testFile.pc, url: `https://webapi.115.com/video/${testFile.pc}`, body: null },
        // 6. webapi files/video_play
        { name: 'webapi /files/video_play', url: 'https://webapi.115.com/files/video_play', body: `fid=${testFile.fid}&pick_code=${testFile.pc}` },
        // 7. proapi with sha1
        { name: 'proapi /chrome/down with sha', url: 'https://proapi.115.com/app/chrome/down', body: `fid=${testFile.fid}&sha=${testFile.sha || ''}` },
        // 8. 115.com api
        { name: '115.com /api/video', url: `https://115.com/api/video?fid=${testFile.fid}`, body: null },
    ];

    for (const test of tests) {
        console.log(`\n🔄 ${test.name}`);
        try {
            const result = await apiRequest(test.url, test.body ? 'POST' : 'GET', test.body);
            const str = JSON.stringify(result);
            if (str.length > 500) {
                console.log(`   响应(前500): ${str.substring(0, 500)}`);
            } else {
                console.log(`   响应: ${str}`);
            }
            
            // 如果有url字段，特别标记
            if (result.url) console.log(`   ✅ 发现url字段! ${String(result.url).substring(0, 150)}`);
            if (result.data?.url) console.log(`   ✅ 发现data.url字段! ${String(result.data.url).substring(0, 150)}`);
        } catch (e) {
            console.log(`   ❌ 失败: ${e.message}`);
        }
    }
    
    // 额外：测试直接用pick_code获取文件
    console.log(`\n\n🔄 尝试：直接访问v.115.com (获取重定向URL)`);
    try {
        const u = new URL(`https://v.115.com/`);
        const options = {
            hostname: u.hostname, port: 443, path: `/${testFile.pc}`, method: 'GET',
            headers: {
                'Cookie': COOKIE,
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Accept': '*/*',
                'Referer': 'https://115.com/',
            }
        };
        const req = https.request(options, (res) => {
            console.log(`   状态码: ${res.statusCode}`);
            console.log(`   Location: ${res.headers.location || '无'}`);
            console.log(`   Content-Type: ${res.headers['content-type'] || '无'}`);
            let d = '';
            res.on('data', chunk => { d += chunk; if (d.length > 1000) res.destroy(); });
            res.on('end', () => console.log(`   响应(前500): ${d.substring(0, 500)}`));
        });
        req.on('error', e => console.log(`   ❌ 错误: ${e.message}`));
        req.end();
    } catch(e) { console.log(`   ❌ ${e.message}`); }
}

main().catch(e => console.error('脚本出错:', e));

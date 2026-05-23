/**
 * 115网盘诊断工具 - 检查文件夹结构和API响应
 * 运行: node diagnose-115.js
 */
const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');

const COOKIE_PATH = path.join(__dirname, 'config', '115-video-map.js');
const configModule = require(COOKIE_PATH);
const COOKIE = configModule.COOKIE;

if (!COOKIE) {
    console.error('❌ Cookie为空！请先在家长控制台保存Cookie');
    process.exit(1);
}

console.log('='.repeat(70));
console.log('🔍 115网盘诊断工具');
console.log('='.repeat(70));

// API请求工具
function apiRequest(url, method = 'GET', body = null) {
    return new Promise((resolve, reject) => {
        const parsedUrl = new URL(url);
        const options = {
            hostname: parsedUrl.hostname,
            port: parsedUrl.port || 443,
            path: parsedUrl.pathname + parsedUrl.search,
            method: method,
            headers: {
                'Cookie': COOKIE,
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Accept': 'application/json, text/plain, */*',
                'Referer': 'https://115.com/',
            }
        };
        if (body) {
            options.headers['Content-Type'] = 'application/x-www-form-urlencoded';
            options.headers['Content-Length'] = Buffer.byteLength(body);
        }
        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try { resolve(JSON.parse(data)); }
                catch { resolve({ raw: data }); }
            });
        });
        req.on('error', reject);
        req.setTimeout(30000, () => { req.destroy(); reject(new Error('超时')); });
        if (body) req.write(body);
        req.end();
    });
}

async function main() {
    // 1. 获取根目录
    console.log('\n📂 步骤1: 获取根目录文件夹列表');
    const rootResult = await apiRequest('https://webapi.115.com/files?cid=0&offset=0&limit=200&show_dir=1');
    
    if (!rootResult.state) {
        console.error('❌ API返回错误:', JSON.stringify(rootResult).substring(0, 300));
        process.exit(1);
    }
    
    const items = rootResult.data || [];
    console.log(`   根目录共有 ${items.length} 个项目:`);
    items.forEach((item, i) => {
        console.log(`   [${i}] name="${item.n}" cid=${item.cid || '-'} fid=${item.fid || '-'} is_file=${!!item.fid}`);
    });

    // 2. 递归扫描所有文件夹，查找所有mp4文件
    console.log('\n📂 步骤2: 递归扫描所有文件夹中的mp4文件');
    
    let allMp4Files = [];
    
    async function scanFolder(cid, depth = 0) {
        const prefix = '  '.repeat(depth);
        const result = await apiRequest(`https://webapi.115.com/files?cid=${cid}&offset=0&limit=500&show_dir=1&type=4&order=file_name&asc=1`);
        
        if (!result || !result.data) {
            console.log(`${prefix}❌ 无法读取文件夹 cid=${cid}`);
            return;
        }
        
        const subFolders = [];
        for (const item of result.data) {
            if (item.cid && !item.fid) {
                subFolders.push({ cid: item.cid, name: item.n });
            }
            if (item.fid && item.n && item.n.endsWith('.mp4')) {
                allMp4Files.push({
                    fid: item.fid,
                    name: item.n,
                    size: item.size,
                    time: item.t
                });
            }
        }
        
        if (subFolders.length > 0) {
            console.log(`${prefix}📁 ${result.data[0] ? (result.data.find(d => d.cid && !d.fid)?.n || '子文件夹') : ''} (${subFolders.length}个子文件夹, ${result.data.filter(d => d.fid).length}个文件)`);
            for (const folder of subFolders) {
                console.log(`${prefix}  📂 进入: ${folder.name} (cid=${folder.cid})`);
                await scanFolder(folder.cid, depth + 1);
            }
        } else if (result.data.some(d => d.fid && d.n && d.n.endsWith('.mp4'))) {
            const mp4Count = result.data.filter(d => d.fid && d.n && d.n.endsWith('.mp4')).length;
            console.log(`${prefix}🎬 找到 ${mp4Count} 个mp4文件`);
        }
    }
    
    // 扫描根目录下每个文件夹
    for (const item of items) {
        if (item.cid && !item.fid) {
            console.log(`\n   📂 扫描: ${item.n} (cid=${item.cid})`);
            await scanFolder(item.cid, 1);
        }
    }
    
    console.log(`\n📊 总计在115中找到 ${allMp4Files.length} 个mp4文件`);

    // 3. 列出前30个文件名
    console.log('\n📋 步骤3: 前30个视频文件:');
    allMp4Files.slice(0, 30).forEach((f, i) => {
        console.log(`   [${i+1}] ${f.name}`);
    });
    if (allMp4Files.length > 30) {
        console.log(`   ... 还有 ${allMp4Files.length - 30} 个文件`);
    }

    // 4. 测试获取一个视频的直链 - 尝试更多API
    if (allMp4Files.length > 0) {
        console.log('\n🔗 步骤4: 测试获取视频播放URL (多种方法)');
        
        const testFile = allMp4Files.find(f => f.name.includes('.mp4') && !f.name.includes('gbox'));
        const testFileSafe = testFile || allMp4Files[Math.floor(allMp4Files.length / 2)];
        console.log(`   测试文件: ${testFileSafe.name} (fid=${testFileSafe.fid})`);
        
        const methods = [
            { name: 'proapi /chrome/download', url: 'https://proapi.115.com/app/chrome/download', body: `fid=${testFileSafe.fid}` },
            { name: 'webapi /files/getdownloadurl', url: 'https://webapi.115.com/files/getdownloadurl', body: `fid=${testFileSafe.fid}` },
            { name: 'webapi /files/getvod', url: 'https://webapi.115.com/files/getvod', body: `fid=${testFileSafe.fid}` },
            { name: 'webapi /video/get', url: `https://webapi.115.com/video/get?fid=${testFileSafe.fid}`, body: null },
            { name: 'webapi /files/get_vod_info', url: `https://webapi.115.com/files/get_vod_info?fid=${testFileSafe.fid}`, body: null },
            { name: 'webapi /files/download', url: 'https://webapi.115.com/files/download', body: `fid=${testFileSafe.fid}` },
            { name: 'webapi /files/get_video_info', url: `https://webapi.115.com/files/get_video_info?fid=${testFileSafe.fid}`, body: null },
            { name: 'webapi /files/get_m3u8_info', url: `https://webapi.115.com/files/get_m3u8_info?fid=${testFileSafe.fid}`, body: null },
        ];
        
        for (const method of methods) {
            console.log(`\n   🔄 尝试: ${method.name}`);
            try {
                const result = await apiRequest(method.url, method.body ? 'POST' : 'GET', method.body);
                const resultStr = JSON.stringify(result);
                console.log(`   响应码: state=${result.state}, 截取: ${resultStr.substring(0, 400)}`);
                
                // 如果成功，提取URL
                if (result.state === true) {
                    let foundUrl = null;
                    if (result.url) foundUrl = result.url;
                    else if (result.data?.url) foundUrl = result.data.url;
                    else if (result.data?.video_url) foundUrl = result.data.video_url;
                    else if (result.play_url) foundUrl = result.play_url;
                    else if (result.data?.play_url) foundUrl = result.data.play_url;
                    
                    if (foundUrl) {
                        console.log(`   ✅ 找到播放URL! (前100字符): ${foundUrl.substring(0, 100)}`);
                    } else {
                        console.log(`   ⚠️ state=true 但未找到URL字段`);
                    }
                }
            } catch (e) {
                console.log(`   ❌ 请求失败: ${e.message}`);
            }
        }
        
        // 尝试用pick_code方式
        console.log(`\n   🔄 尝试: 通过文件详情获取pick_code`);
        try {
            const detailResult = await apiRequest(
                `https://webapi.115.com/files/get_info?fid=${testFileSafe.fid}`,
                'GET', null
            );
            console.log(`   文件详情:`, JSON.stringify(detailResult).substring(0, 400));
        } catch (e) {
            console.log(`   ❌ 请求失败: ${e.message}`);
        }
    }

    // 5. 检查本地视频文件名匹配
    console.log('\n🔗 步骤5: 本地文件与115文件匹配情况');
    
    const LOCAL_FOLDERS = [
        { dir: 'KC-jichujuxing', name: '语法' },
        { dir: 'KC-huiben', name: '绘本' },
        { dir: 'KC-ziranpindu', name: '自然拼读' },
    ];
    
    const rootDir = path.join(__dirname, '..');
    let localFiles = {};
    for (const folder of LOCAL_FOLDERS) {
        const folderPath = path.join(rootDir, folder.dir);
        if (fs.existsSync(folderPath)) {
            const items = fs.readdirSync(folderPath, { withFileTypes: true });
            items.forEach(item => {
                if (item.isFile() && item.name.endsWith('.mp4')) {
                    const nameWithoutExt = item.name.replace(/\.mp4$/i, '');
                    localFiles[nameWithoutExt] = folder.name;
                }
            });
        }
    }
    console.log(`   本地视频数: ${Object.keys(localFiles).length}`);
    
    // 创建115文件名集合
    const cloudNames = new Set(allMp4Files.map(f => f.name.replace(/\.mp4$/i, '')));
    
    let matched = 0;
    let unmatched = [];
    for (const [localName, course] of Object.entries(localFiles)) {
        if (cloudNames.has(localName)) {
            matched++;
        } else {
            unmatched.push({ name: localName, course });
        }
    }
    console.log(`   已匹配: ${matched}`);
    console.log(`   未匹配: ${unmatched.length}`);
    if (unmatched.length > 0) {
        console.log(`\n   前20个未匹配的本地文件:`);
        unmatched.slice(0, 20).forEach((f, i) => {
            console.log(`   [${i+1}] [${f.course}] ${f.name}`);
        });
    }
    
    console.log('\n' + '='.repeat(70));
    console.log('诊断完成!');
}

main().catch(e => console.error('脚本出错:', e.message));

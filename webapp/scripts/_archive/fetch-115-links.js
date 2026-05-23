/**
 * 115网盘批量获取视频直链工具
 * 
 * 用法：
 *   1. 先确保 webapp/config/115-video-map.js 中有你的Cookie
 *   2. 运行：node fetch-115-links.js
 *   3. 脚本会自动扫描115网盘文件夹，获取所有视频直链
 *   4. 自动更新到 webapp/config/115-video-map.js
 */

const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');

// ============================================
// 配置
// ============================================
const COOKIE_PATH = path.join(__dirname, 'config', '115-video-map.js');

// 本地课程目录映射（用于匹配115中的文件夹）
const LOCAL_FOLDERS = [
    { dir: 'KC-jichujuxing', name: '基础句型', keywords: ['基础句型', '语法', 'KC'] },
    { dir: 'KC-huiben', name: '绘本', keywords: ['绘本', 'huiben', 'picturebook'] },
    { dir: 'KC-ziranpindu', name: '自然拼读', keywords: ['自然拼读', '拼读', 'phonics', 'ziranpindu'] },
];

// ============================================
// HTTP 请求工具
// ============================================

function apiRequest(url, method = 'GET', cookie, body = null) {
    return new Promise((resolve, reject) => {
        const parsedUrl = new URL(url);
        const options = {
            hostname: parsedUrl.hostname,
            port: parsedUrl.port || 443,
            path: parsedUrl.pathname + parsedUrl.search,
            method: method,
            headers: {
                'Cookie': cookie,
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Accept': 'application/json, text/plain, */*',
                'Referer': 'https://115.com/',
            }
        };

        if (body) {
            options.headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
            options.headers['Content-Length'] = Buffer.byteLength(body);
        }

        const httpModule = parsedUrl.protocol === 'https:' ? https : http;

        const req = httpModule.request(options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try {
                    resolve(JSON.parse(data));
                } catch {
                    resolve({ raw: data, statusCode: res.statusCode });
                }
            });
        });

        req.on('error', reject);
        req.setTimeout(15000, () => { req.destroy(); reject(new Error('超时')); });
        
        if (body) req.write(body);
        req.end();
    });
}

// ============================================
// 115 API 封装
// ============================================

// 获取根目录下的所有文件夹
async function getRootFolders(cookie) {
    const url = 'https://webapi.115.com/files?cid=0&offset=0&limit=200&show_dir=1';
    const rawResult = await apiRequest(url, 'GET', cookie);
    
    if (rawResult.state !== true) {
        console.error('❌ 获取根目录失败:', rawResult);
        return [];
    }
    
    // 标准化数据格式，兼容不同的API返回格式
    return (rawResult.data || []).map(item => ({
        cid: item.cid || item.fid,
        name: item.n || item.name || item.file_name,
        fid: item.fid,
        is_file: item.is_file || false
    }));
}

// 获取文件夹内容
async function getFolderFiles(cookie, cid, offset = 0, limit = 200) {
    const url = `https://webapi.115.com/files?cid=${cid}&offset=${offset}&limit=${limit}&show_dir=1&type=4&order=file_name&asc=1`;
    const rawResult = await apiRequest(url, 'GET', cookie);
    if (rawResult.state !== true) {
        console.error(`❌ 获取文件夹 ${cid} 失败:`, rawResult.msg || '未知错误');
        return null;
    }
    // 标准化数据格式
    const rawData = rawResult.data || [];
    const normalizedData = rawData.map(item => ({
        fid: item.fid,
        cid: item.cid,
        name: item.n || item.name || item.file_name,
        size: item.size,
        time: item.t,
        ptime: item.tp,
        is_file: !!item.fid,
        is_folder: !!item.cid && !item.fid
    }));
    return { ...rawResult, data: normalizedData };
}

// 获取所有文件和子文件夹（递归）
async function getAllFilesRecursive(cookie, cid, depth = 0) {
    const prefix = '  '.repeat(depth);
    const data = await getFolderFiles(cookie, cid);
    if (!data || !data.data) return { files: [], folders: [] };

    let allFiles = [];
    let allFolders = [];

    for (const item of data.data) {
        if (item.fid) {
            // 是文件
            const itemName = item.n || item.name || item.file_name;
            if (itemName && itemName.endsWith('.mp4')) {
                allFiles.push({
                    fid: item.fid,
                    name: itemName,
                    size: item.size,
                    time: item.ptime || item.time || item.t,
                });
            }
        } else if (item.cid) {
            // 是文件夹
            const folderName = item.n || item.name || item.file_name;
            const folderInfo = {
                cid: item.cid,
                name: folderName,
                files: [],
                folders: []
            };
            
            console.log(`${prefix}📂 进入文件夹: ${folderName}`);
            
            // 递归获取子文件夹内容
            const subResult = await getAllFilesRecursive(cookie, item.cid, depth + 1);
            folderInfo.files = subResult.files;
            folderInfo.folders = subResult.folders;
            
            allFolders.push(folderInfo);
            
            subResult.files.forEach(f => allFiles.push(f));
            subResult.folders.forEach(f => allFolders.push(f));
        }
    }

    return { files: allFiles, folders: allFolders };
}

// 获取视频播放URL（使用proapi.115.com获取直链）
async function getVideoPlayUrl(cookie, fid) {
    try {
        // 方法1: 使用 proapi.115.com 的 getdownurl 接口
        const url = 'https://proapi.115.com/app/chrome/download';
        const body = `fid=${fid}`;
        
        const result = await apiRequest(url, 'POST', cookie, body);
        
        // 检查不同的响应格式
        if (result && result.url) {
            console.log(`   [DEBUG] getdownurl结果:`, JSON.stringify(result).substring(0, 200));
            return result.url;
        } else if (result && result.data) {
            // 尝试从data中获取url
            if (typeof result.data === 'string') {
                return result.data;
            } else if (result.data.url) {
                return result.data.url;
            } else if (Array.isArray(result.data) && result.data.length > 0) {
                return result.data[0].url || result.data[0];
            }
        } else if (result && result.files && result.files.length > 0) {
            // 从files数组获取
            const file = result.files[0];
            return file.download_url || file.url || null;
        }
        
        // 方法2: 使用webapi.115.com/files/getdownloadurl
        console.log('   [DEBUG] getdownurl失败，尝试备用方法...');
        const url2 = 'https://webapi.115.com/files/getdownloadurl';
        const body2 = `fid=${fid}`;
        
        const result2 = await apiRequest(url2, 'POST', cookie, body2);
        
        if (result2 && result2.data && result2.data.url) {
            return result2.data.url;
        } else if (result2 && result2.url) {
            return result2.url;
        }
        
        // 都失败了，记录错误并返回null
        console.error(`   [ERROR] 无法获取fid ${fid} 的播放URL`);
        console.error(`   [ERROR] API响应:`, JSON.stringify(result).substring(0, 300));
        return null;
        
    } catch (error) {
        console.error(`   [ERROR] 获取fid ${fid} URL时出错:`, error.message);
        return null;
    }
}

// ============================================
// 本地课程文件扫描
// ============================================

function scanLocalFiles() {
    const rootDir = path.join(__dirname, '..');
    const allLocalFiles = {};
    
    for (const folder of LOCAL_FOLDERS) {
        const folderPath = path.join(rootDir, folder.dir);
        if (!fs.existsSync(folderPath)) continue;
        
        const items = fs.readdirSync(folderPath, { withFileTypes: true });
        for (const item of items) {
            if (item.isFile() && item.name.endsWith('.mp4')) {
                const nameWithoutExt = item.name.replace(/\.mp4$/i, '');
                allLocalFiles[nameWithoutExt] = {
                    fileName: nameWithoutExt,
                    fileNameFull: item.name,
                    courseName: folder.name
                };
            }
        }
    }
    
    return allLocalFiles;
}

// ============================================
// 主流程
// ============================================

async function main() {
    console.log('='.repeat(60));
    console.log('  🚀 115网盘视频直链批量获取工具');
    console.log('='.repeat(60));
    console.log();

    // 1. 读取Cookie
    const configModule = require(COOKIE_PATH);
    const { COOKIE, VIDEO_MAP } = configModule;
    
    if (!COOKIE) {
        console.error('❌ 错误：Cookie为空！');
        console.log('   请先在 115-config.html 页面中填写Cookie');
        console.log('   或直接编辑 webapp/config/115-video-map.js 文件');
        process.exit(1);
    }
    
    console.log('✅ Cookie已加载');
    console.log();

    // 2. 扫描本地课程文件
    console.log('📦 扫描本地课程文件...');
    const localFiles = scanLocalFiles();
    console.log(`   本地共 ${Object.keys(localFiles).length} 个视频文件`);
    console.log();

    // 3. 获取115根目录
    console.log('📂 获取115网盘根目录...');
    const rootFolders = await getRootFolders(COOKIE);
    if (rootFolders.length === 0) {
        console.error('❌ 无法获取115网盘内容，请检查Cookie是否有效');
        process.exit(1);
    }
    
    console.log(`   根目录下有 ${rootFolders.length} 个文件夹/文件`);
    rootFolders.forEach(f => console.log(`   - ${f.name || '未知'} (${f.fid ? '文件' : '文件夹'})`));
    
    // 4. 查找匹配的课程文件夹
    console.log('\n🔍 查找课程文件夹...');
    let matchedCids = [];
    
    for (const folder of rootFolders) {
        if (!folder.cid) continue;
        const folderName = folder.name.toLowerCase();
        
        for (const local of LOCAL_FOLDERS) {
            const matched = local.keywords.some(kw => folderName.includes(kw.toLowerCase()));
            if (matched) {
                matchedCids.push({ cid: folder.cid, name: folder.name, course: local.name });
                console.log(`   ✅ 匹配: ${folder.name} → ${local.name}`);
                break;
            }
        }
    }
    
    if (matchedCids.length === 0) {
        console.log('⚠️  未自动匹配到课程文件夹');
        console.log('   请手动指定课程文件夹的CID');
        console.log('   你可以从上面的列表中看到文件夹名称');
        
        // 让用户选择
        console.log('\n   可用的文件夹:');
        rootFolders.forEach((f, i) => {
            if (f.cid) console.log(`   [${i}] ${f.name} (cid: ${f.cid})`);
            else if (f.fid) console.log(`   [${i}] ${f.name} (文件, fid: ${f.fid})`);
        });
        
        // 无法自动匹配时，尝试搜索
        console.log('\n🔄 尝试递归扫描全部网盘文件...');
        matchedCids = rootFolders.filter(f => f.cid).map(f => ({
            cid: f.cid, name: f.name, course: f.name
        }));
    }
    
    // 5. 递归扫描每个匹配文件夹获取所有视频
    console.log('\n📥 扫描课程文件夹中的视频...');
    let all115Videos = [];
    
    for (const match of matchedCids) {
        console.log(`\n📂 ${match.name} (${match.course}):`);
        
        const result = await getAllFilesRecursive(COOKIE, match.cid);
        
        console.log(`   找到 ${result.files.length} 个视频文件`);
        
        result.files.forEach(f => {
            all115Videos.push({
                ...f,
                course: match.course,
                sourceFolder: match.name
            });
        });
    }
    
    console.log(`\n📊 总共在115中找到 ${all115Videos.length} 个视频文件`);
    console.log();

    // 6. 匹配本地文件名
    console.log('🔗 匹配本地课程...');
    const matchedVideos = [];
    const unmatched115 = [];

    for (const video of all115Videos) {
        const nameWithoutExt = video.name.replace(/\.mp4$/i, '');
        
        if (localFiles[nameWithoutExt]) {
            matchedVideos.push({
                localName: nameWithoutExt,
                localFile: localFiles[nameWithoutExt],
                video115: video
            });
        } else {
            // 尝试模糊匹配（去掉特殊字符、空格等）
            const normalizedName = nameWithoutExt.replace(/[\s　·•\-—–\[\]（）()？?！!，,。.]/g, '');
            let fuzzyMatch = null;
            
            for (const [localName, info] of Object.entries(localFiles)) {
                const normalizedLocal = localName.replace(/[\s　·•\-—–\[\]（）()？?！!，,。.]/g, '');
                if (normalizedLocal === normalizedName || 
                    normalizedLocal.includes(normalizedName) || 
                    normalizedName.includes(normalizedLocal)) {
                    fuzzyMatch = info;
                    break;
                }
            }
            
            if (fuzzyMatch) {
                matchedVideos.push({
                    localName: fuzzyMatch.fileName,
                    localFile: fuzzyMatch,
                    video115: video,
                    fuzzy: true
                });
            } else {
                unmatched115.push(video);
            }
        }
    }

    console.log(`   ✅ 已匹配: ${matchedVideos.length}`);
    console.log(`   ⚠️  未匹配: ${unmatched115.length}`);
    console.log();

    // 7. 获取视频直链（并行获取，控制并发数）
    console.log('🌐 获取视频直链（这个步骤需要一些时间）...');
    
    const CONCURRENCY = 5; // 并发数
    let completed = 0;
    let successCount = 0;
    
    async function getPlayUrlsBatch(videos) {
        const results = [];
        
        for (let i = 0; i < videos.length; i += CONCURRENCY) {
            const batch = videos.slice(i, i + CONCURRENCY);
            const batchResults = await Promise.allSettled(
                batch.map(v => getVideoPlayUrl(COOKIE, v.video115.fid))
            );
            
            batchResults.forEach((result, idx) => {
                const video = batch[idx];
                completed++;
                
                if (result.status === 'fulfilled' && result.value) {
                    video.playUrl = result.value;
                    successCount++;
                    process.stdout.write(`\r   ✅ [${completed}/${videos.length}] ${video.localName}`);
                } else {
                    video.playUrl = null;
                    process.stdout.write(`\r   ⚠️ [${completed}/${videos.length}] ${video.localName} (获取失败)`);
                }
            });
            
            // 短暂延迟避免请求过快
            await new Promise(r => setTimeout(r, 500));
        }
        
        process.stdout.write('\n');
        return results;
    }
    
    await getPlayUrlsBatch(matchedVideos);
    
    console.log(`\n   成功获取 ${successCount}/${matchedVideos.length} 个直链`);
    console.log();

    // 8. 生成配置文件
    console.log('📝 生成配置文件...');
    
    let configContent = fs.readFileSync(COOKIE_PATH, 'utf8');
    
    // 生成新的VIDEO_MAP
    const newMapEntries = [];
    const usedLocalNames = new Set();
    
    for (const video of matchedVideos) {
        if (video.playUrl) {
            usedLocalNames.add(video.localName);
            newMapEntries.push(`    "${video.localName}": "${video.playUrl}"`);
        }
    }
    
    // 保留未匹配到的本地文件（留空）
    for (const [localName] of Object.entries(localFiles)) {
        if (!usedLocalNames.has(localName)) {
            newMapEntries.push(`    "${localName}": ""`);
        }
    }
    
    // 添加115中有但本地没有的视频
    for (const video of unmatched115) {
        const nameWithoutExt = video.name.replace(/\.mp4$/i, '');
        newMapEntries.push(`    "${nameWithoutExt}": ""  // (115中未匹配)`);
    }
    
    const newMap = 'const VIDEO_MAP = {\n' + newMapEntries.join(',\n') + '\n};';
    const mapRegex = /const VIDEO_MAP\s*=\s*\{[\s\S]*?\};/;
    
    if (mapRegex.test(configContent)) {
        configContent = configContent.replace(mapRegex, newMap);
        fs.writeFileSync(COOKIE_PATH, configContent, 'utf8');
        console.log(`   ✅ 已更新 ${newMapEntries.length} 条视频映射`);
    } else {
        console.error('   ❌ 无法找到 VIDEO_MAP 位置');
    }
    
    // 9. 输出统计
    console.log('\n' + '='.repeat(60));
    console.log('   📊 完成统计');
    console.log('='.repeat(60));
    console.log(`   本地视频总数: ${Object.keys(localFiles).length}`);
    console.log(`   115中找到视频: ${all115Videos.length}`);
    console.log(`   已匹配并获取直链: ${successCount}`);
    console.log(`   未匹配到115的视频: ${Object.keys(localFiles).length - matchedVideos.length}`);
    console.log(`   115中未匹配的视频: ${unmatched115.length}`);
    console.log();
    
    if (successCount > 0) {
        console.log('✅ 配置已更新！请重启服务器生效。');
    }
    if (successCount < matchedVideos.length) {
        console.log('⚠️  部分视频获取直链失败，可能是Cookie过期或文件不在线');
    }
    console.log();
}

main().catch(err => {
    console.error('\n❌ 脚本出错:', err.message);
    process.exit(1);
});

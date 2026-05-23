const fs = require('fs');
const path = require('path');

// 扫描所有课程文件夹中的mp4文件
const ROOT_DIR = 'C:\\Users\\macao\\Desktop\\webapp'; // 绝对路径

const COURSE_FOLDERS = [
    'KC-jichujuxing',   // 基础句型
    'KC-huiben',        // 绘本
    'KC-ziranpindu'     // 自然拼读
];

console.log(`📦 扫描课程文件...\nROOT: ${ROOT_DIR}\n`);

// 收集所有视频文件
const allVideos = {};
for (const folder of COURSE_FOLDERS) {
    const folderPath = path.join(ROOT_DIR, folder);
    console.log(`检查: ${folderPath}`);
    
    if (!fs.existsSync(folderPath)) {
        console.log(`   目录不存在，跳过\n`);
        continue;
    }
    
    // 读取一级子目录（直接放文件的）
    const items = fs.readdirSync(folderPath, { withFileTypes: true });
    let videoCount = 0;
    
    for (const item of items) {
        if (item.isFile() && item.name.endsWith('.mp4')) {
            videoCount++;
            const fileName = path.basename(item.name, '.mp4');
            
            if (!allVideos[fileName]) {
                allVideos[fileName] = {
                    file: path.join(folder, item.name),
                    course: {
                        'KC-jichujuxing': '语法',
                        'KC-huiben': '绘本',
                        'KC-ziranpindu': '自然拼读'
                    }[folder] || folder
                };
            }
        }
    }
    
    console.log(`   ✅ ${folder}: 找到 ${videoCount} 个视频\n`);
}

// 生成代码
let code = `// ============================================
// 115网盘视频配置 - 自动生成
// ============================================

// 【在这里填入你的115网盘Cookie】
// 获取方式：打开https://115.com登录 -> F12开发者工具 -> Network -> 任意请求 -> Headers -> cookie字段
const COOKIE = '';

// ============================================
// 115视频链接映射表
// key: 原始视频文件名 (不带.mp4后缀)
// value: 115网盘直链地址
// ============================================
const VIDEO_MAP = {
`;

for (const [fileName, info] of Object.entries(allVideos)) {
    // URL编码文件名
    const encodedName = encodeURIComponent(fileName);
    code += `    "${fileName}": "",  // ${info.course}\n`;
}

code += `};

module.exports = {
    COOKIE,
    VIDEO_MAP
};
`;

// 保存
const OUTPUT_FILE = path.join(__dirname, 'config', '115-video-map.js');
fs.writeFileSync(OUTPUT_FILE, code, 'utf8');

console.log(`✅ 共生成 ${Object.keys(allVideos).length} 个视频的映射模板`);
console.log(`📄 输出文件: ${OUTPUT_FILE}`);
console.log('\n下一步操作:');
console.log('1. 将每个视频的 115直链 填入对应位置');
console.log('2. 格式: "L1 I am a" : "https://webcdn.115.com/xxxxx.mp4"');
console.log('3. 或者全部留空，系统会自动使用本地文件');
console.log('4. 你可以只填一部分，没填的继续用本地视频');

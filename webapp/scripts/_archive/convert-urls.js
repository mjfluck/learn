/**
 * 115网盘视频链接转换工具
 * 
 * 使用说明：
 * 1. 将115视频的直链接填入下面 VIDEO_MAP 对象中
 * 2. 运行 node convert-urls.js 生成 courses.json 和 data.js
 * 3. 生成的文件会自动覆盖现有数据
 */

const fs = require('fs');
const path = require('path');

// ============================================
// 【在这里填写115网盘视频映射】
// key: 原始视频文件名 (不带 kecheng/ 前缀)
// value: 115网盘直链
// ============================================
const VIDEO_MAP = {
    // 示例：
    // "L1 I am a.mp4": "https://webcdn.115.com/xxxxx.mp4",
    // "L1 I have a nose.mp4": "https://webcdn.115.com/yyyyy.mp4",
};

// 如果需要全部课程都用115链接，可以这样设置开关
const USE_115_FOR_ALL = false;

// ============================================
// 下面是自动逻辑，不需要修改
// ============================================

// 读取原有的 courses.json
const COURSES_JSON_PATH = path.join(__dirname, 'data', 'courses.json');
const data = JSON.parse(fs.readFileSync(COURSES_JSON_PATH, 'utf8'));

let mappedCount = 0;
let unchangedCount = 0;

// 遍历所有课程，替换视频链接
data.forEach(course => {
    course.levels.forEach(level => {
        level.items.forEach(item => {
            const oldVideo = item.video;
            // 提取文件名
            const fileName = path.basename(oldVideo);
            
            if (VIDEO_MAP[fileName]) {
                item.video = VIDEO_MAP[fileName];
                item.source = '115';
                mappedCount++;
                console.log(`✅ ${fileName} -> 115直链`);
            } else if (USE_115_FOR_ALL) {
                // 如果开了全局开关，没有映射的使用占位符
                item.video = `[PENDING:${fileName}]`;
                item.source = '115_pending';
                unchangedCount++;
                console.log(`⏳ ${fileName} -> 待填115链接`);
            }
        });
    });
});

// 重新写入 courses.json
fs.writeFileSync(COURSES_JSON_PATH, JSON.stringify(data, null, 2), 'utf8');
console.log(`\n🎉 完成！已映射 ${mappedCount} 个课程，剩余 ${unchangedCount} 个待处理`);

// 生成 data.js 文件（简单版使用）
const lessonData = {};
data.forEach(course => {
    lessonData[course.id] = [];
    course.levels.forEach(level => {
        level.items.forEach(item => {
            lessonData[course.id].push({
                id: item.id,
                title: item.title,
                video: item.video,
                source: item.source || 'local',
                audio: item.audio
            });
        });
    });
});

const dataJsContent = `const LESSON_DATA = ${JSON.stringify(lessonData, null, 2)};`;
fs.writeFileSync(path.join(__dirname, '..', 'data.js'), dataJsContent, 'utf8');
console.log(`✅ data.js 已更新 (${Object.values(lessonData).reduce((sum, arr) => sum + arr.length, 0)} 节课)`);

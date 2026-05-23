const fs = require('fs');
const path = require('path');

const API_KEY = 'cc2573e4d589470c8fdbea2b31f5d35c.5yNt6zfi295esEYR';
const API_URL = 'https://open.bigmodel.cn/api/paas/v4/images/generations';

const IMAGE_DIR = path.join(__dirname, '..', 'kecheng', 'images');
const FLASHCARDS_PATH = path.join(__dirname, 'flashcards.json');

const DELAY_MS = 2000;
const MAX_GENERATE = 30;

function buildPrompt(english) {
    const clean = english.replace(/[?.,!]/g, '').trim();
    if (!clean.includes(' ')) {
        return `A cute colorful cartoon illustration of "${clean}", simple educational flashcard style for kids learning English, white background`;
    }
    return `A cute colorful cartoon illustration of: ${clean}. Simple educational flashcard style for kids learning English, white background, clear and easy to understand`;
}

async function generateImage(prompt) {
    const res = await fetch(API_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${API_KEY}`
        },
        body: JSON.stringify({
            model: 'cogview-3-flash',
            prompt: prompt
        })
    });

    const data = await res.json();

    if (data.data && data.data[0]?.url) {
        return data.data[0].url;
    }
    console.log('    API异常:', JSON.stringify(data).substring(0, 200));
    return null;
}

async function downloadImage(url, filePath) {
    const res = await fetch(url);
    const buffer = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(filePath, buffer);
    console.log(`    已保存`);
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
    fs.mkdirSync(IMAGE_DIR, { recursive: true });
    const flashcards = JSON.parse(fs.readFileSync(FLASHCARDS_PATH, 'utf-8'));
    const lessonIds = Object.keys(flashcards).sort((a, b) => parseInt(a) - parseInt(b));

    let totalCards = 0;
    lessonIds.forEach(lessonId => {
        const ts = flashcards[lessonId].sentencesWithTimestamps || [];
        totalCards += ts.filter(t => t.isEnglish).length;
    });

    console.log(`总计 ${totalCards} 张卡片\n`);

    let generated = 0;
    let skipped = 0;

    for (const lessonId of lessonIds) {
        const fc = flashcards[lessonId];
        const ts = fc.sentencesWithTimestamps || [];
        if (!fc.perLessonImages) fc.perLessonImages = [];

        let cardIdx = 0;
        for (let i = 0; i < ts.length; i++) {
            if (!ts[i].isEnglish) continue;

            const english = ts[i].text;
            const imgName = `img_${lessonId}_${cardIdx + 1}.png`;
            const imgPath = path.join(IMAGE_DIR, imgName);
            const imgUrl = `/kecheng/images/${imgName}`;

            while (fc.perLessonImages.length <= cardIdx) fc.perLessonImages.push('');

            if (fs.existsSync(imgPath)) {
                fc.perLessonImages[cardIdx] = imgUrl;
                skipped++;
                cardIdx++;
                continue;
            }

            const count = generated + 1;
            console.log(`[${count}/${totalCards}] L${lessonId} 卡片${cardIdx + 1}: "${english.substring(0, 40)}"`);

            if (generated >= MAX_GENERATE) {
                console.log(`\n已达 ${MAX_GENERATE} 张上限，停止。`);
                fs.writeFileSync(FLASHCARDS_PATH, JSON.stringify(flashcards, null, 2));
                console.log(`新生成: ${generated} 张 | 跳过: ${skipped} 张`);
                return;
            }

            const prompt = buildPrompt(english);
            const imgUrlRemote = await generateImage(prompt);

            if (imgUrlRemote) {
                try {
                    await downloadImage(imgUrlRemote, imgPath);
                    fc.perLessonImages[cardIdx] = imgUrl;
                    generated++;
                } catch (e) {
                    console.log(`    下载失败: ${e.message}`);
                    fc.perLessonImages[cardIdx] = '';
                }
            } else {
                fc.perLessonImages[cardIdx] = '';
            }

            cardIdx++;

            // Save after every card in case of interruption
            fs.writeFileSync(FLASHCARDS_PATH, JSON.stringify(flashcards, null, 2));

            await sleep(DELAY_MS);
        }
    }

    fs.writeFileSync(FLASHCARDS_PATH, JSON.stringify(flashcards, null, 2));

    console.log(`\n===== 完成 =====`);
    console.log(`新生成: ${generated} 张 | 跳过: ${skipped} 张`);
    console.log(`图片目录: ${IMAGE_DIR}`);
    console.log(`数据已更新: ${FLASHCARDS_PATH}`);
}

main().catch(err => {
    console.error('失败:', err.message);
    console.error(err.stack);
});
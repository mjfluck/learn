const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');

async function buildFlashcards() {
    const docxPath = 'C:\\Users\\macao\\Desktop\\webapp\\kecheng\\文稿与图片.docx';
    console.log('读取文档:', docxPath);
    
    const buffer = fs.readFileSync(docxPath);
    const zip = await JSZip.loadAsync(buffer);
    const zipFiles = zip.files;

    const docXml = await zipFiles['word/document.xml'].async('string');

    const allElems = [];
    docXml.split('</w:p>').forEach(p => {
        if (p.includes('<a:blip')) { allElems.push({ t: 'img' }); return; }
        const ts = p.match(/<w:t[^>]*>([^<]+)<\/w:t>/g) || [];
        const txt = ts.map(t => { const c = t.match(/>([^<]+)</); return c ? c[1] : ''; }).join('').trim();
        if (txt) allElems.push({ t: 'txt', c: txt });
    });

    console.log('总元素数:', allElems.length);

    // Step 1: Find ALL course markers
    const courseMarkers = [];
    for (let i = 0; i < allElems.length; i++) {
        const e = allElems[i];
        if (e.t !== 'txt') continue;
        const text = e.c;

        // Match "XX课" pattern
        let m = text.match(/^(\d{1,3})课/);
        if (m) {
            courseMarkers.push({ index: i, lessonId: parseInt(m[1], 10), isVocab: text.includes('词汇') || text.includes('发音') });
            continue;
        }

        // Match standalone numbers that look like course markers
        m = text.match(/^(\d{1,3})$/);
        if (m) {
            const nxt = allElems[i + 1]?.c || '';
            const nnxt = allElems[i + 2]?.c || '';
            const looksLikeCourse = nxt.startsWith('句型') || (nxt.includes(' /') && nxt.length > 10) || nnxt.startsWith('句型') || nnxt === '练习句：' || nnxt === '练习词：';
            if (looksLikeCourse) {
                courseMarkers.push({ index: i, lessonId: parseInt(m[1], 10), isVocab: nxt.includes('词汇') || nnxt.includes('练习词') });
            }
        }
    }

    // Deduplicate by lessonId - use LAST occurrence (more likely to be in correct order)
    const lessonToLast = {};
    courseMarkers.forEach(m => {
        lessonToLast[m.lessonId] = m;
    });
    const uniqueMarkers = Object.values(lessonToLast).sort((a, b) => a.index - b.index);

    console.log(`找到 ${uniqueMarkers.length} 个课程标记`);

    // Step 2: Extract cards for each course
    const skippedHeaders = new Set(['句型：', '练习句：', '扩展句：', '扩展词：', '练习词：', '句型']);

    const lessons = {};

    uniqueMarkers.forEach((marker, mi) => {
        const lessonId = marker.lessonId;
        const isVocab = marker.isVocab;
        const startIdx = marker.index + 1;
        const endIdx = mi < uniqueMarkers.length - 1 ? uniqueMarkers[mi + 1].index : allElems.length;

        // Check if this is really a vocabulary course (only if content items are single words)
        let actualVocab = isVocab;
        if (actualVocab) {
            // Validate: find first content item after headers
            for (let i = startIdx; i < Math.min(startIdx + 15, endIdx); i++) {
                const e = allElems[i];
                if (e.t === 'txt' && !skippedHeaders.has(e.c.trim()) && e.c.trim()) {
                    const txt = e.c.trim();
                    // If contains punctuation or spaces, it's a sentence, not a vocab word
                    if (/[.?!]/.test(txt) || (txt.match(/\s/g) || []).length > 2) {
                        actualVocab = false;
                    }
                    break;
                }
            }
        }

        const cards = [];
        let pendingImg = false;

        for (let i = startIdx; i < endIdx; i++) {
            const e = allElems[i];
            if (e.t === 'img') {
                pendingImg = true;
                continue;
            }
            if (e.t !== 'txt') continue;

            const text = e.c.trim();
            if (!text || skippedHeaders.has(text)) continue;

            // Skip sentence template lines (contain /phonetic/ and ... ellipsis)
            if (text.includes('/') && text.includes('...')) continue;

            if (actualVocab) {
                // Vocabulary: word optionally with phonetic and/or chinese
                // Type 1: "book" -> english only
                // Type 2: "tea  /ti:/" -> english + phonetic
                // Type 3: "bike  /baɪk/  自行车" -> english + phonetic + chinese
                const wordMatch = text.match(/^([A-Za-z'\u2019]+)/);
                if (!wordMatch || text.length >= 50) continue;
                const word = wordMatch[1];
                const remaining = text.substring(word.length).trim();
                // Extract phonetic from slashes
                const phoneticMatch = remaining.match(/\/[^/]+\//);
                const phonetic = phoneticMatch ? phoneticMatch[0] : '';
                // Chinese is what's left after removing phonetic
                let chinese = remaining.replace(/\/[^/]+\//, '').trim();
                // If no chinese but has phonetic, use phonetic as display text
                if (!chinese && phonetic) chinese = phonetic;
                cards.push({ english: word, chinese: chinese });
            } else {
                // Regular: English sentence
                const isEnglish = /^[A-Za-z'’"]/.test(text);
                if (isEnglish && (text.includes('.') || text.includes('?') || text.includes('!'))) {
                    cards.push({ english: text, chinese: '' });
                    pendingImg = false;
                } else if (cards.length > 0 && !isEnglish) {
                    const last = cards[cards.length - 1];
                    if (!last.chinese) {
                        last.chinese = text;
                    }
                }
            }
        }

        if (cards.length > 0) {
            lessons[lessonId] = { cards, isVocab: actualVocab };
        }
    });

    // Step 3: Build flashcards.json
    const flashcards = {};

    Object.keys(lessons).sort((a, b) => parseInt(a) - parseInt(b)).forEach(lessonId => {
        const lesson = lessons[lessonId];
        const sentences = [];
        const timestamps = [];

        lesson.cards.forEach((card, idx) => {
            sentences.push(card.english);
            sentences.push(card.chinese || '');

            const baseTime = idx * 5;
            timestamps.push({ text: card.english, startTime: baseTime, endTime: baseTime + 4, isEnglish: true });
            timestamps.push({ text: card.chinese || '', startTime: baseTime + 4, endTime: baseTime + 5, isEnglish: false });
        });

        flashcards[lessonId] = {
            sentences: sentences,
            perLessonImages: [],
            sentencesWithTimestamps: timestamps
        };
    });

    const outPath = path.join(__dirname, 'flashcards.json');
    fs.writeFileSync(outPath, JSON.stringify(flashcards, null, 2));

    // Summary
    console.log(`\n===== 结果 =====`);
    const sortedIds = Object.keys(lessons).sort((a, b) => parseInt(a) - parseInt(b));
    sortedIds.forEach(lessonId => {
        const lesson = lessons[lessonId];
        console.log(`L${lessonId}${lesson.isVocab ? ' [词汇]' : ''}: ${lesson.cards.length} 张卡片`);
    });

    // Check against courses.json
    const courses = require('./courses.json');
    let missing = courses.filter(c => !flashcards[c.id]);
    console.log(`\n总课程: ${sortedIds.length}, 缺失: ${missing.length}`);
    if (missing.length > 0) {
        console.log('缺失课程:', missing.slice(0, 10).map(c => `L${c.id}`).join(', '), missing.length > 10 ? '...' : '');
    }
}

buildFlashcards().catch(err => console.error('失败:', err));
const http = require('http');
const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const mammoth = require('mammoth');

process.env.TZ = 'Asia/Shanghai';
const JSZip = require('jszip');

const DB_PATH = path.join(__dirname, 'data', 'learning.db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new sqlite3.Database(DB_PATH, (err) => {
    if (err) {
        console.error('数据库连接失败:', err.message);
        return;
    }
    console.log('成功连接到SQLite数据库');
    initDatabase().then(() => runMigrations(db)).catch(e => {
        console.error('数据库初始化失败:', e.message);
    });
});

function initDatabase() {
    return new Promise((resolve, reject) => {
        db.serialize(() => {
            db.run(`CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                display_name TEXT,
                daily_limit INTEGER DEFAULT 1,
                round_robin_index INTEGER DEFAULT 0,
                course_enabled TEXT DEFAULT '{}',
                course_review_enabled TEXT DEFAULT '{}',
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
            )`);

            db.run(`CREATE TABLE IF NOT EXISTS completed_lessons (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id TEXT,
                lesson_id INTEGER,
                course_id TEXT DEFAULT '',
                completed_at TEXT DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id)
            )`);

            db.run(`CREATE TABLE IF NOT EXISTS review_schedules (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id TEXT,
                lesson_id INTEGER,
                course_id TEXT DEFAULT '',
                day_index INTEGER,
                original_date TEXT,
                actual_date TEXT,
                completed INTEGER DEFAULT 0,
                completed_date TEXT,
                FOREIGN KEY (user_id) REFERENCES users(id)
            )`);

            db.run(`CREATE TABLE IF NOT EXISTS study_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id TEXT,
                lesson_id INTEGER,
                course_id TEXT DEFAULT '',
                title TEXT,
                date TEXT,
                type TEXT,
                delay_days INTEGER DEFAULT 0,
                FOREIGN KEY (user_id) REFERENCES users(id)
            )`);

            db.run(`INSERT OR IGNORE INTO users (id, display_name, daily_limit, round_robin_index) VALUES ('user1', '小朋友1', 1, 0)`);
            db.run(`INSERT OR IGNORE INTO users (id, display_name, daily_limit, round_robin_index) VALUES ('user2', '小朋友2', 1, 0)`);
            db.run(`UPDATE users SET daily_limit = 1 WHERE daily_limit IS NULL`);
            db.run(`UPDATE users SET round_robin_index = 0 WHERE round_robin_index IS NULL`, (err) => {
                if (err) return reject(err);
                console.log('数据库表初始化完成');
                resolve();
            });
        });
    });
}

function getTableColumns(db, tableName) {
    return new Promise((resolve, reject) => {
        db.all(`PRAGMA table_info(${tableName})`, (err, rows) => {
            if (err) return reject(err);
            resolve(new Set(rows.map(row => row.name)));
        });
    });
}

async function ensureColumn(db, tableName, columnName, columnDef) {
    const columns = await getTableColumns(db, tableName);
    if (columns.has(columnName)) return;

    return new Promise((resolve, reject) => {
        db.run(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef}`, (err) => {
            if (err) {
                console.error(`DB migrate failed: ${tableName}.${columnName}`, err.message);
                return reject(err);
            }
            console.log(`DB migrate added column: ${tableName}.${columnName}`);
            resolve();
        });
    });
}

function getUserVersion(db) {
    return new Promise((resolve, reject) => {
        db.get('PRAGMA user_version', (err, row) => {
            if (err) return reject(err);
            resolve(row.user_version || 0);
        });
    });
}

function setUserVersion(db, version) {
    return new Promise((resolve, reject) => {
        db.run(`PRAGMA user_version = ${version}`, (err) => {
            if (err) return reject(err);
            resolve();
        });
    });
}

const migrations = [
    {
        version: 1,
        name: 'add_user_learning_stats_columns',
        up: async (db) => {
            await ensureColumn(db, 'users', 'streak', 'INTEGER DEFAULT 0');
            await ensureColumn(db, 'users', 'last_study_date', 'TEXT');
            await ensureColumn(db, 'users', 'achievements', "TEXT DEFAULT '[]'");
            await ensureColumn(db, 'users', 'total_cards_reviewed', 'INTEGER DEFAULT 0');
        }
    }
];

async function runMigrations(db) {
    const current = await getUserVersion(db);
    const pending = migrations.filter(m => m.version > current).sort((a, b) => a.version - b.version);

    for (const m of pending) {
        console.log(`DB migrate start: v${m.version} ${m.name}`);
        await m.up(db);
        await setUserVersion(db, m.version);
        console.log(`DB migrate done: v${m.version}`);
    }
}

const KECHENG_FOLDER = path.join(__dirname, '..', 'KC-jichujuxing');
const PHONICS_FOLDER = path.join(__dirname, '..', 'KC-ziranpindu');
const PICTUREBOOK_FOLDER = path.join(__dirname, '..', 'KC-huiben');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const AUDIO_BASE_DIR = path.join(PROJECT_ROOT, 'down', 'course_audio');

const COURSE_MEDIA_MAP = {};

function getCourseMediaPaths() {
    const config = getCoursesConfig();
    const map = {};
    config.courses.forEach(c => {
        if (c.mediaPath) {
            map[c.id] = path.join(__dirname, c.mediaPath);
        }
    });
    return map;
}

function scanLessonFiles() {
    const mediaPaths = getCourseMediaPaths();
    Object.keys(mediaPaths).forEach(courseId => {
        const folder = mediaPaths[courseId];
        try {
            const files = fs.readdirSync(folder);
            files.forEach(file => {
                if (file.endsWith('.mp4')) {
                    let lessonId = null;
                    if (courseId === 'grammar') {
                        const match = file.match(/^L(\d+)/);
                        if (match) lessonId = parseInt(match[1], 10);
                    } else if (courseId === 'phonics') {
                        const match = file.match(/^L(\d+)/);
                        if (match) lessonId = 200 + parseInt(match[1], 10);
                    } else if (courseId === 'picturebook') {
                        const match = file.match(/^\[(\d+)\]/);
                        if (match) lessonId = 300 + parseInt(match[1], 10);
                    }
                    if (lessonId) {
                        COURSE_MEDIA_MAP[lessonId] = { courseId, filename: file };
                    }
                }
            });
            console.log(`课程[${courseId}] 扫描到 ${files.filter(f => f.endsWith('.mp4')).length} 个文件`);
        } catch (e) {
            console.log(`课程[${courseId}] 文件夹扫描失败: ${e.message}`);
        }
    });
    console.log(`总映射课程文件数: ${Object.keys(COURSE_MEDIA_MAP).length}`);
}

scanLessonFiles();

function parseBody(req) {
    return new Promise((resolve) => {
        let body = '';
        req.on('data', (chunk) => {
            body += chunk.toString();
        });
        req.on('end', () => {
            try {
                resolve(body ? JSON.parse(body) : {});
            } catch {
                resolve({});
            }
        });
    });
}

function getCoursesConfig() {
    try {
        const configPath = path.join(__dirname, 'courses-config.json');
        return JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    } catch {
        return { courses: [] };
    }
}

function getCourseOrder() {
    const config = getCoursesConfig();
    return config.courses.sort((a, b) => a.order - b.order).map(c => c.id);
}

function getCourseById(courseId) {
    const config = getCoursesConfig();
    return config.courses.find(c => c.id === courseId) || null;
}

const ACHIEVEMENTS = [
  { id: 'first_lesson',     name: '\u7B2C\u4E00\u6B21\u5B66\u4E60',     icon: '\uD83C\uDF1F', desc: '\u5B8C\u6210\u7B2C\u4E00\u8282\u8BFE' },
  { id: 'review_master',    name: '\u590D\u4E60\u8FBE\u4EBA',       icon: '\u2B50',  desc: '\u7D2F\u8BA1\u590D\u4E6050\u5F20\u5361\u7247' },
  { id: 'review_guru',      name: '\u95EA\u5361\u5927\u5E08',       icon: '\uD83C\uDFC6',  desc: '\u7D2F\u8BA1\u590D\u4E60200\u5F20\u5361\u7247' },
  { id: 'streak_7',         name: '\u5C0F\u5B66\u9738',         icon: '\uD83E\uDD47',  desc: '\u8FDE\u7EED\u5B66\u4E607\u5929' },
  { id: 'streak_30',        name: '\u575A\u6301\u4E0D\u61C8',       icon: '\uD83D\uDD25',  desc: '\u8FDE\u7EED\u5B66\u4E6030\u5929' },
  { id: 'all_course',       name: '\u5C0F\u4E66\u866B',         icon: '\uD83D\uDCDA',  desc: '\u5B8C\u6210\u4E00\u4E2A\u8BFE\u7A0B\u6240\u6709\u8BFE\u65F6' },
  { id: 'perfect_week',     name: '\u5168\u52E4\u4E4B\u661F',       icon: '\uD83C\uDFAF',  desc: '\u4E00\u54687\u5929\u6BCF\u5929\u90FD\u6709\u5B66\u4E60\u8BB0\u5F55' },
  { id: 'all_reviews_done', name: '\u590D\u4E60\u6807\u5175',       icon: '\u2705',  desc: '\u8FDE\u7EED3\u5929\u5B8C\u6210\u6240\u6709\u5230\u671F\u590D\u4E60' },
];


function normalizeSentence(sentence) {
    return sentence.replace(/[‘’'`]/g, "'").replace(/[“”""]/g, '"').replace(/[\s.,!?;:]+/g, ' ').trim().toLowerCase();
}

function normalizeAudioFileName(fileName) {
    var name = fileName.replace(/\.mp3$/i, '');
    name = name.replace(/[‘’'`]/g, "'").replace(/[“”""]/g, '"');
    name = name.replace(/[\s.,!?;:]+/g, ' ').trim().toLowerCase();
    var stripped = name.replace(/[-\s]+\w*\d+([-\s]+\w*\d+)*$/g, '').trim();
    if (stripped && stripped.length > 2) return stripped;
    return name;
}

function isQAPattern(enSentences) {
    if (!enSentences || enSentences.length < 4 || enSentences.length % 2 !== 0) return false;
    var questionCount = 0;
    for (var i = 0; i < enSentences.length; i += 2) {
        var s = enSentences[i].trim();
        if (s.endsWith('?')) questionCount++;
    }
    var questionRatio = questionCount / (enSentences.length / 2);
    if (questionRatio >= 0.7) {
        var answerQuestionCount = 0;
        for (var j = 1; j < enSentences.length; j += 2) {
            if (enSentences[j].trim().endsWith('?')) answerQuestionCount++;
        }
        if (answerQuestionCount >= enSentences.length / 4) return false;
        return true;
    }
    var answerCount = 0;
    for (var i = 1; i < enSentences.length; i += 2) {
        var s = enSentences[i].trim().toLowerCase();
        if (s.startsWith('yes') || s.startsWith('no')) answerCount++;
    }
    return questionCount >= enSentences.length / 2 - 1 && answerCount >= enSentences.length / 2 - 1;
}

function buildCardPairs(enSentences, cnSentences, images) {
    var isQA = isQAPattern(enSentences);
    var result = [];
    if (isQA) {
        for (var i = 0; i < enSentences.length; i += 2) {
            var enPair = enSentences[i] + ' ' + enSentences[i + 1];
            var cn1 = cnSentences[i] || '';
            var cn2 = cnSentences[i + 1] || '';
            var cnPair = cn1 && cn2 ? cn1 + ' ' + cn2 : (cn1 || cn2);
            var pairIdx = Math.floor(i / 2);
            var img = images && images[pairIdx] ? images[pairIdx] : (images && images[i] ? images[i] : '');
            result.push({
                en: enPair,
                cn: cnPair,
                image: img,
                pairIndex: pairIdx,
                originalIndices: [i, i + 1],
                isQA: true
            });
        }
    } else {
        enSentences.forEach(function(en, idx) {
            result.push({
                en: en,
                cn: cnSentences[idx] || '',
                image: images && images[idx] ? images[idx] : '',
                pairIndex: idx,
                originalIndices: [idx],
                isQA: false
            });
        });
    }
    return result;
}

function wordsContain(sentenceWords, audioWords) {
    if (audioWords.length > sentenceWords.length) return false;
    for (var start = 0; start <= sentenceWords.length - audioWords.length; start++) {
        var match = true;
        for (var k = 0; k < audioWords.length; k++) {
            if (sentenceWords[start + k] !== audioWords[k]) { match = false; break; }
        }
        if (match) return true;
    }
    return false;
}

function matchAudioForSentence(sentence, courseResources) {
    const audioSources = [
        { key: 'audio_original', label: '原音 (原声)' },
        { key: 'audio_teacher', label: '老师发音 (孙老师带读)' }
    ];

    function collectMatches(text, source) {
        const results = [];
        const norm = normalizeSentence(text);
        const audio = courseResources[source.key];
        if (!audio || !audio.exists) return results;

        for (const file of audio.files) {
            const fileName = file.replace(/.mp3$/i, '');
            if (normalizeSentence(fileName) === norm) {
                results.push({
                    filePath: path.join(audio.dir, file),
                    fileName: file,
                    source: source.label
                });
                continue;
            }
            if (normalizeAudioFileName(file) === norm) {
                results.push({
                    filePath: path.join(audio.dir, file),
                    fileName: file,
                    source: source.label
                });
            }
        }

        if (results.length > 0) return results;

        var sentWords = norm.split(/\s+/);
        for (const file of audio.files) {
            const fileName = file.replace(/\.mp3$/i, '');
            var fNorm = normalizeSentence(fileName);
            var fWords = fNorm.split(/\s+/);
            if (wordsContain(sentWords, fWords) || wordsContain(fWords, sentWords)) {
                results.push({
                    filePath: path.join(audio.dir, file),
                    fileName: file,
                    source: source.label,
                    fuzzy: true
                });
                continue;
            }
            var naName = normalizeAudioFileName(file);
            var naWords = naName.split(/\s+/);
            if (wordsContain(sentWords, naWords) || wordsContain(naWords, sentWords)) {
                results.push({
                    filePath: path.join(audio.dir, file),
                    fileName: file,
                    source: source.label,
                    fuzzy: true
                });
            }
        }

        return results;
    }

    function tryMatchSource(text) {
        for (const source of audioSources) {
            var results = collectMatches(text, source);
            if (results.length > 0) return results;
        }
        return null;
    }

    var result = tryMatchSource(sentence);
    if (result) return result;

    var qaMatch = sentence.match(/^(.+?\?)\s+(?:Yes|No),?\s+.+$/i);
    if (qaMatch) {
        return tryMatchSource(qaMatch[1]);
    }

    return null;
}

const AUDIO_OVERRIDES_PATH = path.join(KECHENG_FOLDER, '_dev', 'audio_overrides.json');
let audioOverridesCache = null;
let audioOverridesCacheTime = 0;

function loadAudioOverrides() {
    var now = Date.now();
    if (audioOverridesCache !== null && (now - audioOverridesCacheTime) < 10000) return audioOverridesCache;
    try {
        if (fs.existsSync(AUDIO_OVERRIDES_PATH)) {
            audioOverridesCache = JSON.parse(fs.readFileSync(AUDIO_OVERRIDES_PATH, 'utf-8'));
        } else {
            audioOverridesCache = {};
        }
    } catch (e) {
        audioOverridesCache = {};
    }
    audioOverridesCacheTime = now;
    return audioOverridesCache;
}

function getAudioMatchForCard(lessonId, cardIndex, sentence, courseResources) {
    var overrides = loadAudioOverrides();
    var lessonKey = String(parseInt(lessonId, 10));
    var ov = overrides[lessonKey] && overrides[lessonKey].cards ? overrides[lessonKey].cards[String(cardIndex)] : null;
    if (ov) {
        var srcKey = ov.audioSource || 'audio_original';
        var srcLabel = srcKey === 'audio_teacher' ? '老师发音 (孙老师带读)' : '原音 (原声)';
        var audioObj = courseResources[srcKey];

        if (ov.audioFiles && Array.isArray(ov.audioFiles) && audioObj && audioObj.exists) {
            var results = [];
            for (var i = 0; i < ov.audioFiles.length; i++) {
                var f = ov.audioFiles[i];
                if (audioObj.files.indexOf(f) !== -1) {
                    results.push({
                        filePath: path.join(audioObj.dir, f),
                        fileName: f,
                        source: srcLabel,
                        override: true
                    });
                }
            }
            if (results.length > 0) return results;
        }

        if (ov.audioFile && audioObj && audioObj.exists && audioObj.files.indexOf(ov.audioFile) !== -1) {
            return [{
                filePath: path.join(audioObj.dir, ov.audioFile),
                fileName: ov.audioFile,
                source: srcLabel,
                override: true
            }];
        }
    }
    return matchAudioForSentence(sentence, courseResources);
}

let reviewCardsCache = null;

function loadCoursesContent() {
    const contentPath = path.join(KECHENG_FOLDER, '_dev', 'courses_content.json');
    try {
        return JSON.parse(fs.readFileSync(contentPath, 'utf-8'));
    } catch {
        return null;
    }
}

function loadCourseMapping() {
    const mappingPath = path.join(KECHENG_FOLDER, '_dev', 'course_mapping.json');
    try {
        return JSON.parse(fs.readFileSync(mappingPath, 'utf-8'));
    } catch {
        return null;
    }
}

function buildReviewCardsData() {
    if (reviewCardsCache) return reviewCardsCache;
    const contentData = loadCoursesContent();
    const mappingData = loadCourseMapping();
    if (!contentData) return null;

    const mappingByLessonId = {};
    if (mappingData && mappingData.courses) {
        mappingData.courses.forEach(course => {
            mappingByLessonId[parseInt(course.id, 10)] = course;
        });
    }

    const result = {};
    contentData.lessons.forEach(lesson => {
        const lid = parseInt(lesson.id, 10);
        const lessonType = lesson.type || 'sentence_pattern';
        let enSentences, cnSentences;
        if (lessonType === 'vocab_pronunciation') {
            enSentences = (lesson.vocab_words || []).concat(lesson.vocab_extensions || []);
            cnSentences = [];
        } else {
            enSentences = (lesson.practice_en || []).concat(lesson.extension_en || []);
            cnSentences = (lesson.practice_cn || []).concat(lesson.extension_cn || []);
            if ((!enSentences || enSentences.length === 0) && lesson.vocab_words && lesson.vocab_words.length > 0) {
                var vw = lesson.vocab_words || [];
                var ve = lesson.vocab_extensions || [];
                var allVocab = vw.concat(ve);
                var extractedEn = [];
                var extractedCn = [];
                for (var vi = 0; vi < allVocab.length; vi += 2) {
                    extractedEn.push(allVocab[vi]);
                    if (vi + 1 < allVocab.length) extractedCn.push(allVocab[vi + 1]);
                }
                enSentences = extractedEn;
                cnSentences = extractedCn;
            }
        }

        const images = lesson.images || [];
        const mapping = mappingByLessonId[lid];
        const resources = mapping ? mapping.resources : null;

        const pairedCards = buildCardPairs(enSentences, cnSentences, images);

        const cards = pairedCards.map(function(pair, cardIdx) {
            const card = {
                en: pair.en,
                cn: pair.cn,
                image: pair.image ? '/kecheng/images/' + path.basename(pair.image) : '',
                lessonId: lid,
                isQA: pair.isQA,
                pairIndex: pair.pairIndex,
                originalIndices: pair.originalIndices
            };
            if (resources) {
                const matchResult = getAudioMatchForCard(lid, cardIdx, pair.en, resources);
                if (matchResult && matchResult.length > 0) {
                    card.audio = {
                        source: matchResult[0].source,
                        files: matchResult.map(function(r) { return r.fileName; }),
                        paths: matchResult.map(function(r) { return r.filePath; })
                    };
                    card.audioFilePath = matchResult[0].filePath;
                    card.audioFileName = matchResult[0].fileName;
                    card.audioSource = matchResult[0].source;
                }
            }
            return card;
        });

        result[lid] = {
            name: lesson.title || ('L' + lid),
            type: lessonType,
            cards: cards,
            mapping: mapping ? { video: mapping.resources && mapping.resources.video } : null
        };
    });

    reviewCardsCache = result;
    return result;
}

function generateOfflineReviewHTML(jsonData) {
    var templatePath = path.join(__dirname, 'offline-review-template.html');
    var template = fs.readFileSync(templatePath, 'utf-8');
    var encoded = Buffer.from(jsonData, 'utf-8').toString('base64');
    return template.replace('__JSON_DATA_PLACEHOLDER__', encoded);
}

async function handleApiRequest(req, res) {
    const urlParts = req.url.split('/');
    const action = (urlParts[2] || '').split('?')[0];
    
    console.log(`API请求: ${req.method} ${req.url} -> action=${action}`);

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
    }

    try {
        switch (action) {
            case 'getUserData': {
                const { userId } = await parseBody(req);
                const userData = await getUserData(userId);
                res.writeHead(200);
                res.end(JSON.stringify({ success: true, data: userData }));
                break;
            }
            case 'getVideoUrl': {
                const { lessonId, courseId } = await parseBody(req);
                if (COURSE_MEDIA_MAP[lessonId]) {
                    const info = COURSE_MEDIA_MAP[lessonId];
                    const mediaPaths = getCourseMediaPaths();
                    const courseFolder = mediaPaths[info.courseId];
                    if (courseFolder) {
                        const filePath = path.join(courseFolder, info.filename);
                        if (fs.existsSync(filePath)) {
                            const ext = path.extname(info.filename).toLowerCase();
                            const contentTypes = { '.mp4': 'video/mp4', '.webm': 'video/webm', '.ogg': 'video/ogg' };
                            const contentType = contentTypes[ext] || 'video/mp4';
                            const stat = fs.statSync(filePath);
                            const range = req.headers.range;
                            if (range) {
                                const parts = range.replace(/bytes=/, '').split('-');
                                const start = parseInt(parts[0], 10);
                                const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
                                const chunkSize = (end - start) + 1;
                                res.writeHead(206, {
                                    'Content-Type': contentType,
                                    'Content-Range': 'bytes ' + start + '-' + end + '/' + stat.size,
                                    'Content-Length': chunkSize,
                                    'Accept-Ranges': 'bytes',
                                    'Cache-Control': 'no-cache'
                                });
                                const stream = fs.createReadStream(filePath, { start, end });
                                stream.pipe(res);
                            } else {
                                res.writeHead(200, {
                                    'Content-Type': contentType,
                                    'Content-Length': stat.size,
                                    'Accept-Ranges': 'bytes',
                                    'Cache-Control': 'no-cache'
                                });
                                const stream = fs.createReadStream(filePath);
                                stream.pipe(res);
                            }
                            return;
                        }
                    }
                }
                res.writeHead(404);
                res.end(JSON.stringify({ success: false, message: '视频文件未找到' }));
                break;
            }
            case 'markLessonCompleted': {
                const { userId, lessonId, lessonName, courseId, today } = await parseBody(req);
                await markLessonCompleted(userId, lessonId, lessonName, courseId || '', today);
                res.writeHead(200);
                res.end(JSON.stringify({ success: true }));
                break;
            }
            case 'markReviewCompleted': {
                const { userId, lessonId, lessonName, courseId, today, dayIndex } = await parseBody(req);
                await markReviewCompleted(userId, lessonId, lessonName, courseId || '', today, dayIndex);
                res.writeHead(200);
                res.end(JSON.stringify({ success: true }));
                break;
            }
            case 'updateUserSettings': {
                const { userId, displayName, dailyLimit, roundRobinIndex, courseEnabled, courseReviewEnabled } = await parseBody(req);
                await updateUserSettings(userId, displayName, dailyLimit, roundRobinIndex, courseEnabled, courseReviewEnabled);
                res.writeHead(200);
                res.end(JSON.stringify({ success: true }));
                break;
            }
            case 'getUserSettings': {
                const { userId } = await parseBody(req);
                const settings = await getUserSettings(userId);
                res.writeHead(200);
                res.end(JSON.stringify({ success: true, data: settings }));
                break;
            }
            case 'getAllUsers': {
                const users = await getAllUsers();
                res.writeHead(200);
                res.end(JSON.stringify({ success: true, data: users }));
                break;
            }
            case 'addUser': {
                const { displayName, dailyLimit } = await parseBody(req);
                await addUser(displayName, dailyLimit);
                res.writeHead(200);
                res.end(JSON.stringify({ success: true }));
                break;
            }
            case 'importCourses': {
                const importData = await parseBody(req);
                const result = await importCourses(importData);
                res.writeHead(200);
                res.end(JSON.stringify(result));
                break;
            }
            case 'exportCourses': {
                const result = await exportCourses();
                res.writeHead(200);
                res.end(JSON.stringify(result));
                break;
            }
            case 'importDocx': {
                const result = await importDocxFile(req);
                res.writeHead(200);
                res.end(JSON.stringify(result));
                break;
            }
            case 'deleteUser': {
                const { userId } = await parseBody(req);
                await deleteUser(userId);
                res.writeHead(200);
                res.end(JSON.stringify({ success: true }));
                break;
            }
            case 'resetProgress': {
                const { userId } = await parseBody(req);
                await resetUserProgress(userId);
                res.writeHead(200);
                res.end(JSON.stringify({ success: true }));
                break;
            }
            case 'advanceRoundRobin': {
                const { userId } = await parseBody(req);
                const result = await advanceRoundRobin(userId);
                res.writeHead(200);
                res.end(JSON.stringify({ success: true, data: result }));
                break;
            }
            case 'getCoursesConfig': {
                const config = getCoursesConfig();
                res.writeHead(200);
                res.end(JSON.stringify({ success: true, data: config }));
                break;
            }
            case 'getAchievements': {
                const { userId } = await parseBody(req);
                const userAchievements = await getUserAchievements(userId);
                res.writeHead(200);
                res.end(JSON.stringify({ success: true, data: { achievements: ACHIEVEMENTS, earned: userAchievements } }));
                break;
            }
            case 'serveAudio': {
                const { path: audioRelPath } = await parseBody(req);
                if (!audioRelPath) {
                    res.writeHead(400);
                    res.end(JSON.stringify({ success: false, message: '缺少 path 参数' }));
                    break;
                }
                const safePath = audioRelPath.replace(/\.\.\//g, '').replace(/\.\.\\/g, '');
                const fullPath = path.join(AUDIO_BASE_DIR, safePath.replace(/^down\/course_audio\//i, '').replace(/^down\\course_audio\\/i, ''));
                if (!fs.existsSync(fullPath)) {
                    res.writeHead(404);
                    res.end(JSON.stringify({ success: false, message: '音频文件未找到', path: fullPath }));
                    break;
                }
                const stat = fs.statSync(fullPath);
                res.writeHead(200, {
                    'Content-Type': 'audio/mpeg',
                    'Content-Length': stat.size,
                    'Accept-Ranges': 'bytes',
                    'Cache-Control': 'no-cache'
                });
                var stream = fs.createReadStream(fullPath);
                stream.on('error', function(err) {
                    console.error('音频流读取失败:', fullPath, err.message);
                });
                stream.pipe(res);
                return;
            }
            case 'getReviewCardAudio': {
                const { lessonId, sentence } = await parseBody(req);
                if (!lessonId || !sentence) {
                    res.writeHead(400);
                    res.end(JSON.stringify({ success: false, message: '缺少 lessonId 或 sentence' }));
                    break;
                }
                const mappingData = loadCourseMapping();
                if (!mappingData) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, message: '无法加载 course_mapping.json' }));
                    break;
                }
                const course = mappingData.courses.find(c => parseInt(c.id, 10) === parseInt(lessonId, 10));
                if (!course || !course.resources) {
                    res.writeHead(404);
                    res.end(JSON.stringify({ success: false, message: '课程音频资源未找到' }));
                    break;
                }
                const matchResult = matchAudioForSentence(sentence, course.resources);
                if (matchResult && matchResult.length > 0) {
                    res.writeHead(200);
                    res.end(JSON.stringify({
                        success: true,
                        data: {
                            source: matchResult[0].source,
                            files: matchResult.map(function(r) { return r.fileName; }),
                            paths: matchResult.map(function(r) { return r.filePath; })
                        }
                    }));
                } else {
                    res.writeHead(404);
                    res.end(JSON.stringify({ success: false, message: "未匹配到音频文件" }));
                }
                break;
            }
            case 'getReviewCards': {
                const data = buildReviewCardsData();
                if (!data) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, message: '无法加载课程内容数据' }));
                    break;
                }
                res.writeHead(200);
                res.end(JSON.stringify({ success: true, data: data }));
                break;
            }
            case 'listImages': {
                const imagesDir = path.join(KECHENG_FOLDER, 'images');
                if (!fs.existsSync(imagesDir)) {
                    res.writeHead(404);
                    res.end(JSON.stringify({ success: false, message: 'images 目录未找到' }));
                    break;
                }
                const files = fs.readdirSync(imagesDir).filter(function(f) {
                    return /\.(png|jpg|jpeg|gif|webp|svg)$/i.test(f);
                }).sort();
                res.writeHead(200);
                res.end(JSON.stringify({ success: true, data: { count: files.length, files: files } }));
                break;
            }
            case 'clearReviewCardsCache': {
                reviewCardsCache = null;
                res.writeHead(200);
                res.end(JSON.stringify({ success: true, message: '缓存已清除' }));
                break;
            }
            case 'getCourseAudioFiles': {
                const { lessonId } = await parseBody(req);
                const mappingData = loadCourseMapping();
                const lid = parseInt(lessonId, 10);
                const course = mappingData && mappingData.courses ? mappingData.courses.find(function(c) { return parseInt(c.id, 10) === lid; }) : null;
                if (!course || !course.resources) {
                    res.writeHead(404);
                    res.end(JSON.stringify({ success: false, message: '课程音频资源未找到' }));
                    break;
                }
                const result = {};
                ['audio_original', 'audio_teacher'].forEach(function(src) {
                    var audio = course.resources[src];
                    if (audio && audio.exists && audio.files) {
                        result[src] = {
                            label: src === 'audio_teacher' ? '老师发音 (孙老师带读)' : '原音 (原声)',
                            files: audio.files.slice().sort(),
                            _dir: audio.dir || ''
                        };
                    }
                });
                var overrides = loadAudioOverrides();
                var lessonsOverrides = overrides[String(lid)] || {};
                result._overrides = lessonsOverrides.cards || {};
                res.writeHead(200);
                res.end(JSON.stringify({ success: true, data: result }));
                break;
            }
            case 'setAudioOverride': {
                const { lessonId, cardIndex, audioFile, audioFiles, audioSource } = await parseBody(req);
                var overrides = loadAudioOverrides();
                var lessonKey = String(parseInt(lessonId, 10));
                if (!overrides[lessonKey]) overrides[lessonKey] = { cards: {} };
                if (audioFiles && Array.isArray(audioFiles)) {
                    overrides[lessonKey].cards[String(cardIndex)] = { audioFiles: audioFiles, audioSource: audioSource || 'audio_original' };
                } else if (audioFile) {
                    overrides[lessonKey].cards[String(cardIndex)] = { audioFile: audioFile, audioSource: audioSource || 'audio_original' };
                } else {
                    delete overrides[lessonKey].cards[String(cardIndex)];
                    if (Object.keys(overrides[lessonKey].cards).length === 0) delete overrides[lessonKey];
                }
                try {
                    fs.mkdirSync(path.dirname(AUDIO_OVERRIDES_PATH), { recursive: true });
                    fs.writeFileSync(AUDIO_OVERRIDES_PATH, JSON.stringify(overrides, null, 2));
                } catch (e) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, message: '写入音频覆盖文件失败: ' + e.message }));
                    break;
                }
                audioOverridesCache = overrides;
                audioOverridesCacheTime = Date.now();
                reviewCardsCache = null;
                res.writeHead(200);
                res.end(JSON.stringify({ success: true, message: '音频覆盖已更新', lessonId: lessonKey, cardIndex: cardIndex }));
                break;
            }
            case 'checkDataQuality': {
                const contentData = loadCoursesContent();
                const mappingData = loadCourseMapping();
                const mappingById = {};
                if (mappingData && mappingData.courses) {
                    mappingData.courses.forEach(function(c) { mappingById[parseInt(c.id, 10)] = c; });
                }

                var knownWords = ['i', 'am', 'a', 'an', 'the', 'is', 'are', 'he', 'she', 'it', 'we', 'they',
                    'you', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'not', 'no', 'yes',
                    'student', 'teacher', 'doctor', 'nurse', 'cook', 'boy', 'girl', 'man', 'woman',
                    'pilot', 'driver', 'worker', 'writer', 'singer', 'farmer', 'painter', 'waiter',
                    'scientist', 'dentist', 'barber', 'police', 'officer', 'football', 'player',
                    'policeman', 'fireman', 'postman', 'soldier', 'sailor', 'fisherman', 'engineer',
                    'cat', 'dog', 'bird', 'fish', 'bag', 'book', 'pen', 'pencil', 'ruler',
                    'apple', 'banana', 'orange', 'pear', 'grape', 'watermelon',
                    'red', 'blue', 'green', 'yellow', 'white', 'black', 'brown', 'pink',
                    'big', 'small', 'long', 'short', 'tall', 'new', 'old', 'fast', 'slow',
                    'hot', 'cold', 'happy', 'sad', 'good', 'bad', 'beautiful', 'ugly',
                    'like', 'love', 'have', 'has', 'eat', 'drink', 'read', 'write', 'run',
                    'walk', 'jump', 'swim', 'sing', 'dance', 'play', 'sleep', 'sit', 'stand',
                    'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
                    'what', 'where', 'when', 'why', 'how', 'who', 'which', 'this', 'that',
                    'these', 'those', 'there', 'here', 'please', 'thank', 'hello', 'hi',
                    'goodbye', 'bye', 'yes', 'no', 'ok', 'okay', 'sure', 'sorry',
                    'name', 'age', 'color', 'colour', 'number', 'time', 'day', 'today',
                    'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
                    'january', 'february', 'march', 'april', 'june', 'july', 'august',
                    'september', 'october', 'november', 'december', 'spring', 'summer',
                    'autumn', 'winter', 'year', 'month', 'week', 'morning', 'afternoon',
                    'evening', 'night', 'noon', 'midnight', 'o clock',
                    'school', 'home', 'park', 'shop', 'store', 'zoo', 'hospital', 'library',
                    'kitchen', 'bedroom', 'bathroom', 'living', 'room', 'garden', 'classroom',
                    'nice', 'kind', 'clever', 'brave', 'strong', 'weak', 'tall', 'short',
                    'pretty', 'handsome', 'lovely', 'cute', 'funny', 'smart', 'quiet',
                    'open', 'close', 'turn', 'put', 'take', 'give', 'get', 'make', 'let',
                    'look', 'see', 'watch', 'listen', 'hear', 'speak', 'talk', 'tell', 'say',
                    'come', 'go', 'arrive', 'leave', 'begin', 'start', 'finish', 'stop',
                    'think', 'know', 'believe', 'want', 'need', 'can', 'could', 'will', 'would',
                    'shall', 'should', 'may', 'might', 'must', 'isn\'t', 'aren\'t', 'don\'t',
                    'doesn\'t', 'didn\'t', 'won\'t', 'wouldn\'t', 'can\'t', 'couldn\'t',
                    'i\'m', 'you\'re', 'he\'s', 'she\'s', 'it\'s', 'we\'re', 'they\'re',
                    'i\'ll', 'you\'ll', 'he\'ll', 'she\'ll', 'it\'ll', 'we\'ll', 'they\'ll',
                    'i\'d', 'you\'d', 'he\'d', 'she\'d', 'we\'d', 'they\'d',
                    'i\'ve', 'you\'ve', 'we\'ve', 'they\'ve', 'o\'clock', 'mom', 'dad',
                    'mother', 'father', 'brother', 'sister', 'friend', 'family', 'grandma',
                    'grandpa', 'grandfather', 'grandmother', 'uncle', 'aunt', 'cousin',
                    'some', 'any', 'many', 'much', 'a lot', 'lots', 'little', 'few',
                    'up', 'down', 'in', 'on', 'at', 'under', 'behind', 'beside', 'between',
                    'above', 'below', 'over', 'near', 'next', 'to', 'from', 'for', 'with',
                    'without', 'by', 'about', 'around', 'along', 'across', 'through',
                    'because', 'so', 'if', 'but', 'and', 'or', 'than', 'as', 'very', 'too',
                    'also', 'only', 'just', 'always', 'usually', 'sometimes', 'never',
                    'often', 'seldom', 'already', 'yet', 'still', 'even', 'all', 'every',
                    'each', 'both', 'either', 'neither', 'other', 'another', 'such', 'own',
                    'first', 'second', 'third', 'last', 'next', 'same', 'different',
                    'cook', 'ate', 'mango', 'water', 'milk', 'juice', 'tea', 'coffee',
                    'rice', 'bread', 'cake', 'egg', 'meat', 'fish', 'chicken', 'beef',
                    'noodle', 'dumpling', 'soup', 'salad', 'pizza', 'hamburger', 'french',
                    'fries', 'sandwich', 'fruit', 'vegetable', 'potato', 'tomato', 'carrot',
                    'grape', 'strawberry', 'cherry', 'peach', 'lemon', 'lime', 'corn',
                    'zebra', 'giraffe', 'elephant', 'monkey', 'panda', 'bear', 'lion', 'tiger',
                    'rabbit', 'mouse', 'horse', 'cow', 'pig', 'sheep', 'duck', 'chick',
                    'hen', 'rooster', 'goat', 'frog', 'turtle', 'snake', 'crocodile',
                    'ant', 'bee', 'butterfly', 'dragon', 'fly', 'plane', 'ship', 'bus',
                    'train', 'bike', 'bicycle', 'car', 'truck', 'boat', 'taxi', 'subway',
                    'hat', 'cap', 'shirt', 'coat', 'jacket', 'shoe', 'sock', 'dress',
                    'skirt', 'pant', 'short', 'tie', 'belt', 'watch', 'glove', 'scarf',
                    'clothes', 'clean', 'dirty', 'wash', 'brush', 'comb', 'tooth', 'hair',
                    'head', 'face', 'eye', 'ear', 'nose', 'mouth', 'hand', 'arm', 'leg',
                    'foot', 'feet', 'finger', 'toe', 'back', 'shoulder', 'knee', 'toe',
                    'help', 'love', 'hope', 'wish', 'dream', 'try', 'learn', 'teach',
                    'study', 'work', 'meet', 'call', 'visit', 'show', 'tell', 'ask',
                    'answer', 'understand', 'remember', 'forget', 'bring', 'buy', 'sell',
                    'pay', 'find', 'keep', 'hold', 'feel', 'grow', 'become', 'seem',
                    'appear', 'stay', 'remain', 'live', 'die', 'born', 'change', 'move',
                    'earth', 'moon', 'star', 'sun', 'sky', 'cloud', 'rain', 'snow', 'wind',
                    'fog', 'warm', 'cool', 'weather', 'fine', 'great', 'wonderful',
                    'excellent', 'perfect', 'ready', 'done', 'over', 'again', 'once', 'twice',
                    'shall', 'shan\'t', 'mustn\'t', 'policeman', 'pancake', 'breakfast',
                    'lunch', 'dinner', 'supper', 'picture', 'photo', 'toy', 'doll', 'ball',
                    'kite', 'gift', 'present', 'card', 'party', 'song', 'music', 'game',
                    'fun', 'interesting', 'exciting', 'boring', 'hard', 'easy', 'simple',
                    'difficult', 'important', 'useful', 'popular', 'special', 'different',
                    'same', 'wrong', 'right', 'true', 'real', 'sure', 'certain', 'possible',
                    'impossible', 'able', 'unable', 'agree', 'born', 'child', 'baby', 'kid',
                    'grown', 'adult', 'people', 'person', 'human', 'world', 'country',
                    'city', 'town', 'village', 'street', 'road', 'bridge', 'building',
                    'house', 'farm', 'factory', 'office', 'bank', 'market', 'supermarket',
                    'restaurant', 'hotel', 'museum', 'station', 'airport', 'park',
                    'garden', 'playground', 'floor', 'door', 'window', 'wall', 'table',
                    'chair', 'bed', 'desk', 'sofa', 'lamp', 'phone', 'computer', 'tv',
                    'television', 'radio', 'camera', 'key', 'lock', 'bell', 'clock',
                    'watch', 'box', 'cup', 'glass', 'plate', 'bowl', 'fork', 'knife',
                    'spoon', 'bottle', 'can', 'food', 'drink', 'something', 'anything',
                    'everything', 'nothing', 'else', 'enough', 'almost', 'nearly', 'quite',
                    'pretty', 'rather', 'really', 'actually', 'maybe', 'perhaps', 'probably',
                    'ride', 'drive', 'fly', 'throw', 'catch', 'kick', 'hit', 'push', 'pull',
                    'carry', 'hold', 'lift', 'drop', 'pick', 'cut', 'break', 'fix', 'build',
                    'draw', 'paint', 'write', 'type', 'send', 'receive', 'win', 'lose',
                    'fight', 'beat', 'save', 'spend', 'waste', 'miss', 'catch', 'pass',
                    'fail', 'test', 'exam', 'class', 'lesson', 'course', 'grade', 'score',
                    'mark', 'point', 'line', 'circle', 'square', 'triangle', 'star',
                    'happy', 'glad', 'pleased', 'angry', 'mad', 'upset', 'worried',
                    'nervous', 'afraid', 'scared', 'brave', 'proud', 'shy', 'lazy',
                    'tired', 'sleepy', 'hungry', 'thirsty', 'full', 'empty', 'rich',
                    'poor', 'young', 'old', 'new', 'modern', 'fast', 'quick', 'slow',
                    'early', 'late', 'soon', 'immediately', 'suddenly', 'careful', 'careless',
                    'loud', 'loudly', 'soft', 'softly', 'quiet', 'quietly', 'sweet',
                    'sour', 'bitter', 'salty', 'delicious', 'yummy', 'terrible', 'awful',
                    'wonderful', 'fantastic', 'amazing', 'great', 'super', 'cool',
                    'excited', 'interested', 'bored', 'surprised', 'shocked', 'curious',
                    'lovely', 'handsome', 'pretty', 'cute', 'ugly', 'lazy', 'active',
                    'polite', 'rude', 'generous', 'selfish', 'honest', 'kind', 'wise',
                    'foolish', 'stupid', 'clever', 'smart', 'bright', 'dull', 'sharp',
                    'blunt', 'heavy', 'light', 'thick', 'thin', 'wide', 'narrow', 'deep',
                    'shallow', 'high', 'low', 'top', 'bottom', 'front', 'back', 'side',
                    'middle', 'center', 'left', 'right', 'east', 'west', 'south', 'north',
                    'inside', 'outside', 'indoors', 'outdoors', 'forward', 'backward',
                    'toward', 'away', 'alone', 'together', 'apart', 'distance', 'away',
                    'here', 'there', 'everywhere', 'anywhere', 'nowhere', 'somewhere',
                    'upstairs', 'downstairs', 'inside', 'outside',
                    'again', 'often', 'always', 'never', 'sometimes', 'usually', 'seldom',
                    'already', 'yet', 'still', 'anymore', 'no more', 'just', 'recently',
                    'lately', 'before', 'after', 'afterwards', 'later', 'earlier', 'since',
                    'ago', 'then', 'now', 'today', 'tonight', 'tomorrow', 'yesterday',
                    'daily', 'weekly', 'monthly', 'yearly', 'midnight', 'noon',
                     'candy', 'cookie', 'yogurt', 'cheese', 'butter', 'cream',
                     'chocolate', 'sandwich', 'salad', 'pizza', 'noodle',
                     'orange', 'purple', 'gray', 'grey', 'gold', 'silver',
                     'circle', 'triangle', 'rectangle', 'oval', 'heart',
                     'summer', 'winter', 'spring', 'autumn', 'season',
                     'snowman', 'snowy', 'rainy', 'sunny', 'cloudy', 'windy', 'foggy',
                     'grandma', 'grandpa', 'grandmother', 'grandfather',
                     'everyone', 'everybody', 'someone', 'somebody', 'anyone', 'anybody',
                     'no one', 'nobody', 'everything', 'nothing', 'something',
                     'today', 'tonight', 'tomorrow', 'yesterday', 'weekend',
                     'breakfast', 'lunch', 'dinner', 'supper', 'meal',
                     'never', 'always', 'usually', 'often', 'sometimes', 'seldom',
                     'already', 'yet', 'still', 'again', 'also', 'too', 'very',
                     'quite', 'pretty', 'rather', 'really', 'just', 'only',
                     'almost', 'nearly', 'about', 'around', 'over', 'under',
                     'between', 'among', 'through', 'across', 'along', 'around',
                     'inside', 'outside', 'beside', 'behind', 'before', 'after',
                     'above', 'below', 'onto', 'into', 'onto', 'upon',
                     'because', 'although', 'though', 'while', 'during',
                     'until', 'unless', 'since', 'before', 'after',
                     'either', 'neither', 'whether', 'whatever', 'whenever',
                      'wherever', 'whoever', 'however', 'everything', 'nothing',
                      'im', 'ive', 'id', 'ill', 'dont', 'doesnt', 'didnt',
                      'wont', 'wouldnt', 'cant', 'couldnt', 'shouldnt',
                      'isnt', 'arent', 'wasnt', 'werent', 'havent', 'hasnt',
                      'hadnt', 'neednt', 'mustnt', 'mightnt', 'theyll',
                      'theyd', 'theyve', 'theres', 'theyre', 'youve',
                      'youll', 'youd', 'yours', 'lets', 'thats',
                      'thatll', 'whos', 'wholl', 'whod',
                      'story', 'stories', 'swimmer', 'dancer', 'runner',
                      'driver', 'rider', 'writer', 'singer', 'painter',
                      'farmer', 'hunter', 'helper', 'teacher', 'worker',
                      'leader', 'player', 'maker', 'giver', 'taker',
                      'morning', 'afternoon', 'evening', 'midnight',
                      'scarecrow', 'goldfish', 'jellyfish', 'starfish',
                      'caterpillar', 'ladybug', 'dragonfly', 'grasshopper',
                      'squirrel', 'hamster', 'parrot', 'kangaroo', 'penguin',
                      'dolphin', 'whale', 'shark', 'seal', 'walrus',
                      'strawberry', 'blueberry', 'blackberry', 'raspberry',
                      'pineapple', 'coconut', 'avocado', 'broccoli', 'spinach',
                      'pancake', 'popcorn', 'ice cream', 'icecream', 'doughnut',
                      'donut', 'cupcake', 'muffin', 'cookie', 'cracker',
                      'sausage', 'bacon', 'ham', 'turkey', 'lamb',
                      'pepper', 'onion', 'garlic', 'ginger', 'sauce',
                      'forest', 'river', 'lake', 'ocean', 'sea', 'mountain',
                      'island', 'desert', 'jungle', 'cave', 'waterfall',
                      'space', 'planet', 'rocket', 'astronaut',
                      'robot', 'dinosaur', 'monster', 'fairy', 'giant',
                  ];
                var knownWordSet = {};
                knownWords.forEach(function(w) { knownWordSet[w] = true; });

                var issues = [];
                var spellingIssues = [];
                var fragmentAudioIssues = [];
                var qaLessons = [];

                if (contentData && contentData.lessons) {
                    contentData.lessons.forEach(function(lesson) {
                        var lid = parseInt(lesson.id, 10);
                        var lessonType = lesson.type || 'sentence_pattern';
                        var enSentences;
                        if (lessonType === 'vocab_pronunciation') {
                            enSentences = (lesson.vocab_words || []).concat(lesson.vocab_extensions || []);
                        } else {
                            enSentences = (lesson.practice_en || []).concat(lesson.extension_en || []);
                            if ((!enSentences || enSentences.length === 0) && lesson.vocab_words && lesson.vocab_words.length > 0) {
                                var vw = lesson.vocab_words || [];
                                var ve = lesson.vocab_extensions || [];
                                var allVocab = vw.concat(ve);
                                var extractedEn = [];
                                for (var vi = 0; vi < allVocab.length; vi += 2) {
                                    extractedEn.push(allVocab[vi]);
                                }
                                enSentences = extractedEn;
                            }
                        }

                        if (isQAPattern(enSentences)) {
                            qaLessons.push({ id: lid, title: lesson.title });
                        }

                        enSentences.forEach(function(s) {
                             var cleaned = s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[^a-zA-Z\s']/g, '').trim();
                             var words = cleaned.split(/\s+/);
                             words.forEach(function(w) {
                                 if (!w) return;
                                 var lower = w.toLowerCase().replace(/^'|'$/g, '');
                                 if (!lower || lower.length <= 1) return;
                                 if (!knownWordSet[lower] && !/\d/.test(lower)) {
                                     spellingIssues.push({
                                        lessonId: lid,
                                        lessonTitle: lesson.title,
                                        sentence: s,
                                        word: w,
                                        type: 'spelling'
                                    });
                                }
                            });
                        });

                        var mapping = mappingById[lid];
                        if (mapping && mapping.resources) {
                            ['audio_original', 'audio_teacher'].forEach(function(src) {
                                var audio = mapping.resources[src];
                                if (!audio || !audio.exists) return;
                                audio.files.forEach(function(f) {
                                    var name = f.replace(/\.mp3$/i, '').trim();
                                    var wordCount = name.split(/\s+/).length;
                                    var hasVerbLike = /\b(am|is|are|was|were|be|been|has|have|had|do|does|did|can|could|will|would|shall|should|may|might|must)\b/i.test(name);
                                    if ((wordCount <= 2 || (wordCount <= 3 && hasVerbLike)) && name.length < 20 && !/^\d/.test(name)) {
                                        fragmentAudioIssues.push({
                                            lessonId: lid,
                                            lessonTitle: lesson.title,
                                            audioFile: f,
                                            source: src,
                                            wordCount: wordCount,
                                            type: 'fragment_audio'
                                        });
                                    }
                                });
                            });
                        }
                    });
                }

                res.writeHead(200);
                res.end(JSON.stringify({
                    success: true,
                    data: {
                        spellingIssues: spellingIssues,
                        fragmentAudioIssues: fragmentAudioIssues,
                        qaLessons: qaLessons,
                        stats: {
                            totalSpellingIssues: spellingIssues.length,
                            totalFragmentAudioIssues: fragmentAudioIssues.length,
                            totalQALessons: qaLessons.length
                        }
                    }
                }));
                break;
            }
            case 'checkResources': {
                const courseContent = loadCoursesContent();
                const courseMapping = loadCourseMapping();
                const reviewCardsPath = path.join(__dirname, '..', '_dev', 'review-cards.json');
                let reviewCardsData = {};
                try { reviewCardsData = JSON.parse(fs.readFileSync(reviewCardsPath, 'utf-8')); } catch (e) {}

                const flashcardsPath = path.join(__dirname, 'flashcards.json');
                let flashcardsData = {};
                try { flashcardsData = JSON.parse(fs.readFileSync(flashcardsPath, 'utf-8')); } catch (e) {}

                const mappingById = {};
                if (courseMapping && courseMapping.courses) {
                    courseMapping.courses.forEach(c => { mappingById[parseInt(c.id, 10)] = c; });
                }

                const imagesBasePath = path.join(KECHENG_FOLDER, 'images');

                const result = {};
                let totalImagesOk = 0, totalImagesMissing = 0;
                let totalAudioOk = 0, totalAudioMissing = 0;
                let totalCards = 0;

                if (courseContent && courseContent.lessons) {
                    courseContent.lessons.forEach(lesson => {
                        const lid = parseInt(lesson.id, 10);
                        const mapping = mappingById[lid];
                        const resources = mapping ? mapping.resources : null;
                        const reviewLesson = reviewCardsData[String(lid)];
                        const flashcard = flashcardsData[String(lid)];
                        const lessonType = lesson.type || 'sentence_pattern';
                        let enSentences, cnSentences;
                        if (lessonType === 'vocab_pronunciation') {
                            enSentences = (lesson.vocab_words || []).concat(lesson.vocab_extensions || []);
                            cnSentences = [];
                        } else {
                            enSentences = (lesson.practice_en || []).concat(lesson.extension_en || []);
                            cnSentences = (lesson.practice_cn || []).concat(lesson.extension_cn || []);
                            if ((!enSentences || enSentences.length === 0) && lesson.vocab_words && lesson.vocab_words.length > 0) {
                                var vw = lesson.vocab_words || [];
                                var ve = lesson.vocab_extensions || [];
                                var allVocab = vw.concat(ve);
                                var extractedEn = [];
                                var extractedCn = [];
                                for (var vi = 0; vi < allVocab.length; vi += 2) {
                                    extractedEn.push(allVocab[vi]);
                                    if (vi + 1 < allVocab.length) extractedCn.push(allVocab[vi + 1]);
                                }
                                enSentences = extractedEn;
                                cnSentences = extractedCn;
                            }
                        }

                        const images = lesson.images || [];
                        const pairedCards = buildCardPairs(enSentences, cnSentences, images);

                        const cards = pairedCards.map(function(pair) {
                            totalCards++;
                            const imgFile = pair.image || '';
                            const imgFullPath = imgFile ? path.join(imagesBasePath, path.basename(imgFile)) : '';
                            const imgExists = imgFullPath ? fs.existsSync(imgFullPath) : false;
                            if (imgExists) totalImagesOk++; else totalImagesMissing++;

                            let audioMatch = null;
                        if (resources) {
                            const matchResult = getAudioMatchForCard(lid, pair.pairIndex, pair.en, resources);
                            if (matchResult && matchResult.length > 0) {
                                var firstMatch = matchResult[0];
                                var srcKey = firstMatch.source === '老师发音 (孙老师带读)' ? 'audio_teacher' : 'audio_original';
                                var audioDir = resources[srcKey] ? resources[srcKey].dir || '' : '';
                                var fullAudioPath = path.join(AUDIO_BASE_DIR, audioDir.replace(/^down\/course_audio\//i, '').replace(/^down\\course_audio\\/i, ''), firstMatch.fileName);
                                audioMatch = {
                                    file: firstMatch.fileName,
                                    source: srcKey,
                                    exists: fs.existsSync(fullAudioPath),
                                    filePath: firstMatch.filePath,
                                    fuzzy: !!firstMatch.fuzzy,
                                    override: !!firstMatch.override,
                                    sourceLabel: firstMatch.source,
                                    files: matchResult.map(function(r) { return r.fileName; }),
                                    paths: matchResult.map(function(r) { return r.filePath; })
                                };
                                if (audioMatch.exists) totalAudioOk++; else totalAudioMissing++;
                            }
                            if (!audioMatch) totalAudioMissing++;
                        } else {
                            totalAudioMissing++;
                        }

                        const reviewCard = reviewLesson ? reviewLesson.cards[pair.pairIndex] : null;

                        return {
                            index: pair.pairIndex,
                            en: pair.en,
                            cn: pair.cn,
                            imgFile: imgFile ? path.basename(imgFile) : '',
                            imgUrl: imgFile ? '/kecheng/images/' + path.basename(imgFile) : '',
                            imgExists: imgExists,
                            audioFile: audioMatch ? audioMatch.file : '',
                            audioFilePath: audioMatch ? audioMatch.filePath : '',
                            audioExists: audioMatch ? audioMatch.exists : false,
                            audioSource: audioMatch ? audioMatch.source : '',
                            audioOverride: audioMatch ? !!audioMatch.override : false,
                            audioFuzzy: audioMatch ? !!audioMatch.fuzzy : false,
                            audio: audioMatch ? { source: audioMatch.sourceLabel, files: audioMatch.files, paths: audioMatch.paths } : null,
                            isQA: pair.isQA,
                            inReviewCards: !!reviewCard,
                            inFlashcards: !!flashcard
                        };
                        });

                        const videoOk = resources && resources.video && resources.video.exists ?
                            fs.existsSync(path.join(KECHENG_FOLDER, resources.video.file || '')) : null;

                        result[lid] = {
                            title: lesson.title || ('L' + lid),
                            type: lessonType,
                            hasContent: true,
                            hasMapping: !!mapping,
                            hasReviewCards: !!reviewLesson,
                            hasFlashcards: !!flashcard,
                            videoExists: videoOk,
                            audioOriginal: resources && resources.audio_original ? resources.audio_original.exists : false,
                            audioOriginalFiles: resources && resources.audio_original ? (resources.audio_original.files || []).length : 0,
                            audioTeacher: resources && resources.audio_teacher ? resources.audio_teacher.exists : false,
                            audioTeacherFiles: resources && resources.audio_teacher ? (resources.audio_teacher.files || []).length : 0,
                            cards: cards,
                            cardCount: cards.length,
                        };
                    });
                }

                res.writeHead(200);
                res.end(JSON.stringify({
                    success: true,
                    data: {
                        lessons: result,
                        stats: {
                            totalLessons: Object.keys(result).length,
                            totalCards: totalCards,
                            imagesOk: totalImagesOk,
                            imagesMissing: totalImagesMissing,
                            audioOk: totalAudioOk,
                            audioMissing: totalAudioMissing
                        }
                    }
                }));
                break;
            }
            case 'updateCourseContent': {
                const { lessonId, cardIndex, newImage } = await parseBody(req);
                if (lessonId == null || cardIndex == null || newImage == null) {
                    res.writeHead(400);
                    res.end(JSON.stringify({ success: false, message: '缺少 lessonId、cardIndex 或 newImage 参数' }));
                    break;
                }
                const contentPath = path.join(KECHENG_FOLDER, '_dev', 'courses_content.json');
                if (!fs.existsSync(contentPath)) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, message: 'courses_content.json 未找到' }));
                    break;
                }
                const contentData = JSON.parse(fs.readFileSync(contentPath, 'utf-8'));
                const lesson = (contentData.lessons || []).find(function(l) { return parseInt(l.id, 10) === parseInt(lessonId, 10); });
                if (!lesson) {
                    res.writeHead(404);
                    res.end(JSON.stringify({ success: false, message: '课程未找到: ' + lessonId }));
                    break;
                }
                const images = lesson.images || [];
                while (images.length <= cardIndex) { images.push(''); }
                const oldImage = images[cardIndex] || '';
                images[cardIndex] = newImage;
                lesson.images = images;
                const bakPath = contentPath.replace(/\.json$/, '.bak.json');
                try { fs.writeFileSync(bakPath, JSON.stringify(contentData, null, 2)); } catch (e) { console.error('备份 courses_content.json 失败:', e.message); }
                fs.writeFileSync(contentPath, JSON.stringify(contentData, null, 2));
                reviewCardsCache = null;
                res.writeHead(200);
                res.end(JSON.stringify({ success: true, message: '图片引用已更新', oldImage: oldImage, newImage: newImage, backupPath: bakPath }));
                break;
            }
            case 'syncFlashcards': {
                const contentPath = path.join(KECHENG_FOLDER, '_dev', 'courses_content.json');
                if (!fs.existsSync(contentPath)) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, message: 'courses_content.json 未找到' }));
                    break;
                }
                const contentData = JSON.parse(fs.readFileSync(contentPath, 'utf-8'));
                const flashcardsPath = path.join(__dirname, 'flashcards.json');
                let existingFlashcards = {};
                if (fs.existsSync(flashcardsPath)) {
                    try { existingFlashcards = JSON.parse(fs.readFileSync(flashcardsPath, 'utf-8')); } catch (e) {}
                }
                const newFlashcards = {};
                let syncedLessons = 0;
                let syncedCards = 0;
                (contentData.lessons || []).forEach(function(lesson) {
                    const lid = parseInt(lesson.id, 10);
                    const key = String(lid);
                    const existing = existingFlashcards[key];
                    const lessonType = lesson.type || 'sentence_pattern';
                    let enSentences, cnSentences;
                    if (lessonType === 'vocab_pronunciation') {
                        enSentences = (lesson.vocab_words || []).concat(lesson.vocab_extensions || []);
                        cnSentences = [];
                    } else {
                        enSentences = (lesson.practice_en || []).concat(lesson.extension_en || []);
                        cnSentences = (lesson.practice_cn || []).concat(lesson.extension_cn || []);
                        if ((!enSentences || enSentences.length === 0) && lesson.vocab_words && lesson.vocab_words.length > 0) {
                            var vw = lesson.vocab_words || [];
                            var ve = lesson.vocab_extensions || [];
                            var allVocab = vw.concat(ve);
                            var extractedEn = [];
                            var extractedCn = [];
                            for (var vi = 0; vi < allVocab.length; vi += 2) {
                                extractedEn.push(allVocab[vi]);
                                if (vi + 1 < allVocab.length) extractedCn.push(allVocab[vi + 1]);
                            }
                            enSentences = extractedEn;
                            cnSentences = extractedCn;
                        }
                    }
                    const images = lesson.images || [];
                    const pairedCards = buildCardPairs(enSentences, cnSentences, images);
                    const sentences = [];
                    const perLessonImages = [];
                    const timestamps = [];
                    pairedCards.forEach(function(card, ci) {
                        sentences.push(card.en);
                        sentences.push(card.cn || '');
                        var imgFile = (images && images[card.pairIndex]) ? images[card.pairIndex] : '';
                        perLessonImages.push(imgFile ? '/kecheng/images/' + path.basename(imgFile) : '');
                        if (existing && existing.sentencesWithTimestamps && existing.sentencesWithTimestamps[ci]) {
                            timestamps.push(existing.sentencesWithTimestamps[ci]);
                        } else {
                            timestamps.push({ text: card.en, startTime: 0, endTime: 4, isEnglish: true });
                        }
                    });
                    newFlashcards[key] = { sentences: sentences, perLessonImages: perLessonImages, sentencesWithTimestamps: timestamps };
                    syncedLessons++;
                    syncedCards += pairedCards.length;
                });
                const bakPath = flashcardsPath.replace(/\.json$/, '.bak.json');
                if (fs.existsSync(flashcardsPath)) {
                    try { fs.writeFileSync(bakPath, fs.readFileSync(flashcardsPath)); } catch (e) {}
                }
                fs.writeFileSync(flashcardsPath, JSON.stringify(newFlashcards, null, 2));
                reviewCardsCache = null;
                res.writeHead(200);
                res.end(JSON.stringify({ success: true, message: 'flaschard.json 已重新生成', syncedLessons: syncedLessons, syncedCards: syncedCards }));
                break;
            }
            case 'exportOfflineReview': {
                const courseContent = loadCoursesContent();
                const courseMapping = loadCourseMapping();
                const reviewCardsPath = path.join(__dirname, '..', '_dev', 'review-cards.json');
                let reviewCardsData = {};
                try { reviewCardsData = JSON.parse(fs.readFileSync(reviewCardsPath, 'utf-8')); } catch (e) {}

                const flashcardsPath = path.join(__dirname, 'flashcards.json');
                let flashcardsData = {};
                try { flashcardsData = JSON.parse(fs.readFileSync(flashcardsPath, 'utf-8')); } catch (e) {}

                const mappingById = {};
                if (courseMapping && courseMapping.courses) {
                    courseMapping.courses.forEach(function(c) { mappingById[parseInt(c.id, 10)] = c; });
                }

                const imagesBasePath = path.join(KECHENG_FOLDER, 'images');
                const lessonsData = [];

                if (courseContent && courseContent.lessons) {
                    courseContent.lessons.forEach(function(lesson) {
                        const lid = parseInt(lesson.id, 10);
                        const mapping = mappingById[lid];
                        const resources = mapping ? mapping.resources : null;
                        const reviewLesson = reviewCardsData[String(lid)];
                        const flashcard = flashcardsData[String(lid)];
                        const lessonType = lesson.type || 'sentence_pattern';
                        let enSentences, cnSentences;
                        if (lessonType === 'vocab_pronunciation') {
                            enSentences = (lesson.vocab_words || []).concat(lesson.vocab_extensions || []);
                            cnSentences = [];
                        } else {
                            enSentences = (lesson.practice_en || []).concat(lesson.extension_en || []);
                            cnSentences = (lesson.practice_cn || []).concat(lesson.extension_cn || []);
                            if ((!enSentences || enSentences.length === 0) && lesson.vocab_words && lesson.vocab_words.length > 0) {
                                var vw2 = lesson.vocab_words || [];
                                var ve2 = lesson.vocab_extensions || [];
                                var allVocab2 = vw2.concat(ve2);
                                var extEn2 = [];
                                var extCn2 = [];
                                for (var vi2 = 0; vi2 < allVocab2.length; vi2 += 2) {
                                    extEn2.push(allVocab2[vi2]);
                                    if (vi2 + 1 < allVocab2.length) extCn2.push(allVocab2[vi2 + 1]);
                                }
                                enSentences = extEn2;
                                cnSentences = extCn2;
                            }
                        }

                        const images = lesson.images || [];
                        const pairedCards = buildCardPairs(enSentences, cnSentences, images);

                        const cards = pairedCards.map(function(pair) {
                            const imgFile = pair.image || '';
                            const imgFullPath = imgFile ? path.join(imagesBasePath, path.basename(imgFile)) : '';
                            const imgExists = imgFullPath ? fs.existsSync(imgFullPath) : false;

                            let audioMatch = null;
                            if (resources) {
                                const matchResult = getAudioMatchForCard(lid, pair.pairIndex, pair.en, resources);
                                if (matchResult && matchResult.fileName) {
                                    const srcKey = matchResult.source === '老师发音 (孙老师带读)' ? 'audio_teacher' : 'audio_original';
                                    const audioDir = resources[srcKey] ? resources[srcKey].dir || '' : '';
                                    const fullAudioPath = path.join(AUDIO_BASE_DIR, audioDir.replace(/^down\/course_audio\//i, '').replace(/^down\\course_audio\\/i, ''), matchResult.fileName);
                                    audioMatch = {
                                        file: matchResult.fileName,
                                        source: srcKey,
                                        exists: fs.existsSync(fullAudioPath),
                                        fuzzy: !!matchResult.fuzzy,
                                        override: !!matchResult.override
                                    };
                                }
                            }

                            const reviewCard = reviewLesson ? (reviewLesson.cards ? reviewLesson.cards[pair.pairIndex] : null) : null;
                            const inFlashcards = flashcard && flashcard.sentences ? flashcard.sentences.indexOf(pair.en) !== -1 : false;

                            return {
                                index: pair.pairIndex,
                                en: pair.en,
                                cn: pair.cn,
                                imgFile: path.basename(imgFile) || '',
                                imgExists: imgExists,
                                audioExists: audioMatch ? audioMatch.exists : false,
                                audioFile: audioMatch ? audioMatch.file : '',
                                audioSource: audioMatch ? audioMatch.source : '',
                                audioFuzzy: audioMatch ? audioMatch.fuzzy : false,
                                inReviewCards: !!reviewCard,
                                reviewCardEn: reviewCard ? (Array.isArray(reviewCard.en) ? reviewCard.en.join(' | ') : reviewCard.en) : '',
                                reviewCardCn: reviewCard ? (Array.isArray(reviewCard.cn) ? reviewCard.cn.join(' | ') : reviewCard.cn) : '',
                                reviewCardAudio: reviewCard ? (reviewCard.audio_file || '') : '',
                                inFlashcards: inFlashcards
                            };
                        });

                        const hasMapping = !!mapping;
                        const hasReviewCards = !!reviewLesson;
                        const hasFlashcards = !!flashcard;
                        const hasVideo = mapping && mapping.resources && mapping.resources.video ? mapping.resources.video.exists : false;

                        const cardIssues = cards.filter(function(c) {
                            return !c.imgExists || !c.audioExists || !c.inReviewCards || !c.inFlashcards;
                        }).length;

                        lessonsData.push({
                            id: lid,
                            title: lesson.title || ('第' + lid + '课'),
                            type: lessonType,
                            hasMapping: hasMapping,
                            hasReviewCards: hasReviewCards,
                            hasFlashcards: hasFlashcards,
                            hasVideo: hasVideo,
                            cardCount: cards.length,
                            cardIssues: cardIssues,
                            cards: cards
                        });
                    });
                }

                const allOk = lessonsData.filter(function(l) { return l.cardIssues === 0; }).length;
                const withIssues = lessonsData.length - allOk;

                const totalCards = lessonsData.reduce(function(s, l) { return s + l.cardCount; }, 0);
                const imgOk = lessonsData.reduce(function(s, l) { return s + l.cards.filter(function(c) { return c.imgExists; }).length; }, 0);
                const audioOk = lessonsData.reduce(function(s, l) { return s + l.cards.filter(function(c) { return c.audioExists; }).length; }, 0);
                const inReview = lessonsData.reduce(function(s, l) { return s + l.cards.filter(function(c) { return c.inReviewCards; }).length; }, 0);
                const inFlash = lessonsData.reduce(function(s, l) { return s + l.cards.filter(function(c) { return c.inFlashcards; }).length; }, 0);

                const exportData = {
                    generatedAt: new Date().toISOString().replace('T', ' ').substring(0, 19),
                    stats: {
                        totalLessons: lessonsData.length,
                        allOk: allOk,
                        withIssues: withIssues,
                        totalCards: totalCards,
                        imgOk: imgOk, imgMissing: totalCards - imgOk,
                        audioOk: audioOk, audioMissing: totalCards - audioOk,
                        inReviewCards: inReview, notInReviewCards: totalCards - inReview,
                        inFlashcards: inFlash, notInFlashcards: totalCards - inFlash
                    },
                    lessons: lessonsData
                };

                const jsonData = JSON.stringify(exportData);

                const html = generateOfflineReviewHTML(jsonData);

                res.writeHead(200, {
                    'Content-Type': 'text/html; charset=utf-8',
                    'Content-Disposition': 'attachment; filename="course-review-offline-check.html"',
                    'Cache-Control': 'no-cache'
                });
                res.end(html);
                break;
            }
            default: {
                res.writeHead(404);
                res.end(JSON.stringify({ success: false, message: 'Unknown action' }));
            }
        }
    } catch (error) {
        console.error('API处理错误:', error);
        res.writeHead(500);
        res.end(JSON.stringify({ success: false, message: error.message }));
    }
}

function getUserData(userId) {
    return new Promise((resolve, reject) => {
        const userData = {
            lessonsCompleted: [],
            reviewSchedule: {},
            studyHistory: [],
            roundRobinIndex: 0,
            dailyLimit: 1,
            streak: 0,
            lastStudyDate: '',
            achievements: [],
            totalCardsReviewed: 0
        };

        function normalizeCourseId(cid) {
            const oldMap = { 'vocab': 'grammar' };
            return oldMap[cid] || cid || '';
        }

        db.get(`SELECT daily_limit, round_robin_index, streak, last_study_date, achievements, total_cards_reviewed FROM users WHERE id = ?`, [userId], (err, userRow) => {
            if (err) return reject(err);
            if (userRow) {
                userData.dailyLimit = userRow.daily_limit != null ? userRow.daily_limit : 1;
                userData.roundRobinIndex = userRow.round_robin_index != null ? userRow.round_robin_index : 0;
                userData.streak = userRow.streak != null ? userRow.streak : 0;
                userData.lastStudyDate = userRow.last_study_date || '';
                userData.achievements = userRow.achievements ? JSON.parse(userRow.achievements) : [];
                userData.totalCardsReviewed = userRow.total_cards_reviewed != null ? userRow.total_cards_reviewed : 0;
            }

            db.all(`SELECT lesson_id, course_id FROM completed_lessons WHERE user_id = ?`, [userId], (err, rows) => {
                if (err) return reject(err);
                userData.lessonsCompleted = rows.map(row => ({
                    lessonId: row.lesson_id,
                    courseId: normalizeCourseId(row.course_id)
                }));

                db.all(`SELECT lesson_id, course_id, day_index, original_date, actual_date, completed, completed_date 
                        FROM review_schedules WHERE user_id = ?`, [userId], (err, rows) => {
                    if (err) return reject(err);
                    rows.forEach(row => {
                        if (!userData.reviewSchedule[row.lesson_id]) {
                            userData.reviewSchedule[row.lesson_id] = [];
                        }
                        userData.reviewSchedule[row.lesson_id][row.day_index] = {
                            dayIndex: row.day_index,
                            originalDate: row.original_date,
                            actualDate: row.actual_date,
                            completed: row.completed === 1,
                            completedDate: row.completed_date,
                            courseId: normalizeCourseId(row.course_id)
                        };
                    });

                    db.all(`SELECT lesson_id, course_id, title, date, type, delay_days 
                            FROM study_history WHERE user_id = ? ORDER BY date DESC`, [userId], (err, rows) => {
                        if (err) return reject(err);
                        userData.studyHistory = rows.map(row => ({
                            lessonId: row.lesson_id,
                            courseId: normalizeCourseId(row.course_id),
                            title: row.title,
                            date: row.date,
                            type: row.type,
                            delayDays: row.delay_days
                        }));
                        resolve(userData);
                    });
                });
            });
        });
    });
}

function markLessonCompleted(userId, lessonId, lessonName, courseId, clientToday) {
    return new Promise((resolve, reject) => {
        db.get(`SELECT * FROM completed_lessons WHERE user_id = ? AND lesson_id = ?`, [userId, lessonId], (err, row) => {
            if (err) return reject(err);
            if (row) return resolve();

            const now = clientToday ? new Date(clientToday) : new Date();
            const studyDateStr = now.toDateString();

            db.run(`INSERT INTO completed_lessons (user_id, lesson_id, course_id, completed_at) VALUES (?, ?, ?, ?)`,
                [userId, lessonId, courseId, studyDateStr], (err) => {
                    if (err) return reject(err);

                    db.run(`INSERT INTO study_history (user_id, lesson_id, course_id, title, date, type) VALUES (?, ?, ?, ?, ?, ?)`,
                        [userId, lessonId, courseId, lessonName, studyDateStr, 'new'], (err) => {
                            if (err) return reject(err);

                            const intervals = [1, 2, 4, 7, 15, 30];
                            let completed = 0;

                            intervals.forEach((interval, index) => {
                                const reviewDate = addDays(now, interval);
                                db.run(`INSERT INTO review_schedules 
                                        (user_id, lesson_id, course_id, day_index, original_date, actual_date, completed)
                                        VALUES (?, ?, ?, ?, ?, ?, ?)`,
                                    [userId, lessonId, courseId, index, reviewDate.toDateString(), reviewDate.toDateString(), 0],
                                    () => {
                                        completed++;
                                        if (completed === intervals.length) {
                                            calculateAndUpdateStreak(userId).then(function() {
                                                checkAndAwardAchievements(userId).then(function(newAch) {
                                                    if (newAch.length > 0) {
                                                        console.log('[成就] 用户' + userId + '获得新成就:', newAch);
                                                    }
                                                    resolve();
                                                });
                                            });
                                        }
                                    });
                            });
                        });
                });
        });
    });
}

function markReviewCompleted(userId, lessonId, lessonName, courseId, clientToday, dayIndex) {
    return new Promise((resolve, reject) => {
        const today = clientToday ? new Date(clientToday) : new Date();
        const todayStr = today.toDateString();

        let findSql, findParams;
                if (dayIndex != null) {
                    findSql = `SELECT * FROM review_schedules WHERE user_id = ? AND lesson_id = ? AND day_index = ? AND completed = 0`;
                    findParams = [userId, lessonId, dayIndex];
                } else {
                    findSql = `SELECT * FROM review_schedules WHERE user_id = ? AND lesson_id = ? AND completed = 0 ORDER BY day_index ASC LIMIT 1`;
                    findParams = [userId, lessonId];
                }

                db.get(findSql, findParams, (err, currentSchedule) => {
                    if (err) return reject(err);
                    if (!currentSchedule) {
                        console.log(`用户 ${userId} 课程 ${lessonId} day_index=${dayIndex} 已完成或不存在`);
                        return resolve();
                    }

                    const scheduledDateStr = currentSchedule.actual_date;

                    const todayNormalized = new Date();
                    todayNormalized.setHours(0, 0, 0, 0);
                    const scheduledNormalized = new Date(scheduledDateStr);
                    scheduledNormalized.setHours(0, 0, 0, 0);

                    const isOnTime = todayNormalized.getTime() === scheduledNormalized.getTime();
                    const delayDays = isOnTime ? 0 : Math.max(0, Math.round((todayNormalized - scheduledNormalized) / (1000 * 60 * 60 * 24)));

                    console.log('[顺延计算] lesson=' + lessonId + ', day_index=' + currentSchedule.day_index + ', 计划日期=' + scheduledDateStr + ', 实际日期=' + todayStr + ', 延迟=' + delayDays + '天');

                    db.run(`UPDATE review_schedules SET completed = 1, completed_date = ?, actual_date = ?
                            WHERE user_id = ? AND lesson_id = ? AND id = ?`,
                        [todayStr, todayStr, userId, lessonId, currentSchedule.id], (err) => {
                            if (err) return reject(err);

                            db.run(`INSERT INTO study_history (user_id, lesson_id, course_id, title, date, type, delay_days)
                                    VALUES (?, ?, ?, ?, ?, ?, ?)`,
                                [userId, lessonId, courseId, lessonName, todayStr, 'review', delayDays > 0 ? delayDays : 0], (err) => {
                                    if (err) return reject(err);

                                    if (delayDays > 0) {
                                        const markedDayIndex = currentSchedule.day_index;
                                        db.all(`SELECT * FROM review_schedules WHERE user_id = ? AND lesson_id = ? AND completed = 0 AND day_index > ?`,
                                            [userId, lessonId, markedDayIndex], (err, schedules) => {
                                                if (err) return reject(err);
                                                let updated = 0;

                                                schedules.forEach(schedule => {
                                                    const originalDate = new Date(schedule.actual_date);
                                                    const newDate = addDays(originalDate, delayDays);
                                                    db.run(`UPDATE review_schedules SET actual_date = ? WHERE id = ?`,
                                                        [newDate.toDateString(), schedule.id], (err) => {
                                                            if (err) {
                                                                console.error('[顺延错误] lesson=' + lessonId + ', schedule_id=' + schedule.id + ':', err);
                                                                return reject(err);
                                                            }
                                                            updated++;
                                                            console.log('[顺延成功] lesson=' + lessonId + ', day_index=' + schedule.day_index + ', 从' + schedule.actual_date + '顺延到' + newDate.toDateString());
                                                            if (updated === schedules.length) {
                                                                calculateAndUpdateStreak(userId).then(function() {
                                                                    db.run('UPDATE users SET total_cards_reviewed = total_cards_reviewed + 1 WHERE id = ?', [userId], function() {
                                                                        checkAndAwardAchievements(userId).then(function(newAch) {
                                                                            if (newAch.length > 0) {
                                                                                console.log('[成就] 用户' + userId + '获得新成就:', newAch);
                                                                            }
                                                                            resolve();
                                                                        });
                                                                    });
                                                                });
                                                            }
                                                        });
                                                });

                                                if (schedules.length === 0) {
                                                    calculateAndUpdateStreak(userId).then(function() {
                                                        resolve();
                                                    });
                                                }
                                            });
                                    } else {
                                        resolve();
                                    }
                                });
                        });
                });
    });
}

function updateUserSettings(userId, displayName, dailyLimit, roundRobinIndex, courseEnabled, courseReviewEnabled) {
    return new Promise((resolve, reject) => {
        const fields = [];
        const values = [];
        if (displayName !== undefined) { fields.push('display_name = ?'); values.push(displayName); }
        if (dailyLimit !== undefined) { fields.push('daily_limit = ?'); values.push(dailyLimit); }
        if (roundRobinIndex !== undefined) { fields.push('round_robin_index = ?'); values.push(roundRobinIndex); }
        if (courseEnabled !== undefined) { fields.push('course_enabled = ?'); values.push(JSON.stringify(courseEnabled)); }
        if (courseReviewEnabled !== undefined) { fields.push('course_review_enabled = ?'); values.push(JSON.stringify(courseReviewEnabled)); }
        if (fields.length === 0) return resolve();

        values.push(userId);
        db.run(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, values, (err) => {
            if (err) return reject(err);
            resolve();
        });
    });
}

function getUserSettings(userId) {
    return new Promise((resolve, reject) => {
        db.get(`SELECT display_name, daily_limit, round_robin_index, course_enabled, course_review_enabled FROM users WHERE id = ?`, [userId], (err, row) => {
            if (err) return reject(err);
            const defaultEnabled = {};
            getCoursesConfig().courses.forEach(c => { defaultEnabled[c.id] = true; });
            resolve({
                displayName: row ? row.display_name : '',
                dailyLimit: row && row.daily_limit != null ? row.daily_limit : 1,
                roundRobinIndex: row && row.round_robin_index != null ? row.round_robin_index : 0,
                courseEnabled: row && row.course_enabled ? JSON.parse(row.course_enabled) : defaultEnabled,
                courseReviewEnabled: row && row.course_review_enabled ? JSON.parse(row.course_review_enabled) : defaultEnabled
            });
        });
    });
}

function getAllUsers() {
    return new Promise((resolve, reject) => {
        db.all(`SELECT id, display_name, daily_limit, round_robin_index FROM users`, (err, rows) => {
            if (err) return reject(err);
            resolve(rows.map(row => ({
                id: row.id,
                displayName: row.display_name,
                dailyLimit: row.daily_limit != null ? row.daily_limit : 1,
                roundRobinIndex: row.round_robin_index != null ? row.round_robin_index : 0
            })));
        });
    });
}

function calculateAndUpdateStreak(userId) {
    return new Promise((resolve, reject) => {
        db.all('SELECT DISTINCT date FROM study_history WHERE user_id = ? ORDER BY date DESC', [userId], (err, rows) => {
            if (err) return reject(err);
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const todayStr = today.toDateString();
            let streak = 0;
            if (rows.length > 0) {
                const dates = rows.map(function(r) { return new Date(r.date); });
                dates.sort(function(a, b) { return b - a; });
                const latestDate = new Date(dates[0]);
                latestDate.setHours(0, 0, 0, 0);
                const diffFromToday = Math.round((today - latestDate) / (1000 * 60 * 60 * 24));
                if (diffFromToday > 1) {
                    streak = 0;
                } else {
                    streak = 1;
                    for (let i = 1; i < dates.length; i++) {
                        const prev = new Date(dates[i - 1]);
                        prev.setHours(0, 0, 0, 0);
                        const curr = new Date(dates[i]);
                        curr.setHours(0, 0, 0, 0);
                        const diff = Math.round((prev - curr) / (1000 * 60 * 60 * 24));
                        if (diff === 1) { streak++; } else { break; }
                    }
                }
            }
            db.run('UPDATE users SET streak = ?, last_study_date = ? WHERE id = ?',
                [streak, todayStr, userId], function() { resolve(streak); });
        });
    });
}

function checkAndAwardAchievements(userId) {
    return new Promise(function(resolve) {
        db.get('SELECT achievements, total_cards_reviewed FROM users WHERE id = ?', [userId], function(err, userRow) {
            if (err || !userRow) return resolve([]);
            var earned = []; try { earned = JSON.parse(userRow.achievements) || []; } catch(e) {}
            var totalCards = userRow.total_cards_reviewed || 0;
            var newAchievements = [];
            db.all('SELECT COUNT(DISTINCT date) as study_days FROM study_history WHERE user_id = ?', [userId], function(err, dayRow) {
                var studyDays = dayRow && dayRow[0] ? dayRow[0].study_days : 0;
                db.get('SELECT streak FROM users WHERE id = ?', [userId], function(err, streakRow) {
                    var streak = streakRow ? streakRow.streak : 0;
                    db.all('SELECT COUNT(*) as lesson_count FROM completed_lessons WHERE user_id = ?', [userId], function(err, lessonRow) {
                        var lessonCount = lessonRow && lessonRow[0] ? lessonRow[0].lesson_count : 0;
                        ACHIEVEMENTS.forEach(function(a) {
                            if (earned.indexOf(a.id) >= 0) return;
                            var awarded = false;
                            if (a.id === 'first_lesson' && lessonCount >= 1) awarded = true;
                            else if (a.id === 'review_master' && totalCards >= 50) awarded = true;
                            else if (a.id === 'review_guru' && totalCards >= 200) awarded = true;
                            else if (a.id === 'streak_7' && streak >= 7) awarded = true;
                            else if (a.id === 'streak_30' && streak >= 30) awarded = true;
                            else if (a.id === 'all_reviews_done' && streak >= 3) awarded = true;
                            else if (a.id === 'perfect_week' && studyDays >= 7) awarded = true;
                            if (awarded) newAchievements.push(a.id);
                        });
                        if (newAchievements.length > 0) {
                            var updated = JSON.stringify(earned.concat(newAchievements));
                            db.run('UPDATE users SET achievements = ? WHERE id = ?', [updated, userId], function() {
                                resolve(newAchievements);
                            });
                        } else {
                            resolve([]);
                        }
                    });
                });
            });
        });
    });
}

function getUserAchievements(userId) {
    return new Promise(function(resolve, reject) {
        db.get('SELECT achievements FROM users WHERE id = ?', [userId], function(err, row) {
            if (err) return reject(err);
            var result = [];
            try { result = JSON.parse(row.achievements) || []; } catch(e) {}
            resolve(result);
        });
    });
}

function calculateAndUpdateStreak(userId) {
    return new Promise((resolve, reject) => {
        db.all('SELECT DISTINCT date FROM study_history WHERE user_id = ? ORDER BY date DESC', [userId], (err, rows) => {
            if (err) return reject(err);
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const todayStr = today.toDateString();
            let streak = 0;
            if (rows.length > 0) {
                const dates = rows.map(function(r) { return new Date(r.date); });
                dates.sort(function(a, b) { return b - a; });
                const latestDate = new Date(dates[0]);
                latestDate.setHours(0, 0, 0, 0);
                const diffFromToday = Math.round((today - latestDate) / (1000 * 60 * 60 * 24));
                if (diffFromToday > 1) {
                    streak = 0;
                } else {
                    streak = 1;
                    for (let i = 1; i < dates.length; i++) {
                        const prev = new Date(dates[i - 1]);
                        prev.setHours(0, 0, 0, 0);
                        const curr = new Date(dates[i]);
                        curr.setHours(0, 0, 0, 0);
                        const diff = Math.round((prev - curr) / (1000 * 60 * 60 * 24));
                        if (diff === 1) { streak++; } else { break; }
                    }
                }
            }
            db.run('UPDATE users SET streak = ?, last_study_date = ? WHERE id = ?',
                [streak, todayStr, userId], function() { resolve(streak); });
        });
    });
}

function advanceRoundRobin(userId) {
    return new Promise((resolve, reject) => {
        const courseOrder = getCourseOrder();
        if (courseOrder.length === 0) return resolve({ index: 0, courseId: '' });

        db.get(`SELECT round_robin_index FROM users WHERE id = ?`, [userId], (err, row) => {
            if (err) return reject(err);
            const currentIndex = row && row.round_robin_index != null ? row.round_robin_index : 0;
            const nextIndex = (currentIndex + 1) % courseOrder.length;
            const nextCourseId = courseOrder[nextIndex];

            db.run(`UPDATE users SET round_robin_index = ? WHERE id = ?`, [nextIndex, userId], (err) => {
                if (err) return reject(err);
                resolve({ index: nextIndex, courseId: nextCourseId });
            });
        });
    });
}

function addUser(displayName, dailyLimit) {
    return new Promise((resolve, reject) => {
        const name = (displayName || '').trim() || '新用户';
        const id = 'user' + (Date.now());
        db.run(`INSERT INTO users (id, display_name, daily_limit, round_robin_index) VALUES (?, ?, ?, 0)`,
            [id, name, dailyLimit || 1],
            (err) => { if (err) reject(err); else resolve(); });
    });
}

function deleteUser(userId) {
    return new Promise((resolve, reject) => {
        db.serialize(() => {
            db.run(`DELETE FROM completed_lessons WHERE user_id = ?`, [userId]);
            db.run(`DELETE FROM review_schedules WHERE user_id = ?`, [userId]);
            db.run(`DELETE FROM study_history WHERE user_id = ?`, [userId]);
            db.run(`DELETE FROM users WHERE id = ?`, [userId], (err) => { if (err) reject(err); else resolve(); });
        });
    });
}

function resetUserProgress(userId) {
    return new Promise((resolve, reject) => {
        db.serialize(() => {
            db.run(`DELETE FROM completed_lessons WHERE user_id = ?`, [userId]);
            db.run(`DELETE FROM review_schedules WHERE user_id = ?`, [userId]);
            db.run(`DELETE FROM study_history WHERE user_id = ?`, [userId], (err) => { if (err) reject(err); else resolve(); });
        });
    });
}

function importCourses(importData) {
    return new Promise((resolve, reject) => {
        try {
            if (!importData.courses || !Array.isArray(importData.courses)) {
                return resolve({ success: false, message: '无效的导入数据格式' });
            }
            
            const flashcardsPath = path.join(__dirname, 'flashcards.json');
            let flashcardsData = {};
            
            if (fs.existsSync(flashcardsPath)) {
                flashcardsData = JSON.parse(fs.readFileSync(flashcardsPath, 'utf-8'));
            }
            
            const importedCourses = [];
            
            importData.courses.forEach(course => {
                const key = `lesson_${course.lessonId}`;
                
                const sentences = [];
                const images = [];
                const timestamps = [];
                
                course.cards.forEach(card => {
                    sentences.push(card.english);
                    sentences.push(card.chinese || '');
                    images.push(card.image);
                    timestamps.push({
                        startTime: card.audioStart,
                        endTime: card.audioEnd
                    });
                });
                
                flashcardsData[key] = {
                    sentences: sentences,
                    perLessonImages: images,
                    sentencesWithTimestamps: timestamps
                };
                
                importedCourses.push(course.title);
            });
            
            fs.writeFileSync(flashcardsPath, JSON.stringify(flashcardsData, null, 2));
            
            resolve({ 
                success: true, 
                message: `成功导入 ${importData.courses.length} 个课程`,
                importedCourses: importedCourses
            });
            
        } catch (error) {
            reject({ success: false, message: '导入失败: ' + error.message });
        }
    });
}

function exportCourses() {
    return new Promise((resolve, reject) => {
        try {
            const flashcardsPath = path.join(__dirname, 'flashcards.json');
            
            if (!fs.existsSync(flashcardsPath)) {
                return resolve({ success: false, message: '未找到课程数据' });
            }
            
            const flashcardsData = JSON.parse(fs.readFileSync(flashcardsPath, 'utf-8'));
            
            const courses = [];
            let lessonId = 1;
            
            Object.keys(flashcardsData).forEach(key => {
                const data = flashcardsData[key];
                
                if (data.sentences && data.sentences.length > 0) {
                    const cards = [];
                    
                    for (let i = 0; i < data.sentences.length; i += 2) {
                        const cardIndex = i / 2;
                        cards.push({
                            image: data.perLessonImages && data.perLessonImages[cardIndex] || '',
                            english: data.sentences[i] || '',
                            chinese: data.sentences[i + 1] || '',
                            audioStart: (data.sentencesWithTimestamps && data.sentencesWithTimestamps[cardIndex]?.startTime) || 0,
                            audioEnd: (data.sentencesWithTimestamps && data.sentencesWithTimestamps[cardIndex]?.endTime) || 0
                        });
                    }
                    
                    courses.push({
                        lessonId: lessonId++,
                        title: key.replace('lesson_', 'L'),
                        mainSentence: data.sentences[0] || '',
                        cards: cards
                    });
                }
            });
            
            resolve({ 
                success: true, 
                courses: courses 
            });
            
        } catch (error) {
            reject({ success: false, message: '导出失败: ' + error.message });
        }
    });
}

function addDays(date, days) {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
}

async function importDocxFile(req) {
    return new Promise((resolve) => {
        let body = [];
        req.on('data', (chunk) => {
            body.push(chunk);
        }).on('end', async () => {
            try {
                const buffer = Buffer.concat(body);
                const zip = await JSZip.loadAsync(buffer);
                
                const mediaFiles = {};
                const zipFiles = zip.files;
                
                console.log('开始解析docx文件，文件数:', Object.keys(zipFiles).length);
                
                for (const fileName of Object.keys(zipFiles)) {
                    if (fileName.startsWith('word/media/')) {
                        const file = zipFiles[fileName];
                        if (file && !file.dir) {
                            try {
                                const content = await file.async('base64');
                                const ext = path.extname(fileName).toLowerCase();
                                mediaFiles[fileName] = {
                                    base64: content,
                                    ext: ext
                                };
                            } catch (e) {
                                console.log('读取媒体文件失败:', fileName, e);
                            }
                        }
                    }
                }
                
                console.log('提取到图片数:', Object.keys(mediaFiles).length);
                
                const docXmlFile = zipFiles['word/document.xml'];
                if (!docXmlFile) {
                    return resolve({ success: false, message: '无效的docx文件：找不到document.xml' });
                }
                const docXml = await docXmlFile.async('string');
                
                const relationships = {};
                const relFile = zipFiles['word/_rels/document.xml.rels'];
                if (relFile) {
                    try {
                        const relXml = await relFile.async('string');
                        const relMatches = relXml.match(/<Relationship[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"[^>]*\/>/g) || [];
                        relMatches.forEach(match => {
                            const idMatch = match.match(/Id="([^"]+)"/);
                            const targetMatch = match.match(/Target="([^"]+)"/);
                            if (idMatch && targetMatch) {
                                relationships[idMatch[1]] = targetMatch[1];
                            }
                        });
                    } catch (e) {
                        console.log('读取关系文件失败:', e);
                    }
                }
                
                console.log('关系数:', Object.keys(relationships).length);
                
                const allElements = [];
                let imageIndex = 0;
                
                const paragraphs = docXml.split('</w:p>');
                paragraphs.forEach(p => {
                    const hasBlip = p.includes('<a:blip');
                    if (hasBlip) {
                        const blipMatch = p.match(/<a:blip[^>]*r:embed="([^"]+)"/);
                        if (blipMatch) {
                            const embedId = blipMatch[1];
                            const target = relationships[embedId];
                            if (target) {
                                const mediaPath = 'word/' + target;
                                if (mediaFiles[mediaPath]) {
                                    allElements.push({
                                        type: 'image',
                                        data: `data:image/${mediaFiles[mediaPath].ext.slice(1)};base64,${mediaFiles[mediaPath].base64}`
                                    });
                                }
                            }
                        }
                    }
                    
                    const pTexts = p.match(/<w:t[^>]*>([^<]+)<\/w:t>/g) || [];
                    if (pTexts.length > 0) {
                        const fullText = pTexts.map(t => {
                            const content = t.match(/>([^<]+)</);
                            return content ? content[1] : '';
                        }).join('');
                        if (fullText.trim()) {
                            allElements.push({
                                type: 'text',
                                content: fullText.trim()
                            });
                        }
                    }
                });
                
                console.log('解析到元素数:', allElements.length);
                
                const lessons = parseLessonsFromElements(allElements);
                console.log('解析到课程数:', Object.keys(lessons).length);
                
                const flashcardsPath = path.join(__dirname, 'flashcards.json');
                let flashcardsData = {};
                if (fs.existsSync(flashcardsPath)) {
                    flashcardsData = JSON.parse(fs.readFileSync(flashcardsPath, 'utf-8'));
                }
                
                Object.keys(lessons).forEach(lessonId => {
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
                    
                    flashcardsData[lessonId] = {
                        sentences: sentences,
                        perLessonImages: [],
                        sentencesWithTimestamps: timestamps
                    };
                });
                
                fs.writeFileSync(flashcardsPath, JSON.stringify(flashcardsData, null, 2));
                
                resolve({
                    success: true,
                    message: `成功从文档导入 ${Object.keys(lessons).length} 个课程`,
                    lessons: lessons
                });
                
            } catch (error) {
                console.error('文档导入失败:', error);
                console.error('错误堆栈:', error.stack);
                resolve({ success: false, message: '文档导入失败: ' + error.message + '\n' + error.stack });
            }
        });
    });
}

function parseLessonsFromElements(elements) {
    const lessons = {};
    let currentLesson = null;
    let pendingImage = null;
    
    elements.forEach(elem => {
        if (elem.type === 'text') {
            const text = elem.content;
            const lessonMatch = text.match(/(\d{1,3})[\u8bfe]/);
            if (lessonMatch) {
                const lessonId = parseInt(lessonMatch[1], 10) || 0;
                currentLesson = lessonId;
                lessons[lessonId] = { cards: [] };
                pendingImage = null;
                return;
            }
            
            if (!currentLesson) return;
            
            if (/^[A-Za-z]/.test(text) && text.includes('.') && !text.includes('：')) {
                const card = {
                    english: text,
                    chinese: '',
                    image: pendingImage || null
                };
                lessons[currentLesson].cards.push(card);
                pendingImage = null;
            } else if (!/^[A-Za-z]/.test(text) && lessons[currentLesson].cards.length > 0) {
                const lastCard = lessons[currentLesson].cards[lessons[currentLesson].cards.length - 1];
                if (!lastCard.chinese) {
                    lastCard.chinese = text;
                }
            }
        } else if (elem.type === 'image') {
            pendingImage = elem.data;
        }
    });
    
    Object.keys(lessons).forEach(id => {
        if (lessons[id].cards.length === 0) {
            delete lessons[id];
        }
    });
    
    return lessons;
}

const server = http.createServer((req, res) => {
    const urlPath = req.url.split('?')[0];

    if (req.url.startsWith('/api/')) {
        handleApiRequest(req, res);
        return;
    }

    if (urlPath === '/' || urlPath === '/index.html') {
        let html = fs.readFileSync('./index.html', 'utf-8');
        html = html.replace('src="app.js"', `src="app.js?t=${Date.now()}"`);
        res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-cache' });
        res.end(html);
        console.log('Request: / -> ./index.html (cache-busted)');
        return;
    }

    let filePath;

    if (urlPath.startsWith('/kecheng/')) {
        const mediaPaths = getCourseMediaPaths();
        const pathPart = urlPath.replace('/kecheng/', '');
        const match = pathPart.match(/^L(\d+)/);
        if (match) {
            const lessonId = parseInt(match[1], 10);
            if (COURSE_MEDIA_MAP[lessonId]) {
                const info = COURSE_MEDIA_MAP[lessonId];
                const courseFolder = mediaPaths[info.courseId] || KECHENG_FOLDER;
                filePath = path.join(courseFolder, info.filename);
                console.log(`课程 ${lessonId} (${info.courseId}) -> ${info.filename}`);
            } else {
                filePath = path.join(KECHENG_FOLDER, pathPart);
            }
        } else {
            filePath = path.join(KECHENG_FOLDER, pathPart);
        }
    } else {
        filePath = '.' + urlPath;
        if (filePath === './') {
            filePath = './index.html';
        }
    }

    const extname = path.extname(filePath);
    let contentType = 'text/html';
    switch (extname) {
        case '.js':
            contentType = 'application/javascript';
            break;
        case '.css':
            contentType = 'text/css';
            break;
        case '.json':
            contentType = 'application/json';
            break;
        case '.mp4':
            contentType = 'video/mp4';
            break;
        case '.jpg':
        case '.jpeg':
            contentType = 'image/jpeg';
            break;
        case '.png':
            contentType = 'image/png';
            break;
        case '.gif':
            contentType = 'image/gif';
            break;
        case '.webp':
            contentType = 'image/webp';
            break;
        case '.svg':
            contentType = 'image/svg+xml';
            break;
    }

    console.log('Request:', req.url, '->', filePath);

    fs.stat(filePath, (err, stats) => {
        if (err) {
            console.log('File not found:', filePath, err);
            res.writeHead(404);
            res.end('File not found');
            return;
        }

        const fileSize = stats.size;
        const range = req.headers.range;

        if (range) {
            const parts = range.replace(/bytes=/, '').split('-');
            const start = parseInt(parts[0], 10);
            const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
            const chunksize = (end - start) + 1;
            const file = fs.createReadStream(filePath, { start, end });
            const head = {
                'Content-Range': `bytes ${start}-${end}/${fileSize}`,
                'Accept-Ranges': 'bytes',
                'Content-Length': chunksize,
                'Content-Type': contentType,
            };
            res.writeHead(206, head);
            file.pipe(res);
        } else {
            const head = {
            'Content-Length': fileSize,
            'Content-Type': contentType,
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Pragma': 'no-cache',
            'Expires': '0'
        };
        res.writeHead(200, head);
        fs.createReadStream(filePath).pipe(res);
        }
    });
});

const PORT = 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running at http://localhost:3000/`);
    console.log(`移动端访问地址: http://192.168.5.105:3000/`);
    console.log('已扫描课程文件夹，课程文件映射已建立');
});

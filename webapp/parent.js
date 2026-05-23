// ==================== 家长控制台逻辑 ====================

let currentEditingCourseId = null;
let filteredCourses = [];
let parentFlashcards = null;
const DAILY_LESSON_LIMIT = 1;

async function initParentConsole() {
    parentFlashcards = JSON.parse(JSON.stringify(FLASHCARD_CONTENT));
    loadGlobalSettings();
    await syncUserSettingsFromDB();
    renderTableCourses();
    
    document.getElementById('course-search')?.addEventListener('input', filterTableCourses);
}

function loadGlobalSettings() {
    try {
        const saved = localStorage.getItem('parentSettings');
        if (saved) {
            const settings = JSON.parse(saved);
            if (settings.intervals) EBINGHAUS_INTERVALS = settings.intervals;
        }
    } catch (e) {}
}

function saveGlobalSettings() {
    localStorage.setItem('parentSettings', JSON.stringify({
        intervals: EBINGHAUS_INTERVALS
    }));
}

async function loadUserDataForParent(userId) {
    const result = await apiRequest('getUserData', { userId });
    if (result.success && result.data) return result.data;
    return { lessonsCompleted: [], reviewSchedule: {}, studyHistory: [] };
}

async function syncUserSettingsFromDB() {
    try {
        const result = await apiRequest('getAllUsers', {});
        if (result.success && result.data) {
            userList = result.data.map(user => user.id);
            result.data.forEach(user => {
                userDisplayNames[user.id] = user.displayName;
                userDailyLimits[user.id] = user.dailyLimit;
            });
            for (const uid of userList) {
                const settingsResult = await apiRequest('getUserSettings', { userId: uid });
                if (settingsResult.success && settingsResult.data) {
                    userCourseEnabled[uid] = settingsResult.data.courseEnabled || {};
                    userCourseReviewEnabled[uid] = settingsResult.data.courseReviewEnabled || {};
                } else {
                    const defaults = {};
                    COURSES_CONFIG.courses.forEach(c => { defaults[c.id] = true; });
                    userCourseEnabled[uid] = defaults;
                    userCourseReviewEnabled[uid] = defaults;
                }
            }
            log('✓ 用户数据已从数据库同步');
        }
    } catch (error) {
        console.error('同步用户数据失败:', error);
        log(`✗ 同步用户数据失败: ${error.message}`);
    }
}

// ==================== 导航切换 ====================

function switchSection(sectionName) {
    // 隐藏所有section
    document.querySelectorAll('.section').forEach(section => {
        section.style.display = 'none';
    });
    
    // 显示目标section
    const targetSection = document.getElementById(`${sectionName}-section`);
    if (targetSection) {
        targetSection.style.display = 'block';
    }
    
    // 更新导航状态
    document.querySelectorAll('.nav-item').forEach(item => {
        item.classList.remove('active');
        if (item.dataset.section === sectionName) {
            item.classList.add('active');
        }
    });
    
    // 特殊初始化
    switch(sectionName) {
        case 'courses':
            populateCourseList();
            break;
        case 'settings':
            renderSettingsForm();
            break;
        case 'users':
            renderUserManagement();
            break;
        case 'progress':
            renderProgressDisplay();
            break;
    }
}

// ==================== 课程表格编辑器 (方案A) ====================

let tableData = [];

function getFcCardPairs() {
    const pairs = [];
    Object.keys(parentFlashcards || {}).forEach(lid => {
        const fc = parentFlashcards[lid];
        const ts = fc.sentencesWithTimestamps || [];
        const imgs = fc.perLessonImages || [];
        let cardIdx = 0;
        for (let i = 0; i < ts.length; i++) {
            if (ts[i] && ts[i].isEnglish) {
                const en = ts[i].text || '';
                const zh = (ts[i + 1] && ts[i + 1].text) || '';
                const img = imgs[cardIdx] || '';
                const audioStartTime = ts[i].startTime;
                const audioEndTime = ts[i].endTime != null ? ts[i].endTime : (ts[i + 1] ? ts[i + 1].endTime : null);
                pairs.push({ lessonId: parseInt(lid), english: en, chinese: zh, image: img, pairIndex: cardIdx, audioStartTime, audioEndTime });
                cardIdx++;
            }
        }
    });
    return pairs;
}

function rebuildFlashcardsFromPairs(pairs) {
    const flashcards = {};
    const grouped = {};
    pairs.forEach(p => {
        if (!grouped[p.lessonId]) grouped[p.lessonId] = [];
        grouped[p.lessonId].push(p);
    });
    Object.keys(grouped).sort((a,b) => a-b).forEach(lid => {
        const cards = grouped[lid];
        const sentences = [];
        const timestamps = [];
        const perLessonImages = [];
        cards.forEach((c, idx) => {
            sentences.push(c.english);
            sentences.push(c.chinese || '');
            perLessonImages.push(c.image || '');
            const st = (c.audioStartTime != null) ? c.audioStartTime : idx * 5;
            const et = (c.audioEndTime != null) ? c.audioEndTime : idx * 5 + 5;
            timestamps.push({ text: c.english, startTime: st, endTime: st + (et - st) * 0.8, isEnglish: true });
            timestamps.push({ text: c.chinese || '', startTime: st + (et - st) * 0.8, endTime: et, isEnglish: false });
        });
        flashcards[lid] = { sentences, perLessonImages, sentencesWithTimestamps: timestamps };
    });
    return flashcards;
}

function renderTableCourses() {
    const pairs = getFcCardPairs();
    tableData = pairs;
    renderTableBody();
}

function renderTableBody() {
    const tbody = document.getElementById('table-body');
    const searchVal = (document.getElementById('course-search')?.value || '').toLowerCase();
    if (!tbody) return;

    const filtered = searchVal
        ? tableData.filter(p => p.lessonId.toString().includes(searchVal) || p.english.toLowerCase().includes(searchVal) || p.chinese.toLowerCase().includes(searchVal))
        : tableData;

    document.getElementById('table-row-count').textContent = `共 ${filtered.length} 条记录`;

    tbody.innerHTML = filtered.map((p, idx) => {
        const imgHtml = p.image
            ? `<img src="${p.image}" style="width:60px;height:45px;object-fit:cover;border-radius:6px;cursor:pointer;" onclick="window.open('${p.image}')" />`
            : `<span style="color:#ccc;font-size:11px;">无</span>`;
        const st = p.audioStartTime != null ? p.audioStartTime : '';
        const et = p.audioEndTime != null ? p.audioEndTime : '';
        return `<tr style="${idx % 2 === 0 ? 'background:#fff' : 'background:#f8f9fa'}">
            <td style="padding:8px 10px;text-align:center;color:#999;font-size:12px;">${idx + 1}</td>
            <td style="padding:8px 10px;text-align:center;"><span style="background:#34d399;color:#fff;padding:2px 10px;border-radius:10px;font-size:12px;">L${p.lessonId}</span></td>
            <td style="padding:8px 10px;">
                <div style="display:flex;align-items:center;gap:6px;">
                    <input type="text" value="${escapeHtml(p.english)}" data-lid="${p.lessonId}" data-idx="${p.pairIndex}" data-field="english"
                           style="width:100%;border:none;background:transparent;font-size:14px;outline:none;"
                           onfocus="this.style.background='#d1fae5'" onblur="onCellBlur(this,'${p.lessonId}','${p.pairIndex}','english')" />
                </div>
            </td>
            <td style="padding:8px 10px;">
                <input type="text" value="${escapeHtml(p.chinese)}" data-lid="${p.lessonId}" data-idx="${p.pairIndex}" data-field="chinese"
                       style="width:100%;border:none;background:transparent;font-size:14px;outline:none;"
                       onfocus="this.style.background='#d1fae5'" onblur="onCellBlur(this,'${p.lessonId}','${p.pairIndex}','chinese')" />
            </td>
            <td style="padding:8px 4px;text-align:center;">
                <input type="number" step="0.1" value="${st}" data-lid="${p.lessonId}" data-idx="${p.pairIndex}" data-field="audioStartTime"
                       style="width:60px;border:1px solid #e9ecef;border-radius:6px;padding:6px 4px;font-size:13px;text-align:center;"
                       onfocus="this.style.borderColor='#34d399'" onblur="onCellBlur(this,'${p.lessonId}','${p.pairIndex}','audioStartTime')" title="音频开始时间(秒)" />
            </td>
            <td style="padding:8px 4px;text-align:center;">
                <input type="number" step="0.1" value="${et}" data-lid="${p.lessonId}" data-idx="${p.pairIndex}" data-field="audioEndTime"
                       style="width:60px;border:1px solid #e9ecef;border-radius:6px;padding:6px 4px;font-size:13px;text-align:center;"
                       onfocus="this.style.borderColor='#34d399'" onblur="onCellBlur(this,'${p.lessonId}','${p.pairIndex}','audioEndTime')" title="音频结束时间(秒)" />
            </td>
            <td style="padding:8px 10px;text-align:center;">${imgHtml}</td>
            <td style="padding:8px 10px;text-align:center;">
                <button onclick="deleteRow(${p.lessonId},${p.pairIndex})" style="border:none;background:none;color:#ef4444;cursor:pointer;font-size:16px;" title="删除此行">✕</button>
            </td>
        </tr>`;
    }).join('');
}

function escapeHtml(s) {
    if (!s) return '';
    return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function filterTableCourses() {
    renderTableBody();
}

function onCellBlur(input, lessonId, pairIndex, field) {
    input.style.background = 'transparent';
    const val = input.value.trim();
    console.log(`修改 L${lessonId} 卡片#${pairIndex} ${field}: "${val}"`);
}

function addEmptyRow() {
    // Find the max lesson ID
    const maxId = tableData.reduce((m, p) => Math.max(m, p.lessonId), 0);
    // Find the next available lesson from courses.json
    const nextId = Math.max(0, ...LESSONS.map(l => l.id).concat(maxId)) + 1;
    const newLessonName = `新课 ${nextId}`;
    // Ensure lesson exists
    if (!LESSONS.find(l => l.id === nextId)) {
        LESSONS.push({ id: nextId, name: newLessonName });
    }
    tableData.push({ lessonId: nextId, english: '', chinese: '', image: '', pairIndex: 0, audioStartTime: null, audioEndTime: null });
    renderTableBody();
    log(`已添加空行 (L${nextId})`);
}

function deleteRow(lessonId, pairIndex) {
    tableData = tableData.filter(p => !(p.lessonId === lessonId && p.pairIndex === pairIndex));
    renderTableBody();
    log(`已删除 L${lessonId} 卡片#${pairIndex + 1}`);
}

function saveTable() {
    const inputs = document.querySelectorAll('#table-body input[data-field]');
    inputs.forEach(inp => {
        const lid = parseInt(inp.dataset.lid);
        const idx = parseInt(inp.dataset.idx);
        const field = inp.dataset.field;
        const val = inp.value.trim();
        const pair = tableData.find(p => p.lessonId === lid && p.pairIndex === idx);
        if (pair) {
            if (field === 'audioStartTime' || field === 'audioEndTime') {
                pair[field] = val !== '' ? parseFloat(val) : null;
            } else {
                pair[field] = val;
            }
        }
    });

    // Rebuild flashcards
    parentFlashcards = rebuildFlashcardsFromPairs(tableData);
    Object.assign(FLASHCARD_CONTENT, parentFlashcards);

    // Build lesson list from table data
    const lessonIds = [...new Set(tableData.map(p => p.lessonId))].sort((a, b) => a - b);
    lessonIds.forEach(lid => {
        if (!LESSONS.find(l => l.id === lid)) {
            LESSONS.push({ id: lid, name: `L${lid}` });
        }
    });

    // Remove lessons with no cards
    LESSONS = LESSONS.filter(l => lessonIds.includes(l.id) || tableData.some(p => p.lessonId === l.id));

    // Save to server
    saveCoursesToFile();
    renderTableBody();
    log(`✓ 已保存 ${tableData.length} 条记录`);
}

function saveCoursesToFile() {
    const data = {
        courses: LESSONS,
        flashcards: FLASHCARD_CONTENT,
        exportDate: new Date().toISOString(),
        version: '2.0'
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'courses.json';
    a.click();
    URL.revokeObjectURL(url);
}

// ==================== CSV 导入导出 (方案B) ====================

function exportCsv() {
    const headers = ['课程ID', '课程名称', '英文', '中文', '音频开始(秒)', '音频结束(秒)', '图片路径'];
    const lessonNames = {};
    LESSONS.forEach(l => lessonNames[l.id] = l.name);

    const rows = tableData.map(p => [
        p.lessonId,
        lessonNames[p.lessonId] || '',
        p.english,
        p.chinese,
        p.audioStartTime != null ? p.audioStartTime : '',
        p.audioEndTime != null ? p.audioEndTime : '',
        p.image
    ]);

    let csv = '\uFEFF' + headers.join(',') + '\n';
    rows.forEach(row => {
        csv += row.map(cell => {
            const s = String(cell || '');
            return s.includes(',') || s.includes('"') || s.includes('\n')
                ? '"' + s.replace(/"/g, '""') + '"'
                : s;
        }).join(',') + '\n';
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `flashcards_${new Date().toISOString().slice(0,10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    log(`✓ 已导出 ${rows.length} 条记录到 CSV`);
}

function importCsv(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            const text = e.target.result.replace(/^\uFEFF/, '');
            const lines = text.split('\n').map(l => l.trim()).filter(l => l);
            if (lines.length < 2) { alert('CSV 文件为空'); return; }

            // Parse header
            const header = lines[0].split(',').map(h => h.trim().replace(/^"(.*)"$/, '$1'));
            const lidIdx = header.findIndex(h => h.includes('课程ID') || h.includes('ID'));
            const nameIdx = header.findIndex(h => h.includes('课程名称') || h.includes('名称'));
            const enIdx = header.findIndex(h => h.includes('英文'));
            const zhIdx = header.findIndex(h => h.includes('中文'));
            const stIdx = header.findIndex(h => h.includes('开始'));
            const etIdx = header.findIndex(h => h.includes('结束'));
            const imgIdx = header.findIndex(h => h.includes('图片'));

            if (lidIdx === -1 || enIdx === -1) {
                alert('CSV 文件格式不对，需要包含「课程ID」「英文」「中文」列');
                return;
            }

            const newPairs = [];
            const seenLessons = new Set();

            for (let i = 1; i < lines.length; i++) {
                const cols = parseCsvLine(lines[i]);
                const lid = parseInt(cols[lidIdx]);
                if (isNaN(lid)) continue;
                const en = cols[enIdx] || '';
                const zh = (zhIdx >= 0) ? (cols[zhIdx] || '') : '';
                const img = (imgIdx >= 0) ? (cols[imgIdx] || '') : '';
                const name = (nameIdx >= 0 && cols[nameIdx]) ? cols[nameIdx] : `Lesson ${lid}`;
                const audioSt = (stIdx >= 0 && cols[stIdx]) ? parseFloat(cols[stIdx]) : null;
                const audioEt = (etIdx >= 0 && cols[etIdx]) ? parseFloat(cols[etIdx]) : null;

                if (!seenLessons.has(lid)) {
                    seenLessons.add(lid);
                    if (!LESSONS.find(l => l.id === lid)) {
                        LESSONS.push({ id: lid, name });
                    }
                }

                const existingPair = newPairs.filter(p => p.lessonId === lid);
                newPairs.push({ lessonId: lid, english: en, chinese: zh, image: img, pairIndex: existingPair.length, audioStartTime: audioSt, audioEndTime: audioEt });
            }

            if (newPairs.length === 0) { alert('CSV 没有有效数据'); return; }

            tableData = newPairs;
            parentFlashcards = rebuildFlashcardsFromPairs(tableData);
            Object.assign(FLASHCARD_CONTENT, parentFlashcards);
            saveCoursesToFile();
            renderTableBody();
            log(`✓ 已导入 ${newPairs.length} 条记录`);
            alert(`成功导入 ${newPairs.length} 条记录！`);
        } catch (err) {
            alert('CSV 解析失败: ' + err.message);
            log('✗ CSV导入失败: ' + err.message);
        }
    };
    reader.readAsText(file);
    event.target.value = '';
}

function parseCsvLine(line) {
    const result = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (c === '"') {
            if (inQuotes && i + 1 < line.length && line[i + 1] === '"') {
                current += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (c === ',' && !inQuotes) {
            result.push(current.trim());
            current = '';
        } else {
            current += c;
        }
    }
    result.push(current.trim());
    return result;
}

// ==================== 设置功能 ====================

function renderSettingsForm() {
    document.getElementById('review-intervals').value = EBINGHAUS_INTERVALS.join(',');
    
    const container = document.getElementById('per-user-settings');
    if (!container) return;
    
    const courseOrder = getCourseOrder();
    
    let html = '';
    userList.forEach((userId, index) => {
        const displayName = userDisplayNames[userId] || `小朋友${index + 1}`;
        const currentLimit = (typeof userDailyLimits !== 'undefined' && userDailyLimits[userId] !== undefined) ? userDailyLimits[userId] : DAILY_LESSON_LIMIT;
        const enabled = userCourseEnabled[userId] || {};
        const reviewEnabled = userCourseReviewEnabled[userId] || {};
        
        html += `
            <div class="per-user-setting-item" style="background:#f8f9fa;padding:16px;border-radius:12px;margin-bottom:16px;">
                <div style="font-weight:600;color:#333;margin-bottom:12px;display:flex;align-items:center;gap:8px;">
                    👤 <input type="text" id="settings-name-${userId}" value="${displayName}" style="padding:6px 12px;border:2px solid #dee2e6;border-radius:8px;font-size:1em;font-weight:600;width:160px;" />
                    <span style="color:#999;font-size:0.85em;">(${userId})</span>
                </div>

                <div style="margin-bottom:12px;padding:10px;background:#e8f0fe;border-radius:8px;font-size:0.85em;color:#1d4ed8;">
                    📖 勾选的课程会按照顺序每日展示下一课学习内容
                </div>

                <div style="margin-top:12px;">
                    <div style="font-size:0.9em;font-weight:600;color:#333;margin-bottom:8px;">📚 课程学习开关（勾选=学习，取消勾选=跳过）</div>
                    ${courseOrder.map(c => {
                        const isOn = enabled[c.id] !== false;
                        return `<label style="display:flex;align-items:center;gap:8px;padding:6px 0;cursor:pointer;">
                            <input type="checkbox" id="settings-course-${userId}-${c.id}" ${isOn ? 'checked' : ''} style="width:18px;height:18px;cursor:pointer;">
                            <span style="font-size:0.9em;">${c.icon} ${c.name}</span>
                        </label>`;
                    }).join('')}
                </div>

                <div style="margin-top:12px;">
                    <div style="font-size:0.9em;font-weight:600;color:#333;margin-bottom:8px;">🔄 艾宾浩斯复习开关（勾选=有复习，取消勾选=无复习）</div>
                    ${courseOrder.map(c => {
                        const isOn = reviewEnabled[c.id] !== false;
                        return `<label style="display:flex;align-items:center;gap:8px;padding:6px 0;cursor:pointer;">
                            <input type="checkbox" id="settings-review-${userId}-${c.id}" ${isOn ? 'checked' : ''} style="width:18px;height:18px;cursor:pointer;">
                            <span style="font-size:0.9em;">${c.icon} ${c.name}</span>
                        </label>`;
                    }).join('')}
                </div>

                <div style="margin-top:16px;padding-top:12px;border-top:1px dashed #d1d5db;">
                    <button onclick="resetUserProgress('${userId}')" style="padding:8px 16px;background:#ef4444;color:white;border:none;border-radius:8px;cursor:pointer;font-size:13px;">🔄 重置 ${displayName} 的学习进度</button>
                    <span style="font-size:0.8em;color:#999;margin-left:8px;">清空已完成课程、复习计划和历史记录</span>
                </div>
            </div>
        `;
    });
    
    container.innerHTML = html;
}

async function saveSettings() {
    const intervalsStr = document.getElementById('review-intervals').value;
    if (intervalsStr) {
        EBINGHAUS_INTERVALS = intervalsStr.split(',').map(s => parseInt(s.trim())).filter(n => !isNaN(n));
    }
    
    const courseOrder = getCourseOrder();
    const promises = [];

    userList.forEach(userId => {
        const nameInput = document.getElementById(`settings-name-${userId}`);
        const displayName = nameInput ? nameInput.value.trim() : undefined;

        const courseEnabled = {};
        const courseReviewEnabled = {};
        courseOrder.forEach(c => {
            const courseCheckbox = document.getElementById(`settings-course-${userId}-${c.id}`);
            const reviewCheckbox = document.getElementById(`settings-review-${userId}-${c.id}`);
            courseEnabled[c.id] = courseCheckbox ? courseCheckbox.checked : true;
            courseReviewEnabled[c.id] = reviewCheckbox ? reviewCheckbox.checked : true;
        });
        userCourseEnabled[userId] = courseEnabled;
        userCourseReviewEnabled[userId] = courseReviewEnabled;

        if (displayName) userDisplayNames[userId] = displayName;

        promises.push(apiRequest('updateUserSettings', {
            userId,
            displayName: displayName || undefined,
            courseEnabled,
            courseReviewEnabled
        }));
    });
    
    const password = document.getElementById('parent-password').value;
    if (password) {
        localStorage.setItem('parentPassword', password);
    }
    
    await Promise.all(promises);
    saveGlobalSettings();
    log('✓ 学习设置已保存到数据库（含用户名称、课程开关、复习开关）');
    alert('设置保存成功！');
}

// ==================== 用户管理 ====================

async function renderUserManagement() {
    const area = document.getElementById('user-management-area');
    let html = '<div style="display:grid;gap:16px;">';

    for (let index = 0; index < userList.length; index++) {
        const userId = userList[index];
        const userData = await loadUserDataForParent(userId);
        const completedCount = userData.lessonsCompleted.length;
        const displayName = userDisplayNames[userId] || `小朋友${index + 1}`;
        const currentLimit = (typeof userDailyLimits !== 'undefined' && userDailyLimits[userId] !== undefined) ? userDailyLimits[userId] : DAILY_LESSON_LIMIT;

        const courseOrder = typeof getCourseOrder === 'function' ? getCourseOrder() : (COURSES_CONFIG?.courses || []).sort((a,b) => a.order - b.order);
        
        let courseBreakdown = '';
        courseOrder.forEach(course => {
            const courseLessons = LESSONS.filter(l => l.courseId === course.id);
            const completedCourse = userData.lessonsCompleted.filter(l => l.courseId === course.id).length;
            const totalCourse = courseLessons.length;
            const pct = totalCourse > 0 ? Math.round((completedCourse / totalCourse) * 100) : 0;
            courseBreakdown += `
                <div style="display:flex;align-items:center;gap:8px;margin-top:4px;">
                    <span>${course.icon}</span>
                    <div style="flex:1;height:6px;background:#e5e7eb;border-radius:3px;overflow:hidden;">
                        <div style="height:100%;width:${pct}%;background:${course.color};border-radius:3px;"></div>
                    </div>
                    <span style="font-size:0.8em;color:#666;min-width:70px;text-align:right;">${completedCourse}/${totalCourse}</span>
                </div>
            `;
        });

        html += `
            <div style="background:#f8f9fa;padding:20px;border-radius:12px;">
                <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;flex-wrap:wrap;">
                    <span style="font-size:1.5em;">👤</span>
                    <input type="text" value="${displayName}" 
                           onchange="updateUserName('${userId}', this.value)"
                           style="flex:1;min-width:120px;padding:8px 14px;border:2px solid #dee2e6;border-radius:8px;font-size:1em;font-weight:600;color:#333;" />
                    <span style="color:#999;font-size:0.85em;">(${userId})</span>
                </div>
                <div style="display:flex;gap:16px;font-size:0.9em;color:#666;flex-wrap:wrap;margin-bottom:12px;">
                    <span>📚 已完成 <strong>${completedCount}</strong> 课</span>
                </div>
                <div style="margin-bottom:12px;padding:10px;background:white;border-radius:8px;">
                    <div style="font-size:0.85em;font-weight:600;color:#333;margin-bottom:6px;">课程进度</div>
                    ${courseBreakdown}
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button class="btn btn-warning" onclick="resetUserProgress('${userId}')" 
                            style="font-size:0.85em;padding:6px 14px;">🔄 重置进度</button>
                    <button class="btn btn-danger" onclick="deleteUserConfirm('${userId}')" 
                            style="font-size:0.85em;padding:6px 14px;">🗑️ 删除用户</button>
                </div>
            </div>`;
    }

    html += `
        <div style="background:#f0fdf4;padding:20px;border-radius:12px;border:2px dashed #34d399;">
            <div style="font-weight:600;margin-bottom:12px;">➕ 添加新用户</div>
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
                <input type="text" id="new-user-name" placeholder="显示名称（如：小明）" style="flex:1;min-width:160px;" />
                <button class="btn btn-primary" onclick="addNewUser()">添加用户</button>
            </div>
        </div>
    </div>`;
    
    area.innerHTML = html;
}

async function updateUserName(userId, newName) {
    if (!newName || !newName.trim()) {
        alert('名称不能为空');
        return;
    }
    const result = await apiRequest('updateUserSettings', { userId, displayName: newName.trim() });
    if (result.success) {
        userDisplayNames[userId] = newName.trim();
        saveGlobalSettings();
        if (typeof renderUserButtons === 'function') renderUserButtons();
        log(`✓ 已更新用户 ${userId} 的显示名称为: ${newName}`);
    } else {
        log(`✗ 更新用户名称失败: ${result.message}`);
        alert('更新名称失败，请重试');
    }
}

async function addNewUser() {
    const displayName = document.getElementById('new-user-name').value.trim();
    if (!displayName) { alert('请输入显示名称'); return; }
    const result = await apiRequest('addUser', { displayName, dailyLimit: 1 });
    if (result.success) {
        await syncUserSettingsFromDB();
        renderUserManagement();
        document.getElementById('new-user-name').value = '';
        log(`✓ 已添加用户: ${displayName}`);
    } else {
        log(`✗ 添加用户失败: ${result.message}`);
        alert('添加用户失败，请重试');
    }
}

async function deleteUserConfirm(userId) {
    const displayName = userDisplayNames[userId] || userId;
    const isBuiltIn = userId === 'user1' || userId === 'user2';
    let msg = `确定要删除用户 "${displayName}" 吗？\n\n将同时删除该用户的所有学习记录！`;
    if (isBuiltIn) msg += '\n\n⚠️ 这是系统内置用户，删除后可能不会在首页显示，建议使用重置进度！';
    if (!confirm(msg)) return;
    
    const result = await apiRequest('deleteUser', { userId });
    if (result.success) {
        await syncUserSettingsFromDB();
        renderUserManagement();
        log(`✗ 已删除用户: ${displayName}`);
    } else {
        alert('删除失败，请重试');
    }
}

async function resetUserProgress(userId) {
    const displayName = userDisplayNames[userId] || userId;
    if (!confirm(`确定要重置 "${displayName}" 的所有学习进度吗？\n\n将清空已完成课程、复习计划和历史记录。`)) return;
    
    const result = await apiRequest('resetProgress', { userId });
    if (result.success) {
        await syncUserSettingsFromDB();
        renderUserManagement();
        log(`🔄 已重置用户进度: ${displayName}`);
        alert(`已重置 "${displayName}" 的学习进度！`);
    } else {
        alert('重置失败，请重试');
    }
}

// ==================== 进度展示 ====================

async function renderProgressDisplay() {
    const area = document.getElementById('progress-display-area');
    const courseOrder = typeof getCourseOrder === 'function' ? getCourseOrder() : (COURSES_CONFIG?.courses || []).sort((a,b) => a.order - b.order);
    
    let html = '';

    for (let index = 0; index < userList.length; index++) {
        const userId = userList[index];
        const userData = await loadUserDataForParent(userId);
        const displayName = userDisplayNames[userId] || `小朋友${index + 1}`;

        html += `
            <div class="section-card">
                <h3 style="margin-bottom:16px;">👤 ${displayName}</h3>
                <div class="course-progress-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;">
        `;

        courseOrder.forEach(course => {
            const courseLessons = LESSONS.filter(l => l.courseId === course.id);
            const total = courseLessons.length;
            const completed = userData.lessonsCompleted.filter(l => l.courseId === course.id).length;
            const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
            html += `
                <div style="background:white;border-radius:12px;padding:16px;box-shadow:0 2px 8px rgba(0,0,0,0.06);border-left:4px solid ${course.color};">
                    <div style="font-size:1.2em;margin-bottom:8px;">${course.icon} ${course.shortName || course.name}</div>
                    <div style="height:8px;background:#f3f4f6;border-radius:4px;overflow:hidden;margin-bottom:8px;">
                        <div style="height:100%;width:${percentage}%;background:${course.color};border-radius:4px;transition:width 0.6s;"></div>
                    </div>
                    <div style="display:flex;justify-content:space-between;font-size:0.85em;color:#666;">
                        <span>${completed}/${total} 课</span>
                        <span style="font-weight:600;color:${course.color};">${percentage}%</span>
                    </div>
                </div>
            `;
        });

        html += `</div></div>`;
    }

    let totalCompleted = 0;
    let totalPossible = 0;
    for (let index = 0; index < userList.length; index++) {
        const userId = userList[index];
        const userData = await loadUserDataForParent(userId);
        courseOrder.forEach(course => {
            const courseLessons = LESSONS.filter(l => l.courseId === course.id);
            totalCompleted += userData.lessonsCompleted.filter(l => l.courseId === course.id).length;
            totalPossible += courseLessons.length;
        });
    }
    const overallPercentage = totalPossible > 0 ? Math.round((totalCompleted / totalPossible) * 100) : 0;

    html += `
        <div class="section-card" style="text-align:center;">
            <h3 style="margin-bottom:16px;">总体进度</h3>
            <div style="max-width:600px;margin:0 auto;">
                <div style="height:16px;background:#f3f4f6;border-radius:8px;overflow:hidden;margin-bottom:12px;">
                    <div style="height:100%;width:${overallPercentage}%;background:#34d399;border-radius:8px;transition:width 0.8s;"></div>
                </div>
                <p style="color:#666;">共完成 <strong>${totalCompleted}</strong> 节课，总计 <strong>${totalPossible}</strong> 节 (${overallPercentage}%)</p>
            </div>
        </div>
    `;
    
    area.innerHTML = html;
}

// ==================== 工具箱功能 ====================

function importData() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    
    input.onchange = function(e) {
        const file = e.target.files[0];
        if (!file) return;
        
        const reader = new FileReader();
        reader.onload = function(event) {
            try {
                const data = JSON.parse(event.target.result);
                
                if (data.courses) {
                    LESSONS.length = 0;
                    LESSONS.push(...data.courses);
                    log(`✓ 成功导入 ${data.courses.length} 个课程`);
                }
                
                if (data.flashcards) {
                    Object.assign(FLASHCARD_CONTENT, data.flashcards);
                    log(`✓ 成功导入闪卡数据`);
                }
                
                populateCourseList();
                alert('导入成功！');
                
            } catch (error) {
                console.error(error);
                alert('导入失败：文件格式错误');
                log(`✗ 导入失败: ${error.message}`);
            }
        };
        reader.readAsText(file);
    };
    
    input.click();
}

function exportData() {
    const data = {
        courses: LESSONS,
        flashcards: FLASHCARD_CONTENT,
        exportDate: new Date().toISOString(),
        version: '2.0'
    };
    
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = `courses_backup_${getTodayString()}.json`;
    a.click();
    
    URL.revokeObjectURL(url);
    log(`✓ 已导出配置文件`);
    alert('导出成功！');
}

function generateTimestamps() {
    if (!confirm('确定要为所有课程生成默认时间戳吗？')) return;
    
    let count = 0;
    for (const [id, fc] of Object.entries(FLASHCARD_CONTENT)) {
        if (fc.sentences && fc.sentences.length > 0) {
            fc.sentencesWithTimestamps = fc.sentences.map((s, i) => ({
                text: s,
                startTime: 10 + i * 5,
                endTime: 14 + i * 5,
                isEnglish: /[a-zA-Z]/.test(s)
            }));
            
            const firstEn = fc.sentencesWithTimestamps.find(s => s.isEnglish);
            if (firstEn) {
                fc.audioStartTime = firstEn.startTime;
                fc.audioEndTime = firstEn.endTime;
            }
            
            count++;
        }
    }
    
    log(`✓ 已为 ${count} 个课程生成时间戳`);
    alert(`成功生成 ${count} 个课程的时间戳！`);
}

function openEditor() {
    window.open('editor.html', '_blank', 'width=1200,height=800');
}

function batchTimeOffset() {
    const offset = prompt('请输入时间偏移量（秒）：\n正数向后偏移\n负数向前偏移', '0');
    
    if (offset === null) return;
    
    const offsetValue = parseFloat(offset);
    if (isNaN(offsetValue)) {
        alert('请输入有效数字');
        return;
    }
    
    let count = 0;
    for (const [id, fc] of Object.entries(FLASHCARD_CONTENT)) {
        if (fc.audioStartTime !== undefined) fc.audioStartTime = Math.max(0, fc.audioStartTime + offsetValue);
        if (fc.audioEndTime !== undefined) fc.audioEndTime = Math.max(0, fc.audioEndTime + offsetValue);
        
        if (fc.sentencesWithTimestamps) {
            fc.sentencesWithTimestamps.forEach(s => {
                s.startTime = Math.max(0, s.startTime + offsetValue);
                s.endTime = Math.max(0, s.endTime + offsetValue);
            });
        }
        
        count++;
    }
    
    log(`✓ 已将 ${count} 个课程时间戳偏移 ${offsetValue} 秒`);
    alert(`成功调整 ${count} 个课程的时间戳！`);
}

// ==================== 日志功能 ====================

function log(message) {
    const output = document.getElementById('log-output');
    if (!output) return;
    
    const time = new Date().toLocaleTimeString();
    output.innerHTML += `<p><span style="color:#999">[${time}]</span> ${message}</p>`;
    output.scrollTop = output.scrollHeight;
}

// ==================== 页面加载 ====================

function waitForDataAndInit(maxAttempts = 20) {
    if (LESSONS && LESSONS.length > 0) {
        console.log('[Parent] 数据已加载, LESSONS数量:', LESSONS.length);
        initParentConsole();
    } else if (maxAttempts > 0) {
        console.log('[Parent] 等待数据加载... 剩余尝试:', maxAttempts);
        setTimeout(() => waitForDataAndInit(maxAttempts - 1), 300);
    } else {
        console.warn('[Parent] 数据加载超时, 尝试强制初始化');
        initParentConsole();
    }
}

document.addEventListener('DOMContentLoaded', () => {
    waitForDataAndInit();
});
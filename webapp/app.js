let LESSONS = [];
let FLASHCARD_CONTENT = {};
let REVIEW_CARD_DATA = {};
let COURSES_CONFIG = { courses: [] };
let EBINGHAUS_INTERVALS = [1, 2, 4, 7, 15, 30];
let todayStudiedCourses = {};
let todayDateCheck = '';

let currentUser = localStorage.getItem('selectedUser') || 'user1';
let flashcardGroups = [];
let currentGroupIndex = 0;
let currentCardIndex = 0;
let currentLesson = null;
let currentFlashcardData = null;
let userList = ['user1', 'user2'];
let userDisplayNames = {};
let userDailyLimits = {};
let userCourseEnabled = {};
let userCourseReviewEnabled = {};
let currentAudioEl = null;
let reviewCardAudioEl = null;
let currentAudioPaths = [];
let currentAudioIndex = 0;
let currentUserData = null;
let reviewedCards = {};
let lessonVideoCache = {};

function getCourseOrder() {
    return COURSES_CONFIG.courses.sort((a, b) => a.order - b.order);
}

function getCourseIds() {
    const enabled = userCourseEnabled[currentUser] || {};
    return getCourseOrder().filter(c => enabled[c.id] !== false).map(c => c.id);
}

function getCourseById(courseId) {
    return COURSES_CONFIG.courses.find(c => c.id === courseId);
}

function getCourseLessons(courseId) {
    return LESSONS.filter(l => l.courseId === courseId).sort((a, b) => a.id - b.id);
}

function getCourseCompletedIds(userData, courseId) {
    return userData.lessonsCompleted.filter(l => l.courseId === courseId).map(l => l.lessonId);
}

function getCourseNextLessonId(userData, courseId) {
    const courseLessons = getCourseLessons(courseId);
    const completedIds = getCourseCompletedIds(userData, courseId);
    for (const lesson of courseLessons) {
        if (!completedIds.includes(lesson.id)) {
            return lesson.id;
        }
    }
    return null;
}

function getCourseCompletedCount(userData, courseId) {
    return getCourseCompletedIds(userData, courseId).length;
}

function getCourseTotalCount(courseId) {
    return getCourseLessons(courseId).length;
}

async function apiRequest(action, data) {
    try {
        const response = await fetch(`/api/${action}?_t=${Date.now()}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
        });
        return await response.json();
    } catch (error) {
        console.error('API请求失败:', error);
        return { success: false, message: error.message };
    }
}

async function loadCoursesConfig() {
    try {
        const response = await fetch('courses-config.json');
        COURSES_CONFIG = await response.json();
    } catch (error) {
        console.error('加载课程配置失败:', error);
    }
}

function getUserDailyLimit(userId) {
    return (userId && userDailyLimits[userId] != null) ? userDailyLimits[userId] : 1;
}

async function initUserDisplayNames() {
    const result = await apiRequest('getAllUsers', {});
    if (result.success && result.data) {
        userList = result.data.map(user => user.id);
        result.data.forEach(user => { userDisplayNames[user.id] = user.displayName; });
    } else {
        userDisplayNames = { 'user1': '小朋友', 'user2': '小朋友' };
    }
}

async function initUserDailyLimits() {
    const result = await apiRequest('getAllUsers', {});
    if (result.success && result.data) {
        result.data.forEach(user => { userDailyLimits[user.id] = user.dailyLimit; });
    }
}

async function initUserCourseSettings() {
    const ids = Object.keys(userDisplayNames).length > 0 ? Object.keys(userDisplayNames) : (userList.length > 0 ? userList : ['user1', 'user2']);
    const defaults = {};
    COURSES_CONFIG.courses.forEach(c => { defaults[c.id] = true; });
    for (const uid of ids) {
        const result = await apiRequest('getUserSettings', { userId: uid });
        if (result.success && result.data) {
            userCourseEnabled[uid] = result.data.courseEnabled || {};
            userCourseReviewEnabled[uid] = result.data.courseReviewEnabled || {};
        } else {
            userCourseEnabled[uid] = { ...defaults };
            userCourseReviewEnabled[uid] = { ...defaults };
        }
    }
}

async function loadUserData() {
    const result = await apiRequest('getUserData', { userId: currentUser });
    if (result.success && result.data) {
        currentUserData = result.data;
        return result.data;
    }
    return { lessonsCompleted: [], reviewSchedule: {}, studyHistory: [], roundRobinIndex: 0, dailyLimit: 1 };
}

function getCourseColor(courseId) {
    const course = getCourseById(courseId);
    return course ? course.color : '#34d399';
}

function getCourseIcon(courseId) {
    const course = getCourseById(courseId);
    return course ? course.icon : '📚';
}

function getCourseBadge(courseId) {
    const course = getCourseById(courseId);
    const color = course ? course.color : '#34d399';
    return `<span style="display:inline-block;background:${color};color:#fff;padding:2px 10px;border-radius:10px;font-size:12px;">${course ? course.shortName || course.name : courseId}</span>`;
}

async function generateTodayPlan() {
    const userData = await loadUserData();
    const now = new Date();
    const todayStr = now.toDateString();
    const todayPlan = { newLessons: [], reviewLessons: [] };

    const courseOrder = getCourseIds();

    if (todayDateCheck !== todayStr) {
        todayStudiedCourses = {};
        todayDateCheck = todayStr;
    }

    courseOrder.forEach(courseId => {
        const courseStudiedToday = userData.studyHistory.some(
            h => h.date === todayStr && h.type === 'new' && h.courseId === courseId
        ) || todayStudiedCourses[courseId];

        if (!courseStudiedToday) {
            const nextLessonId = getCourseNextLessonId(userData, courseId);
            if (nextLessonId !== null) {
                const lesson = LESSONS.find(l => l.id === nextLessonId);
                if (lesson) {
                    todayPlan.newLessons.push({ lesson, courseId });
                }
            }
        }
    });

    const completedLessonIds = userData.lessonsCompleted.map(l => l.lessonId);
    const sortedCompleted = [...completedLessonIds].sort((a, b) => a - b);

    const reviewEnabled = userCourseReviewEnabled[currentUser] || {};

    sortedCompleted.forEach(lessonId => {
        const schedules = userData.reviewSchedule[lessonId];
        if (Array.isArray(schedules)) {
            const pendingSchedules = schedules.filter(s => s && !s.completed);
            if (pendingSchedules.length === 0) return;
            const earliest = pendingSchedules.reduce(function(a, b) { return a.dayIndex < b.dayIndex ? a : b; });
            const scheduleCourseId = earliest.courseId || '';
            if (reviewEnabled[scheduleCourseId] === false) return;
            if (earliest.completedDate === todayStr) return;
            const scheduleDate = new Date(earliest.actualDate);
            scheduleDate.setHours(0, 0, 0, 0);
            const nowDate = new Date(now);
            nowDate.setHours(0, 0, 0, 0);
            if (nowDate >= scheduleDate) {
                const lesson = LESSONS.find(l => l.id === lessonId);
                if (lesson) {
                    todayPlan.reviewLessons.push({
                        lesson, reviewDayIndex: earliest.dayIndex || 0,
                        courseId: scheduleCourseId || lesson.courseId
                    });
                }
            }
        }
    });

    return todayPlan;
}

function renderUserButtons() {
    const container = document.getElementById('user-buttons-container');
    if (!container) return;
    const parentLink = container.querySelector('.parent-btn');
    container.innerHTML = '';
    userList.forEach(uid => {
        const btn = document.createElement('button');
        btn.id = `${uid}-btn`;
        btn.className = 'user-btn';
        btn.style.cssText = 'padding:4px 10px;font-size:0.85em;';
        btn.textContent = userDisplayNames[uid] || uid;
        btn.classList.toggle('active', currentUser === uid);
        btn.addEventListener('click', () => switchUser(uid));
        container.appendChild(btn);
    });
    if (parentLink) container.appendChild(parentLink);
}

async function renderTodayPlan() {
    try {
        const plan = await generateTodayPlan();
        const newLessonsContainer = document.getElementById('new-lessons-container');
        const reviewLessonsContainer = document.getElementById('review-lessons-container');
        if (!newLessonsContainer || !reviewLessonsContainer) return;

        if (plan.newLessons.length === 0) {
            newLessonsContainer.innerHTML = '<div style="text-align:center;padding:40px;color:#999;">今日没有新课内容</div>';
        } else {
            newLessonsContainer.innerHTML = plan.newLessons.map(item => {
                const color = getCourseColor(item.courseId);
                const badge = getCourseBadge(item.courseId);
                return `<div class="plan-item new" onclick="openLesson(${item.lesson.id})" style="border-left:4px solid ${color};">
                    <div class="plan-type">新课 | ${badge}</div>
                    <div class="lesson-title">${badge} ${item.lesson.name}</div>
                    <button class="btn btn-primary" onclick="event.stopPropagation(); openLesson(${item.lesson.id})" style="background:${color};">→ 开始学习</button>
                </div>`;
            }).join('');
        }

        if (plan.reviewLessons.length === 0) {
            reviewLessonsContainer.innerHTML = '<div style="text-align:center;padding:40px;color:#999;">今日没有复习内容</div>';
        } else {
            reviewLessonsContainer.innerHTML = plan.reviewLessons.map(item => {
                const color = getCourseColor(item.courseId);
                const badge = getCourseBadge(item.courseId);
                return `<div class="plan-item review" style="border-left:4px solid ${color};">
                    <div class="plan-type">复习 | ${badge} | 第{item.reviewDayIndex + 1}次复习</div>
                    <div class="lesson-title">${badge} ${item.lesson.name}</div>
                    <button class="btn btn-secondary" onclick="event.stopPropagation(); openFlashcardReview(${item.lesson.id})">复习</button>
                </div>`;
            }).join('');
        }
    } catch (e) {
        console.error('[renderTodayPlan ERROR]', e);
    }
}

async function markLessonCompleted(lessonId) {
    const lesson = LESSONS.find(l => l.id === lessonId);
    if (!lesson) return;
    todayStudiedCourses[lesson.courseId] = true;
    todayDateCheck = new Date().toDateString();
    await apiRequest('markLessonCompleted', { userId: currentUser, lessonId, lessonName: lesson.name, courseId: lesson.courseId, today: new Date().toDateString() });
    await renderTodayPlan();
    await renderCourseProgress();
    await renderStudyHistory();
    await renderCalendar();
    generateFlashcards();
}

function addDays(date, days) {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
}

async function markReviewCompleted(lessonId, dayIndex) {
    const lesson = LESSONS.find(l => l.id === lessonId);
    if (!lesson) return;
    await apiRequest('markReviewCompleted', { userId: currentUser, lessonId, lessonName: lesson.name, courseId: lesson.courseId, today: new Date().toDateString(), dayIndex });
    await renderTodayPlan(); await renderCourseProgress(); await renderStudyHistory(); await renderCalendar();
    generateFlashcards();
}

async function renderCourseProgress() {
    const container = document.getElementById('course-progress-container');
    if (!container) return;
    const userData = await loadUserData();
    const courseOrder = getCourseOrder();
    let html = '<div class="course-progress-grid">';
    courseOrder.forEach(course => {
        const completed = getCourseCompletedCount(userData, course.id);
        const total = getCourseTotalCount(course.id);
        const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;
        html += `<div class="course-progress-card" style="--course-color:${course.color};">
            <div class="course-progress-header"><span class="course-progress-icon">${course.icon}</span><span class="course-progress-name">${course.name}</span></div>
            <div class="course-progress-bar-container"><div class="course-progress-bar" style="width:${percentage}%;background:${course.color};"></div></div>
            <div class="course-progress-stats"><span>${completed}/${total} 节</span><span>${percentage}%</span></div>
            <div class="course-progress-detail">${(function(){
                var es = '<' + '/span>';
                return completed === 0 ? '<span style="color:#999;">尚未开始' + es : completed >= total ? '<span style="color:#059669;">全部完成' + es : '<span>下一课: ' + (getCourseNextLessonId(userData, course.id) ? 'L' + getCourseNextLessonId(userData, course.id) : '-') + es;
            })()}</div>
        </div>`;
    });
    html += '</div>';
    container.innerHTML = html;
}

async function renderStudyHistory() {
    const userData = await loadUserData();
    const historyContainer = document.getElementById('history-container');
    if (!historyContainer) return;

    const allLessons = [...userData.lessonsCompleted].sort((a, b) => a.lessonId - b.lessonId);
    const completedLessonIds = allLessons.map(l => l.lessonId);
    if (allLessons.length === 0) {
        historyContainer.innerHTML = '<div style="text-align:center;padding:40px;color:#999;">暂无学习计划</div>';
        return;
    }

    const reviewEnabled = userCourseReviewEnabled[currentUser] || {};
    const dateMap = {};

    userData.studyHistory.forEach(h => {
        if (h.type === 'review') {
            const key = `${h.date}-${h.lessonId}`;
            if (!dateMap[h.date]) dateMap[h.date] = { newLessons: [], reviews: [[], [], [], [], [], []], completedReviews: {} };
            if (!dateMap[h.date].completedReviews) dateMap[h.date].completedReviews = {};
            dateMap[h.date].completedReviews[key] = true;
        }
    });

    completedLessonIds.forEach(lessonId => {
        const firstStudy = userData.studyHistory.find(h => h.lessonId === lessonId && h.type === 'new');
        if (firstStudy) {
            const dateStr = firstStudy.date;
            if (!dateMap[dateStr]) dateMap[dateStr] = { newLessons: [], reviews: [[], [], [], [], [], []], completedReviews: {} };
            const lesson = LESSONS.find(l => l.id === lessonId);
            dateMap[dateStr].newLessons.push({ id: lessonId, completed: true, courseId: lesson ? lesson.courseId : (firstStudy.courseId || '') });
        }

        const schedules = userData.reviewSchedule[lessonId];
        if (Array.isArray(schedules)) {
            schedules.forEach((schedule, idx) => {
                if (schedule && idx < EBINGHAUS_INTERVALS.length) {
                    const scheduleCourseId = schedule.courseId || '';
                    if (reviewEnabled[scheduleCourseId] === false) return;
                    const dateStr = schedule.actualDate;
                    if (!dateMap[dateStr]) dateMap[dateStr] = { newLessons: [], reviews: [[], [], [], [], [], []], completedReviews: {} };
                    const key = `${dateStr}-${lessonId}`;
                    const isCompleted = schedule.completed || (dateMap[dateStr].completedReviews && dateMap[dateStr].completedReviews[key]);
                    const lesson = LESSONS.find(l => l.id === lessonId);
                    dateMap[dateStr].reviews[idx].push({
                        id: lessonId, completed: isCompleted, courseId: lesson ? lesson.courseId : (scheduleCourseId || '')
                    });
                }
            });
        }
    });

    const sortedDates = Object.keys(dateMap).sort((a, b) => new Date(a) - new Date(b));
    let rowNum = 1;
    const rows = sortedDates.map(dateStr => {
        const data = dateMap[dateStr];
        const date = new Date(dateStr);
        const dateDisplay = date.toLocaleDateString('zh-CN');
        const newLessonHtml = data.newLessons.length > 0 ? data.newLessons.map(item => {
            const course = getCourseById(item.courseId);
            const color = course ? course.color : '#34d399';
            return `<span style="color:${color};font-weight:600;">${getCourseIcon(item.courseId)}L${item.id}</span>`;
        }).join(', ') : '';
        const reviewCells = data.reviews.map((lessons, idx) => {
            if (lessons.length === 0) return '';
            return lessons.map(item => {
                const course = getCourseById(item.courseId);
                const color = course ? course.color : '#34d399';
                if (item.completed) return `<span style="color:#059669;text-decoration:line-through;">${getCourseIcon(item.courseId)}L${item.id}</span>`;
                return `<span style="color:${color};font-weight:600;">${getCourseIcon(item.courseId)}L${item.id}</span>`;
            }).join(',');
        });
        return { num: rowNum++, date: dateDisplay, newLesson: newLessonHtml, reviews: reviewCells };
    });

    historyContainer.innerHTML = `
        <div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:0.85em;">
        <thead style="background:#f0fdf4;">
        <tr><th style="padding:8px;border:1px solid #d1d5db;text-align:center;">序号</th>
        <th style="padding:8px;border:1px solid #d1d5db;text-align:center;">日期</th>
        <th style="padding:8px;border:1px solid #d1d5db;text-align:center;">学习内容</th>
        ${['D1','D2','D4','D7','D15','D30'].map(d => `<th style="padding:8px;border:1px solid #d1d5db;text-align:center;">${d}</th>`).join('')}
        </tr></thead><tbody>
        ${rows.map((row, idx) => {
            const reviewCellsHtml = row.reviews.map(r => {
                const hasContent = r && r.length > 0;
                return `<td style="padding:8px;border:1px solid #d1d5db;text-align:center;${hasContent ? 'background:#fef3c7;' : ''}">${r}</td>`;
            }).join('');
            return `<tr style="background:${idx % 2 === 0 ? '#ffffff' : '#f9fafb'};">
                <td style="padding:8px;border:1px solid #d1d5db;text-align:center;">${row.num}</td>
                <td style="padding:8px;border:1px solid #d1d5db;text-align:center;">${row.date}</td>
                <td style="padding:8px;border:1px solid #d1d5db;">${row.newLesson || ''}</td>
                ${reviewCellsHtml}
            </tr>`;
        }).join('')}
        </tbody></table></div>
        <div style="margin-top:16px;padding:12px;background:#f3f4f6;border-radius:8px;font-size:0.85em;color:#6b7280;">
        <div style="font-weight:700;margin-bottom:8px;">图例说明</div>
        <div>绿色删除线 - 已完成复习</div>
        </div>`;
}

async function showDebugInfo() {
    const userData = await loadUserData();
    const panel = document.getElementById('debug-info-panel');
    if (!panel) return;
    const completedAll = userData.lessonsCompleted.sort((a, b) => a.lessonId - b.lessonId);
    let html = `<div style="font-weight:600;margin-bottom:12px;">学习数据详情</div>`;
    completedAll.forEach(l => {
        const lesson = LESSONS.find(le => le.id === l.lessonId);
        const schedules = userData.reviewSchedule[l.lessonId];
        if (!schedules || !Array.isArray(schedules)) return;
        html += `<div style="margin-bottom:16px;padding:12px;background:white;border-radius:8px;border:1px solid #e9ecef;">
            <div style="font-weight:600;margin-bottom:8px;">L${l.lessonId} ${lesson ? lesson.name : ''} (${getCourseBadge(l.courseId)})</div>
            <table style="width:100%;border-collapse:collapse;font-size:0.85em;">
            <thead><tr>${['复习序号','计划日期','实际日期','状态'].map(h => `<th style="padding:8px;border:1px solid #dee2e6;text-align:left;background:#f0f4ff;">${h}</th>`).join('')}</tr></thead>
            <tbody>${schedules.map((s, idx) => {
                if (!s) return '';
                const originalDate = new Date(s.originalDate);
                const actualDate = new Date(s.actualDate);
                const isDelayed = s.originalDate !== s.actualDate;
                let status = s.completed ? '已完成' : '待复习';
                let statusColor = s.completed ? '#059669' : '#d97706';
                if (isDelayed && !s.completed) status += ` (顺延${Math.round((actualDate - originalDate) / (1000 * 60 * 60 * 24))}天`;
                return `<tr><td style="padding:8px;border:1px solid #dee2e6;">${EBINGHAUS_INTERVALS[idx] || ''}</td>
                <td style="padding:8px;border:1px solid #dee2e6;">${originalDate.toLocaleDateString('zh-CN')}</td>
                <td style="padding:8px;border:1px solid #dee2e6;${isDelayed ? 'color:#dc2626;font-weight:600;' : ''}">${actualDate.toLocaleDateString('zh-CN')}</td>
                <td style="padding:8px;border:1px solid #dee2e6;color:${statusColor};">${status}</td></tr>`;
            }).join('')}</tbody></table></div>`;
    });
    panel.innerHTML = html;
    panel.style.display = 'block';
}

function getDaysInMonth(year, month) {
    return new Date(year, month + 1, 0).getDate();
}

let calendarOffset = 0;

async function renderCalendar() {
    const calendarContainer = document.getElementById('calendar-container');
    if (!calendarContainer) return;

    const userData = await loadUserData();
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const todayMonth = today.getFullYear() * 12 + today.getMonth();
    const baseMonth = todayMonth + calendarOffset;
    const startYear = Math.floor(baseMonth / 12);
    const startMonth = baseMonth % 12;

    const dates = [];
    const monthNames = ['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月'];

    for (let m = 0; m < 2; m++) {
        const year = Math.floor((baseMonth + m) / 12);
        const month = (baseMonth + m) % 12;
        const daysInMonth = getDaysInMonth(year, month);
        for (let d = 1; d <= daysInMonth; d++) {
            dates.push(new Date(year, month, d));
        }
    }

    const reviewEnabled = userCourseReviewEnabled[currentUser] || {};
    const reviewMap = {};
    const completedLessonIds = userData.lessonsCompleted.map(l => l.lessonId);
    completedLessonIds.forEach(lessonId => {
        const schedules = userData.reviewSchedule[lessonId];
        if (Array.isArray(schedules)) {
            schedules.forEach(schedule => {
                if (schedule && !schedule.completed) {
                    const scheduleCourseId = schedule.courseId || '';
                    if (reviewEnabled[scheduleCourseId] === false) return;
                    const scheduleDate = new Date(schedule.actualDate).toDateString();
                    if (!reviewMap[scheduleDate]) reviewMap[scheduleDate] = [];
                    reviewMap[scheduleDate].push({ lessonId, dayIndex: schedule.dayIndex || 0, courseId: scheduleCourseId });
                }
            });
        }
    });

    const todayStr = today.toDateString();
    const labelMonth1 = monthNames[startMonth];
    const labelMonth2 = monthNames[(startMonth + 1) % 12];
    const labelYear2 = startMonth === 11 ? startYear + 1 : startYear;

    calendarContainer.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
            <button onclick="calendarOffset-=2;renderCalendar()" style="background:none;border:1px solid #d1d5db;border-radius:8px;padding:6px 14px;cursor:pointer;font-size:1.2em;">◀</button>
            <div style="font-size:1.1em;font-weight:700;color:#34d399;">📅 ${startYear}年{labelMonth1} - ${labelYear2}年{labelMonth2}</div>
            <button onclick="calendarOffset+=2;renderCalendar()" style="background:none;border:1px solid #d1d5db;border-radius:8px;padding:6px 14px;cursor:pointer;font-size:1.2em;">◀</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;max-width:750px;margin:0 auto;">
            ${['日','一','二','三','四','五','六'].map(d => `<div style="text-align:center;font-weight:700;color:#34d399;padding:6px 0;font-size:0.85em;">${d}</div>`).join('')}
            ${(() => { let b = ''; for (let i = 0; i < dates[0].getDay(); i++) b += '<div></div>'; return b; })()}
            ${dates.map(d => {
                const ds = d.toDateString();
                const isToday = ds === todayStr;
                const reviews = reviewMap[ds] || [];
                const hasReviews = reviews.length > 0;
                const isPast = d < today;
                let bg = '#f3f4f6', color = '#6b7280', border = '2px solid transparent', cursor = 'default';
                if (isToday) { bg = '#d1fae5'; color = '#059669'; border = '2px solid #34d399'; cursor = 'pointer'; }
                else if (hasReviews) { bg = '#fef3c7'; color = '#92400e'; cursor = 'pointer'; }
                else if (isPast) { bg = '#f9fafb'; color = '#9ca3af'; }
                return `<div onclick="showDateDetail('${ds}')" style="background:${bg};color:${color};border:${border};border-radius:8px;padding:5px 3px;text-align:center;cursor:${cursor};font-size:0.82em;min-height:42px;transition:all 0.2s;">
                    <div style="font-weight:700;">${d.getDate()}</div>
                    ${hasReviews ? `<div style="font-size:0.65em;margin-top:1px;">${reviews.length}个</div>` : ''}
                </div>`;
            }).join('')}
        </div>`;
}

async function showDateDetail(dateStr) {
    const userData = await loadUserData();
    const date = new Date(dateStr);
    const dateDisplay = date.toLocaleDateString('zh-CN');
    const reviewEnabled = userCourseReviewEnabled[currentUser] || {};
    const reviewLessons = [];
    const completedLessonIds = userData.lessonsCompleted.map(l => l.lessonId);
    completedLessonIds.forEach(lessonId => {
        const schedules = userData.reviewSchedule[lessonId];
        if (Array.isArray(schedules)) {
            schedules.forEach(schedule => {
                if (schedule && !schedule.completed) {
                    const scheduleCourseId = schedule.courseId || '';
                    if (reviewEnabled[scheduleCourseId] === false) return;
                    if (new Date(schedule.actualDate).toDateString() === dateStr) {
                        const lesson = LESSONS.find(l => l.id === lessonId);
                        if (lesson) reviewLessons.push({ lessonId, name: lesson.name, courseId: scheduleCourseId || lesson.courseId, dayIndex: schedule.dayIndex || 0 });
                    }
                }
            });
        }
    });
    const modal = document.getElementById('date-detail-modal');
    const content = document.getElementById('date-detail-content');
    if (!modal || !content) return;
    let html = `<div style="font-weight:600;margin-bottom:16px;">📅 ${dateDisplay}</div>`;
    if (reviewLessons.length === 0) {
        html += '<div style="color:#999;">该日期没有复习计划</div>';
    } else {
        html += '<div style="font-size:0.9em;color:#666;margin-bottom:12px;">复习计划：</div>';
        reviewLessons.forEach(item => {
            const course = getCourseById(item.courseId);
            const color = course ? course.color : '#34d399';
            html += `<div style="display:flex;align-items:center;gap:8px;padding:8px;background:#f8f9fa;border-radius:8px;margin-bottom:8px;">
                <span style="background:${color};color:#fff;padding:2px 10px;border-radius:10px;font-size:12px;">L${item.lessonId}</span>
                <span>${item.name}</span>
                <span style="color:#999;font-size:0.85em;">第{item.dayIndex + 1}次复习</span>
            </div>`;
        });
    }
    content.innerHTML = html;
    modal.style.display = 'block';
}

function generateFlashcards() {
    const userData = currentUserData || { lessonsCompleted: [] };
    flashcardGroups = [];
    const completedLessonIds = userData.lessonsCompleted.map(l => l.lessonId);
    var todayReviewDoneLessons = {};
    if (currentUserData && currentUserData.studyHistory) {
        var todayStr = new Date().toDateString();
        currentUserData.studyHistory.forEach(function(h) {
            if (h.type === 'review' && h.date === todayStr) {
                todayReviewDoneLessons[h.lessonId] = true;
            }
        });
    }
    completedLessonIds.forEach(lessonId => {
        if (todayReviewDoneLessons[lessonId]) return;
        const lesson = LESSONS.find(l => l.id === lessonId);
        if (!lesson) return;
        const fc = FLASHCARD_CONTENT[lessonId];
        if (!fc) return;
        const ts = fc.sentencesWithTimestamps || [];
        const perImages = fc.perLessonImages || [];
        const groupCards = [];
        const hasValidTimestamps = ts.length >= 2 && ts[0] && ts[0].text !== undefined;

        const reviewLesson = REVIEW_CARD_DATA[lessonId];

        if (hasValidTimestamps) {
            let pairIdx = 0;
            for (let i = 0; i < ts.length; i += 2) {
                const enItem = ts[i];
                const zhItem = ts[i + 1];
                if (enItem && enItem.isEnglish) {
                    var audioFilePath = '';
                    if (reviewLesson && reviewLesson.cards && reviewLesson.cards[pairIdx]) {
                        audioFilePath = reviewLesson.cards[pairIdx].audioFilePath || '';
                    }
                    groupCards.push({
                        lessonId, cardIndex: pairIdx,
                        image: perImages[pairIdx] || fc.image || '',
                        english: enItem.text, chinese: zhItem ? zhItem.text : '',
                        audioStartTime: enItem.startTime, audioEndTime: zhItem ? zhItem.endTime : enItem.endTime,
                        lessonName: lesson.name, courseId: lesson.courseId,
                        audioFilePath: audioFilePath,
                        audioPaths: reviewLesson && reviewLesson.cards && reviewLesson.cards[pairIdx] ? (reviewLesson.cards[pairIdx].audio ? reviewLesson.cards[pairIdx].audio.paths : (reviewLesson.cards[pairIdx].audioFilePath ? [reviewLesson.cards[pairIdx].audioFilePath] : [])) : []
                    });
                    pairIdx++;
                }
            }
        } else if (fc.sentences && fc.sentences.length >= 2) {
            let pairIdx = 0;
            for (let i = 0; i < fc.sentences.length; i += 2) {
                const enText = fc.sentences[i];
                const zhText = fc.sentences[i + 1] || '';
                if (/[a-zA-Z]/.test(enText)) {
                    var audioFilePath2 = '';
                    if (reviewLesson && reviewLesson.cards && reviewLesson.cards[pairIdx]) {
                        audioFilePath2 = reviewLesson.cards[pairIdx].audioFilePath || '';
                    }
                    const baseTime = 10 + pairIdx * 5;
                    groupCards.push({
                        lessonId, cardIndex: pairIdx,
                        image: perImages[pairIdx] || fc.image || '',
                        english: enText, chinese: zhText,
                        audioStartTime: baseTime, audioEndTime: baseTime + 4,
                        lessonName: lesson.name, courseId: lesson.courseId,
                        audioFilePath: audioFilePath2,
                        audioPaths: reviewLesson && reviewLesson.cards && reviewLesson.cards[pairIdx] ? (reviewLesson.cards[pairIdx].audio ? reviewLesson.cards[pairIdx].audio.paths : (reviewLesson.cards[pairIdx].audioFilePath ? [reviewLesson.cards[pairIdx].audioFilePath] : [])) : []
                    });
                    pairIdx++;
                }
            }
        }

        if (groupCards.length > 0) {
            flashcardGroups.push({ lessonId, lessonName: lesson.name, courseId: lesson.courseId, cards: groupCards });
        }
    });

    currentGroupIndex = 0;
    currentCardIndex = 0;
    updateFlashcard();
}

function updateFlashcard() {
    const container = document.getElementById('flashcard-container');
    if (!container) return;
    if (flashcardGroups.length === 0) {
        container.innerHTML = '<div style="text-align:center;padding:40px;color:#999;"><div style="font-size:3em;margin-bottom:16px;">📚</div><p style="font-size:1.1em;">暂无复习内容</p><p style="font-size:0.9em;margin-top:8px;">请先完成一些课程学习</p></div>';
        return;
    }

    const group = flashcardGroups[currentGroupIndex];
    if (!group) return;
    const totalLessons = flashcardGroups.length;
    const currentLessonNum = currentGroupIndex + 1;
    const totalCards = group.cards.length;
    const courseColor = getCourseColor(group.courseId);
    const badge = getCourseBadge(group.courseId);
    const reviewedCount = reviewedCards[group.lessonId] ? reviewedCards[group.lessonId].size : 0;
    const allCardsReviewed = reviewedCount >= totalCards;

    let cardsHtml = `<div class="flashcard-header"><div class="flashcard-header-left">
        <div class="lesson-badge" style="background:${courseColor};">L${group.lessonId}</div>
        <div class="lesson-name-text">${group.lessonName}</div>
        <div style="margin-left:8px;">${badge}</div></div>
        <div class="flashcard-header-right"><span class="group-progress">第${currentLessonNum} / ${totalLessons} 课</span>
        <span class="card-count">共${totalCards} 张卡片</span></div></div>
        <div style="margin-bottom:12px;padding:8px 16px;background:#f0f4ff;border-radius:8px;display:flex;justify-content:space-between;align-items:center;">
        <div style="display:flex;gap:16px;"><span>已复习卡片：</span>
        <div style="width:200px;height:8px;background:#dee2e6;border-radius:4px;overflow:hidden;">
        <div style="height:100%;background:${courseColor};width:${(reviewedCount / totalCards) * 100}%;"></div></div>
        <span style="font-weight:600;">${reviewedCount} / ${totalCards}</span></div>
        <div style="font-size:0.9em;">${allCardsReviewed ? '<span style="color:#059669;">所有卡片已复习</span>' : '<span style="color:#d97706;">还有 ' + (totalCards - reviewedCount) + ' 张未复习</span>'}</div></div>
        <div class="flashcard-grid">`;

    group.cards.forEach((card, idx) => {
        const isActive = idx === currentCardIndex;
        const isReviewed = reviewedCards[group.lessonId] && reviewedCards[group.lessonId].has(idx);
        var audioPathsArr = card.audioPaths || (card.audio && card.audio.paths) || (card.audioFilePath ? [card.audioFilePath] : []);
        var hasAudio = audioPathsArr.length > 0;
        var audioBtn = hasAudio ? '<button class="btn btn-audio btn-sm play-audio-btn" data-audio-paths="' + encodeURIComponent(JSON.stringify(audioPathsArr)) + '" title="播放音频">🔊</button>' : '';
        cardsHtml += `<div class="flashcard-pair ${isActive ? 'flashcard-pair-active' : ''}" onclick="event.stopPropagation();selectCard(${idx})" style="${isActive ? 'border-color:' + courseColor + ';' : ''}">
            <div class="flashcard-pair-image"><img src="${card.image}" alt="L${card.lessonId}" onerror="this.style.display='none'" /></div>
            <div class="flashcard-pair-body"><div class="pair-english">${card.english}</div>
            <div class="pair-audio-btn">${audioBtn}</div></div>
            <div class="flashcard-status">${isReviewed ? '<span style="color:#059669;">已完成</span>' : (isActive ? '<button class="btn btn-primary btn-sm" onclick="event.stopPropagation();markCardReviewed(' + group.lessonId + ',' + idx + ')">标记完成</button>' : '')}</div>
        </div>`;
    });

    cardsHtml += '</div>';
    if (allCardsReviewed) {
        cardsHtml += `<div style="margin-top:16px;text-align:center;"><button class="btn btn-success" onclick="markLessonReview()">标记该课复习完成</button></div>`;
    }
    cardsHtml += `<div style="display:flex;justify-content:space-between;margin-top:16px;">
        <button class="btn btn-secondary" onclick="prevLesson()" ${currentGroupIndex === 0 ? 'disabled' : ''}>上一课</button>
        <button class="btn btn-secondary" onclick="nextLesson()" ${currentGroupIndex >= totalLessons - 1 ? 'disabled' : ''}>下一课</button>
    </div>`;

    container.innerHTML = cardsHtml;
}

function markCardReviewed(lessonId, cardIndex) {
    if (!reviewedCards[lessonId]) reviewedCards[lessonId] = new Set();
    reviewedCards[lessonId].add(cardIndex);
    updateFlashcard();
}

function selectCard(index) {
    currentCardIndex = index;
    updateFlashcard();
    var group = flashcardGroups[currentGroupIndex];
    if (group && group.cards && group.cards[index]) {
        var card = group.cards[index];
        if (card.audioPaths && card.audioPaths.length > 0) {
            playCardAudio(card.audioPaths);
        } else if (card.audio && card.audio.paths && card.audio.paths.length > 0) {
            playCardAudio(card.audio.paths);
        } else if (card.audioFilePath) {
            playCardAudio([card.audioFilePath]);
        } else if (card.audioStartTime != null && card.audioEndTime != null) {
            playAudioWithTimes(group.lessonId, card.courseId, card.audioStartTime, card.audioEndTime);
        }
    }
}

function openFlashcardReview(lessonId) {
    var idx = flashcardGroups.findIndex(function(g) { return g.lessonId === lessonId; });
    if (idx >= 0) {
        currentGroupIndex = idx;
        currentCardIndex = 0;
        updateFlashcard();
        var section = document.getElementById('flashcard-section');
        if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

function prevLesson() {
    if (currentGroupIndex > 0) { currentGroupIndex--; currentCardIndex = 0; updateFlashcard(); }
}

function nextLesson() {
    if (currentGroupIndex < flashcardGroups.length - 1) { currentGroupIndex++; currentCardIndex = 0; updateFlashcard(); }
}

async function getOrFetchLessonVideo(lessonId, courseId) {
    if (lessonVideoCache[lessonId]) return lessonVideoCache[lessonId];
    try {
        const response = await fetch('/api/getVideoUrl', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ lessonId: lessonId, courseId: courseId || lessonId })
        });
        if (response.ok) {
            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            lessonVideoCache[lessonId] = url;
            return url;
        }
    } catch (e) {
        console.error('获取视频失败:', e);
    }
    return null;
}

function playCurrentAudio() {
    alert('\u97F3\u9891\u64AD\u653E\u5F53\u524D\u4E0D\u53EF\u7528');
}

function playAudioWithTimes(lessonId, courseId, startTime, endTime) {
    stopAudio();
    if (startTime == null || endTime == null) return;
    var audioEl = document.createElement('audio');
    audioEl.style.display = 'none';
    audioEl.controls = false;
    audioEl.preload = 'auto';
    var videoUrl = lessonVideoCache[lessonId];
    if (videoUrl) {
        audioEl.src = videoUrl;
    } else {
        fetch('/api/getVideoUrl', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ lessonId: lessonId, courseId: courseId || lessonId })
        }).then(function(r) {
            if (!r.ok) throw new Error('\u83B7\u53D6\u89C6\u9891\u5931\u8D25');
            return r.blob();
        }).then(function(blob) {
            var url = URL.createObjectURL(blob);
            lessonVideoCache[lessonId] = url;
            audioEl.src = url;
        }).catch(function(e) {
            console.error('\u83B7\u53D6\u89C6\u9891\u5931\u8D25:', e);
        });
    }
    var timeupdateHandler = function() {
        if (audioEl.currentTime >= endTime - 0.3) {
            audioEl.pause();
            var els = document.querySelectorAll('.flashcard-pair-playing');
            els.forEach(function(el) { el.classList.remove('flashcard-pair-playing'); });
        }
    };
    var endedHandler = function() {
        var els = document.querySelectorAll('.flashcard-pair-playing');
        els.forEach(function(el) { el.classList.remove('flashcard-pair-playing'); });
    };
    var errorHandler = function() {
        console.error('\u97F3\u9891\u64AD\u653E\u51FA\u9519');
        var els = document.querySelectorAll('.flashcard-pair-playing');
        els.forEach(function(el) { el.classList.remove('flashcard-pair-playing'); });
    };
    audioEl._timeupdateHandler = timeupdateHandler;
    audioEl._endedHandler = endedHandler;
    audioEl._errorHandler = errorHandler;
    audioEl.addEventListener('timeupdate', timeupdateHandler);
    audioEl.addEventListener('ended', endedHandler);
    audioEl.addEventListener('error', errorHandler);
    audioEl.addEventListener('loadedmetadata', function onLoaded() {
        audioEl.currentTime = Math.max(0, startTime);
        audioEl.play().catch(function(e) { console.error('\u64AD\u653E\u5931\u8D25:', e); });
        audioEl.removeEventListener('loadedmetadata', onLoaded);
    });
    document.body.appendChild(audioEl);
    currentAudioEl = audioEl;
}

function playLessonVideoAudio(lessonId, startTime, endTime) {
    playAudioWithTimes(lessonId, '', startTime, endTime);
}
async function markLessonReview() {
    const group = flashcardGroups[currentGroupIndex];
    if (!group) return;
    const reviewedCount = reviewedCards[group.lessonId] ? reviewedCards[group.lessonId].size : 0;
    const allCardsReviewed = reviewedCount >= group.cards.length;
    if (!allCardsReviewed) { alert('请先复习所有卡片！'); return; }
    const confirmed = confirm(`确定要标记 L${group.lessonId} ${group.lessonName} 为已复习吗？`);
    if (confirmed) { await markReviewCompleted(group.lessonId); delete reviewedCards[group.lessonId]; }
}

function openLesson(lessonId) {
    stopAudio();
    const lesson = LESSONS.find(l => l.id === lessonId);
    if (!lesson) return;
    const videoModal = document.getElementById('video-modal');
    const videoPlayer = document.getElementById('lesson-video');
    const modalTitle = document.getElementById('modal-title');
    const courseBadgeEl = document.getElementById('modal-course-badge');
    if (!videoModal || !videoPlayer || !modalTitle) return;
    modalTitle.textContent = `L${lesson.id} ${lesson.name}`;
    if (courseBadgeEl) { courseBadgeEl.innerHTML = getCourseBadge(lesson.courseId); courseBadgeEl.style.display = ''; }

    videoPlayer.style.display = '';
    videoPlayer.src = '';
    fetch('/api/getVideoUrl', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lessonId: lesson.id, courseId: lesson.courseId })
    }).then(r => {
        if (r.ok && r.headers.get('Content-Type') && r.headers.get('Content-Type').startsWith('video/')) {
            return r.blob().then(blob => {
                videoPlayer.src = URL.createObjectURL(blob);
                videoPlayer.load();
            });
        }
        videoPlayer.style.display = 'none';
    }).catch(() => {
        videoPlayer.style.display = 'none';
    });

    currentLesson = lesson;
    videoModal.style.display = 'block';
    document.getElementById('mark-complete-btn').onclick = async () => {
        await markLessonCompleted(lessonId);
        closeModal('video-modal');
    };
}

function closeModal(modalId) {
    stopAudio();
    const modal = document.getElementById(modalId);
    if (modal) modal.style.display = 'none';
    const videoPlayer = document.getElementById('lesson-video');
    if (videoPlayer) videoPlayer.pause();
}

function stopAudio() {
    if (currentAudioEl) {
        try {
            currentAudioEl.pause();
            currentAudioEl.removeEventListener('timeupdate', currentAudioEl._timeupdateHandler);
            currentAudioEl.removeEventListener('ended', currentAudioEl._endedHandler);
            currentAudioEl.removeEventListener('error', currentAudioEl._errorHandler);
            currentAudioEl.remove();
        } catch (e) {}
        currentAudioEl = null;
    }
    stopCardAudio();
}

async function switchUser(userId) {
    stopAudio();
    currentUser = userId;
    localStorage.setItem('selectedUser', userId);
    todayStudiedCourses = {};
    todayDateCheck = new Date().toDateString();
    await initUserDisplayNames();
    await initUserDailyLimits();
    await initUserCourseSettings();
    renderUserButtons();
    await renderTodayPlan();
    await renderCourseProgress();
    await renderStudyHistory();
    await renderCalendar();
    generateFlashcards();
}

document.addEventListener('DOMContentLoaded', () => {
    const now = new Date();
    const dateEl = document.getElementById('current-date');
    if (dateEl) {
        const weekdays = ['星期日','星期一','星期日','星期日','星期日','星期日','星期日'];
        const y = now.getFullYear();
        const m = now.getMonth() + 1;
        const d = now.getDate();
        const w = weekdays[now.getDay()];
        dateEl.innerHTML = '<div style="display:inline-flex;align-items:center;gap:12px;background:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:10px 24px;box-shadow:0 2px 8px rgba(52,211,153,0.08);">'
            + '<span style="font-size:1.8em;line-height:1;">📅</span>'
            + '<div style="text-align:left;"><div style="font-size:1.15em;font-weight:700;color:#374151;">' + y + '年' + m + '月' + d + '日</div>'
            + '<div style="font-size:0.85em;color:#34d399;font-weight:600;margin-top:1px;">' + w + '</div></div></div>';
    }

    loadCourses();

    document.querySelectorAll('.close').forEach(btn => {
        btn.addEventListener('click', function() { const modal = this.closest('.modal'); if (modal) closeModal(modal.id); });
    });

    window.addEventListener('click', function(e) { if (e.target.classList.contains('modal')) closeModal(e.target.id); });

    document.addEventListener('click', function(e) {
        var btn = e.target.closest('.play-audio-btn');
        if (!btn) return;
        e.stopPropagation();
        var pathsAttr = btn.getAttribute('data-audio-paths');
        if (pathsAttr) {
            try {
                var paths = JSON.parse(decodeURIComponent(pathsAttr));
                playCardAudio(paths);
            } catch (ex) {}
        } else {
            var path = btn.getAttribute('data-audio-path');
            if (path) playCardAudio(decodeURIComponent(path));
        }
    });
});


async function loadAndRenderAchievements() {
    try {
        var result = await apiRequest('getAchievements', { userId: currentUser });
        if (result.success && result.data) {
            var container = document.getElementById('achievements-container');
            if (!container) return;
            var earned = result.data.earned || [];
            var allAch = result.data.achievements || [];
            var userData = await loadUserData();
            var streak = userData.streak || 0;
            var totalCards = userData.totalCardsReviewed || 0;
            var dates = userData.studyHistory ? userData.studyHistory.map(function(h) { return h.date; }) : [];
            var studyDays = new Set(dates).size;
            var html = '<div class=\"streak-display\"><span class=\"streak-fire\">\uD83D\uDD25</span><span class=\"streak-count\">\u8FDE\u7EED\u5B66\u4E60 ' + streak + ' \u5929</span></div>';
            html += '<div class=\"achievement-stats\">\u7D2F\u8BA1\u5B66\u4E60 ' + studyDays + ' \u5929 \u00B7 \u590D\u4E60 ' + totalCards + ' \u5F20\u5361\u7247</div>';
            html += '<div class=\"achievement-grid\">';
            allAch.forEach(function(a) {
                var has = earned.indexOf(a.id) >= 0;
                html += '<div class=\"achievement-card ' + (has ? 'earned' : 'locked') + '\">';
                html += '<div class=\"achievement-icon\">' + (has ? a.icon : '\uD83D\uDD12') + '</div>';
                html += '<div class=\"achievement-name\">' + a.name + '</div>';
                html += '<div class=\"achievement-desc\">' + a.desc + '</div>';
                html += '</div>';
            });
            html += '</div>';
            container.innerHTML = html;
        }
    } catch (e) {
        console.error('[\u6210\u5C31\u52A0\u8F7D\u5931\u8D25]', e);
    }
}

async function checkNewAchievements() {
    try {
        var result = await apiRequest('getAchievements', { userId: currentUser });
        if (result.success && result.data) {
            var earned = result.data.earned || [];
            var lastEarned = sessionStorage.getItem('lastAchievements_' + currentUser);
            var lastList = lastEarned ? JSON.parse(lastEarned) : [];
            sessionStorage.setItem('lastAchievements_' + currentUser, JSON.stringify(earned));
            var newOnes = earned.filter(function(a) { return lastList.indexOf(a) < 0; });
            if (newOnes.length > 0) {
                var allAch = result.data.achievements || [];
                newOnes.forEach(function(id) {
                    var ach = allAch.find(function(a) { return a.id === id; });
                    if (ach) showAchievementPopup(ach);
                });
            }
        }
    } catch (e) {}
}

function showAchievementPopup(achievement) {
    var existing = document.querySelector('.achievement-popup-overlay');
    if (existing) existing.remove();
    var overlay = document.createElement('div');
    overlay.className = 'achievement-popup-overlay';
    overlay.innerHTML = '<div class=\"achievement-popup\">' +
        '<div class=\"achievement-popup-icon\">' + achievement.icon + '</div>' +
        '<div class=\"achievement-popup-title\">\uD83C\uDFC6 \u83B7\u5F97\u65B0\u6210\u5C31\uFF01</div>' +
        '<div class=\"achievement-popup-name\">' + achievement.name + '</div>' +
        '<div class=\"achievement-popup-desc\">' + achievement.desc + '</div>' +
        '<button class=\"btn btn-primary\" onclick=\"this.closest(\'.achievement-popup-overlay\').remove()\">\u592A\u68D2\u4E86\uFF01</button>' +
    '</div>';
    document.body.appendChild(overlay);
    setTimeout(function() { overlay.classList.add('show'); }, 10);
}

async function loadReviewCards() {
    try {
        const response = await fetch('/api/getReviewCards', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
        });
        if (response.ok) {
            const result = await response.json();
            if (result.success && result.data) {
                REVIEW_CARD_DATA = result.data;
                console.log('复习卡片数据加载完成, 共' + Object.keys(REVIEW_CARD_DATA).length + ' 课');
            }
        }
    } catch (error) {
        console.error('加载复习卡片数据失败:', error);
    }
}

function stopCardAudio() {
    currentAudioPaths = [];
    currentAudioIndex = 0;
    if (reviewCardAudioEl) {
        try {
            reviewCardAudioEl.pause();
            reviewCardAudioEl.remove();
        } catch (e) {}
        reviewCardAudioEl = null;
    }
}

function playCardAudio(audioPaths) {
    stopCardAudio();
    if (!audioPaths) return;
    if (!Array.isArray(audioPaths)) audioPaths = [audioPaths];
    if (audioPaths.length === 0) return;
    currentAudioPaths = audioPaths;
    currentAudioIndex = 0;
    playNextInQueue();
}

function playNextInQueue() {
    if (currentAudioIndex >= currentAudioPaths.length) {
        currentAudioPaths = [];
        return;
    }
    var audioFilePath = currentAudioPaths[currentAudioIndex];
    currentAudioIndex++;
    fetch('/api/serveAudio', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: audioFilePath })
    }).then(function(r) {
        if (!r.ok) { playNextInQueue(); return; }
        return r.blob();
    }).then(function(blob) {
        if (!blob) return;
        var url = URL.createObjectURL(blob);
        var audioEl = document.createElement('audio');
        audioEl.style.display = 'none';
        audioEl.src = url;
        audioEl.addEventListener('ended', function() {
            URL.revokeObjectURL(url);
            playNextInQueue();
        });
        audioEl.addEventListener('error', function() {
            URL.revokeObjectURL(url);
            playNextInQueue();
        });
        audioEl.play().catch(function(e) {
            URL.revokeObjectURL(url);
            playNextInQueue();
        });
        document.body.appendChild(audioEl);
        reviewCardAudioEl = audioEl;
    }).catch(function(e) {
        console.error('音频请求失败:', e);
        playNextInQueue();
    });
}

async function loadCourses() {
    try {
        const [courseResponse, flashcardResponse, configResponse] = await Promise.all([
            fetch('courses.json'), fetch('flashcards.json'), fetch('courses-config.json')
        ]);
        LESSONS = await courseResponse.json();
        FLASHCARD_CONTENT = await flashcardResponse.json();
        COURSES_CONFIG = await configResponse.json();
    } catch (error) {
        console.error('加载课程失败:', error);
    }
    await loadReviewCards();
    await initUserDisplayNames();
    await initUserDailyLimits();
    await initUserCourseSettings();
    renderUserButtons();
    await renderTodayPlan();
    await renderCourseProgress();
    await renderStudyHistory();
    await renderCalendar();
    generateFlashcards();
}
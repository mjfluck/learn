const fs = require('fs');
const path = require('path');
const filePath = path.join(__dirname, 'app.js');
let content = fs.readFileSync(filePath, 'utf-8');

const replacements = [
  // 1. stopCardAudio - add queue clearing
  {
    old: `function stopCardAudio() {
    if (reviewCardAudioEl) {
        try {
            reviewCardAudioEl.pause();
            reviewCardAudioEl.remove();
        } catch (e) {}
        reviewCardAudioEl = null;
    }
}`,
    new: `function stopCardAudio() {
    currentAudioPaths = [];
    currentAudioIndex = 0;
    if (reviewCardAudioEl) {
        try {
            reviewCardAudioEl.pause();
            reviewCardAudioEl.remove();
        } catch (e) {}
        reviewCardAudioEl = null;
    }
}`
  },
  // 2. playCardAudio + playNextInQueue
  {
    old: `function playCardAudio(audioFilePath) {
    stopCardAudio();
    if (!audioFilePath) return;
    fetch('/api/serveAudio', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: audioFilePath })
    }).then(function(r) {
        if (!r.ok) throw new Error('音频获取失败');
        return r.blob();
    }).then(function(blob) {
        var url = URL.createObjectURL(blob);
        var audioEl = document.createElement('audio');
        audioEl.style.display = 'none';
        audioEl.controls = false;
        audioEl.preload = 'auto';
        audioEl.src = url;
        audioEl.addEventListener('ended', function() {
            URL.revokeObjectURL(url);
        });
        audioEl.addEventListener('error', function() {
            URL.revokeObjectURL(url);
        });
        audioEl.play().catch(function(e) {
            console.error('音频播放失败:', e);
            URL.revokeObjectURL(url);
        });
        document.body.appendChild(audioEl);
        reviewCardAudioEl = audioEl;
    }).catch(function(e) {
        console.error('音频请求失败:', e);
    });
}`,
    new: `function playCardAudio(audioPaths) {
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
        if (!r.ok) throw new Error('音频获取失败');
        return r.blob();
    }).then(function(blob) {
        var url = URL.createObjectURL(blob);
        var audioEl = document.createElement('audio');
        audioEl.style.display = 'none';
        audioEl.controls = false;
        audioEl.preload = 'auto';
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
            console.error('音频播放失败:', e);
            URL.revokeObjectURL(url);
            playNextInQueue();
        });
        document.body.appendChild(audioEl);
        reviewCardAudioEl = audioEl;
    }).catch(function(e) {
        console.error('音频请求失败:', e);
        playNextInQueue();
    });
}`
  },
  // 3. generateFlashcards - first audioFilePath block
  {
    old: `                    var audioFilePath = '';
                    if (reviewLesson && reviewLesson.cards && reviewLesson.cards[pairIdx]) {
                        audioFilePath = reviewLesson.cards[pairIdx].audioFilePath || '';
                    }
                    groupCards.push({
                        lessonId, cardIndex: pairIdx,
                        image: perImages[pairIdx] || fc.image || '',
                        english: enItem.text, chinese: zhItem ? zhItem.text : '',
                        audioStartTime: enItem.startTime, audioEndTime: zhItem ? zhItem.endTime : enItem.endTime,
                        lessonName: lesson.name, courseId: lesson.courseId,
                        audioFilePath: audioFilePath
                    });`,
    new: `                    var audioFilePath = '';
                    var audioPaths = [];
                    if (reviewLesson && reviewLesson.cards && reviewLesson.cards[pairIdx]) {
                        var rc = reviewLesson.cards[pairIdx];
                        audioFilePath = rc.audioFilePath || '';
                        if (rc.audio && rc.audio.paths && rc.audio.paths.length > 0) {
                            audioPaths = rc.audio.paths;
                        } else if (audioFilePath) {
                            audioPaths = [audioFilePath];
                        }
                    }
                    groupCards.push({
                        lessonId, cardIndex: pairIdx,
                        image: perImages[pairIdx] || fc.image || '',
                        english: enItem.text, chinese: zhItem ? zhItem.text : '',
                        audioStartTime: enItem.startTime, audioEndTime: zhItem ? zhItem.endTime : enItem.endTime,
                        lessonName: lesson.name, courseId: lesson.courseId,
                        audioFilePath: audioFilePath,
                        audioPaths: audioPaths
                    });`
  },
  // 4. generateFlashcards - second audioFilePath block
  {
    old: `                    var audioFilePath2 = '';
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
                        audioFilePath: audioFilePath2
                    });`,
    new: `                    var audioFilePath2 = '';
                    var audioPaths2 = [];
                    if (reviewLesson && reviewLesson.cards && reviewLesson.cards[pairIdx]) {
                        var rc2 = reviewLesson.cards[pairIdx];
                        audioFilePath2 = rc2.audioFilePath || '';
                        if (rc2.audio && rc2.audio.paths && rc2.audio.paths.length > 0) {
                            audioPaths2 = rc2.audio.paths;
                        } else if (audioFilePath2) {
                            audioPaths2 = [audioFilePath2];
                        }
                    }
                    const baseTime = 10 + pairIdx * 5;
                    groupCards.push({
                        lessonId, cardIndex: pairIdx,
                        image: perImages[pairIdx] || fc.image || '',
                        english: enText, chinese: zhText,
                        audioStartTime: baseTime, audioEndTime: baseTime + 4,
                        lessonName: lesson.name, courseId: lesson.courseId,
                        audioFilePath: audioFilePath2,
                        audioPaths: audioPaths2
                    });`
  },
  // 5. updateFlashcard - audio button
  {
    old: `        const hasAudio = card.audioFilePath && card.audioFilePath.length > 0;
        const audioBtn = hasAudio ? \`<button class="btn btn-audio btn-sm play-audio-btn" data-audio-path="\${encodeURIComponent(card.audioFilePath)}" title="播放音频">\u{1F50A}</button>\` : '';`,
    new: `        var hasAudio = (card.audioPaths && card.audioPaths.length > 0) || (card.audioFilePath && card.audioFilePath.length > 0);
        var audioBtn = '';
        if (hasAudio) {
            var ap = card.audioPaths && card.audioPaths.length > 0 ? card.audioPaths : [card.audioFilePath];
            audioBtn = \`<button class="btn btn-audio btn-sm play-audio-btn" data-audio-paths="\${encodeURIComponent(JSON.stringify(ap))}" data-audio-path="\${encodeURIComponent(card.audioFilePath)}" title="播放音频">\u{1F50A}</button>\`;
        }`
  },
  // 6. selectCard
  {
    old: `function selectCard(index) {
    currentCardIndex = index;
    updateFlashcard();
    var group = flashcardGroups[currentGroupIndex];
    if (group && group.cards && group.cards[index]) {
        var card = group.cards[index];
        if (card.audioFilePath) {
            playCardAudio(card.audioFilePath);
        } else if (card.audioStartTime != null && card.audioEndTime != null) {
            playAudioWithTimes(group.lessonId, card.courseId, card.audioStartTime, card.audioEndTime);
        }
    }
}`,
    new: `function selectCard(index) {
    currentCardIndex = index;
    updateFlashcard();
    var group = flashcardGroups[currentGroupIndex];
    if (group && group.cards && group.cards[index]) {
        var card = group.cards[index];
        if (card.audioPaths && card.audioPaths.length > 0) {
            playCardAudio(card.audioPaths);
        } else if (card.audioFilePath) {
            playCardAudio([card.audioFilePath]);
        } else if (card.audioStartTime != null && card.audioEndTime != null) {
            playAudioWithTimes(group.lessonId, card.courseId, card.audioStartTime, card.audioEndTime);
        }
    }
}`
  },
  // 7. click event handler for play-audio-btn
  {
    old: `        var btn = e.target.closest('.play-audio-btn');
        if (!btn) return;
        e.stopPropagation();
        var path = btn.getAttribute('data-audio-path');
        if (path) playCardAudio(decodeURIComponent(path));`,
    new: `        var btn = e.target.closest('.play-audio-btn');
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
        }`
  }
];

let changed = 0;
for (const r of replacements) {
  if (content.includes(r.old)) {
    content = content.replace(r.old, r.new);
    changed++;
  } else {
    console.error('NOT FOUND: ' + r.old.substring(0, 50) + '...');
  }
}

fs.writeFileSync(filePath, content, 'utf-8');
console.log('Replacements applied: ' + changed + ' of ' + replacements.length);

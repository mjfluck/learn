# 复习卡片内容与音频匹配系统 Spec

## Why
当前 `flashcards.json`（闪卡数据）和 `review-cards.json`（复习卡片）与 `courses_content.json`（课程教学内容）和 `course_mapping.json`（媒体资源映射）之间存在数据孤岛。复习卡片只包含英文句子和图片路径，缺乏与之精确匹配的独立音频文件（MP3）。现有闪卡的音频播放依赖从视频中截取片段，精度低、体验差。需要建立一套自动化的匹配系统，将课程内容与对应的音频资源精准关联到每张复习卡片上。

## What Changes
- 新增服务器端 API `/api/getReviewCardAudio`，根据课程 ID 和卡片句子，从 `course_mapping.json` 匹配对应的 MP3 音频文件路径
- 新增 `api/getReviewCards` API，从 `courses_content.json` + `course_mapping.json` 实时生成复习卡片数据（含句子对、图片、音频路径）
- 在 `app.js` 中新增 `reviewCardData` 数据结构，替代或补充 `FLASHCARD_CONTENT`，每一张卡片包含：`{lessonId, english, chinese, image, audioFilePath, courseId}`
- 更新闪卡渲染 `updateFlashcard()`，为每张卡片添加"播放音频"按钮，点击后播放对应 MP3 文件
- 更新 `_dev/sync_cards_from_content.py`，将 `course_mapping.json` 的音频路径写入 `review-cards.json`
- 在 `flashcards.json` 中为已有课程补充 `audioFiles` 字段，记录每张卡片对应的音频文件路径
- 后端 `server.js` 新增音频文件静态服务路由，支持从 `down/course_audio/` 目录提供 MP3 文件

## Impact
- Affected specs: 闪卡复习系统、今日复习计划、日历复习计划
- Affected code:
  - `webapp/server.js` — 新增 API 和静态文件路由
  - `webapp/app.js` — `generateFlashcards()`, `updateFlashcard()`, `selectCard()`, `playCurrentAudio()`
  - `webapp/index.html` — 闪卡区域 UI 微调
  - `_dev/sync_cards_from_content.py` — 音频路径同步
  - `webapp/flashcards.json` — 新增 `audioFiles` 字段
  - `_dev/review-cards.json` — 新增 `audio` 字段

## ADDED Requirements

### Requirement: 音频文件匹配与播放
The system SHALL match each review card's English sentence to a corresponding MP3 file and play it.

#### Scenario: 句子匹配音频
- **GIVEN** 一张卡片包含英文句子 "I am a student."
- **WHEN** 系统从 `course_mapping.json` 的 `audio_original` 字段查找 `files` 数组
- **THEN** 匹配到 "I am a student.mp3"，并返回该文件的完整路径 `down/course_audio/L001/原音 (原声)/I am a student.mp3`

#### Scenario: 精确匹配失败时降级
- **GIVEN** 一张卡片的句子在 `audio_original` 中未精确匹配
- **WHEN** 系统查找 `audio_teacher` 字段
- **THEN** 系统使用 `audio_teacher` 中的文件进行模糊匹配（忽略标点差异、去除空格后匹配）

#### Scenario: 音频播放
- **WHEN** 用户点击闪卡上的"播放音频"按钮
- **THEN** 系统通过 `/api/getReviewCardAudio` 获取音频文件，使用 `<audio>` 元素播放

### Requirement: 复习卡片数据生成
The system SHALL generate review card data from `courses_content.json` and `course_mapping.json`.

#### Scenario: 实时生成
- **WHEN** 用户打开闪卡复习页面
- **THEN** 系统从 `courses_content.json` 读取课程内容（practice_en + extension_en 或 vocab_words + vocab_extensions），从 `course_mapping.json` 读取对应的音频映射
- **THEN** 每张卡片包含：英文句子、中文翻译、图片路径、音频文件路径

### Requirement: 音频服务路由
The system SHALL serve audio files from `down/course_audio/` directory.

#### Scenario: 音频文件请求
- **WHEN** 前端请求 `/api/serveAudio?path=down/course_audio/L001/原音 (原声)/I am a student.mp3`
- **THEN** 后端读取并返回该 MP3 文件
- **AND IF** 文件不存在，返回 404 和错误信息

### Requirement: 音频路径持久化
The system SHALL persist matched audio paths for performance.

#### Scenario: 批量预匹配
- **WHEN** 服务器启动或用户主动触发"同步复习卡片"
- **THEN** 系统遍历 `courses_content.json` 的所有课程，匹配音频路径
- **THEN** 将匹配结果写入 `flashcards.json`（新增 `audioFiles` 字段）

## MODIFIED Requirements

### Requirement: 闪卡渲染界面
- 原闪卡只显示英文句子和图片
- 修改后：每张卡片增加"🔊 播放音频"按钮，显示当前匹配的音频文件名
- **BREAKING**: 无

### Requirement: 复习卡片数据结构
- 原 `review-cards.json` 每张卡片结构：`{img, en}`
- 修改后：`{img, en, cn, audioOriginal, audioTeacher, lessonId}`

## REMOVED Requirements
无

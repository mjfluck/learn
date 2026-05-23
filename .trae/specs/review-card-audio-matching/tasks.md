# Tasks

- [x] Task 1: 后端 — 新增音频文件服务路由
  - 在 `server.js` 中新增 API `/api/serveAudio`，接收 `path` 参数，从 `down/course_audio/` 目录读取 MP3 文件并返回
  - 文件不存在时返回 404 和 JSON 错误信息
  - 支持跨域、正确设置 Content-Type

- [x] Task 2: 后端 — 新增音频匹配和复习卡片 API
  - 在 `server.js` 中新增 `/api/getReviewCardAudio` API
    - 接收 `lessonId` 和 `sentence` (英文句子)
    - 加载 `course_mapping.json`，查找对应课程的 `audio_original` 和 `audio_teacher`
    - 优先精确匹配，失败则模糊匹配（去标点、去空格）
    - 返回匹配的音频文件路径
  - 新增 `/api/getReviewCards` API
    - 加载 `courses_content.json` + `course_mapping.json`
    - 为每课生成完整卡片数据：`{lessonId, cards: [{en, cn, image, audioFilePath}]}`
    - 返回 JSON

- [x] Task 3: 前端 app.js — 加载复习卡片数据代替 FLASHCARD_CONTENT
  - 新增 `loadReviewCards()` 异步函数，调用 `/api/getReviewCards`
  - 修改 `generateFlashcards()`，使用新加载的 `reviewCardData`（包含音频路径）
  - 每张卡片保留原有 `audioStartTime/audioEndTime` 作为降级方案

- [x] Task 4: 前端 app.js — 闪卡添加音频播放按钮
  - 修改 `updateFlashcard()`，为每张卡片添加"🔊 播放音频"按钮（仅在 `audioFilePath` 存在时显示）
  - 按钮调用 `playCardAudio(audioFilePath)`
  - 实现 `playCardAudio()` 函数，通过 `/api/serveAudio` 获取并播放 MP3
  - 同一时间只播放一个音频，切换时停止前一个

- [x] Task 5: 同步脚本 `_dev/sync_cards_from_content.py` 增加音频路径同步
  - 在现有脚本基础上，为每张卡片匹配 `course_mapping.json` 中的音频路径
  - 写回 `_dev/review-cards.json`，卡片结构扩充为 `{img, en, cn, audioOriginal, audioTeacher}`
  - 运行脚本验证输出

- [x] Task 6: 运行验证
  - 启动服务器
  - 检查 `/api/serveAudio` 能否正确返回 MP3 文件
  - 检查 `/api/getReviewCards` 返回的卡片是否包含音频路径
  - 打开前端页面，确认闪卡显示音频按钮并能播放
  - 对照 `checklist.md` 逐项验证

# Task Dependencies
- [Task 5] 依赖于 [Task 2] 的匹配逻辑设计
- [Task 3] 依赖于 [Task 2] (需要后端 API 就绪)
- [Task 4] 依赖于 [Task 1] (需要音频服务路由就绪)
- [Task 6] 依赖于所有前置任务
- [Task 1] 和 [Task 2] 无依赖关系，可并行执行

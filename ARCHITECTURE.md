# 多课程英语学习系统 - 架构说明

## 目录结构

```
webapp/                                    ← 项目根目录
│
├── KC-jichujuxing/                        ← 课程资源：语法句型 + 词汇发音
│   ├── images/                            ← 课程配套图片
│   ├── L*.mp4                             ← 课程视频
│   └── flashcards.json                    ← 闪卡数据
│
├── KC-ziranpindu/                         ← 课程资源：自然拼读
│   └── L*.mp4
│
├── KC-huiben/                             ← 课程资源：绘本阅读
│   └── [*].mp4
│
├── webapp/                                ← 核心 Web 应用
│   ├── server.js                          ← Node.js 后端服务器 (端口 3000)
│   ├── index.html                         ← 前端主页面
│   ├── app.js / app.js_part2.js           ← 前端核心逻辑
│   ├── style.css                          ← 样式表
│   ├── parent.html / parent.js            ← 家长控制台
│   ├── editor.html                        ← 编辑器页面
│   ├── check-115-status.html              ← 115 状态检查页面
│   ├── flashcards.json                    ← 闪卡数据 (备用)
│   ├── courses-config.json                ← 课程配置 (路径/图标/模式)
│   ├── courses.json                       ← 课程列表数据
│   ├── courses/                           ← 各课程 JSON 数据
│   ├── config/                            ← 115 网盘配置
│   ├── data/                              ← SQLite 数据库 (learning.db)
│   ├── scripts/                           ← 工具脚本 (一次性使用)
│   └── docs/                              ← 项目文档
│
├── start.bat                              ← 启动脚本 (双击运行)
└── ARCHITECTURE.md                        ← 本文档
```

## 技术栈

- **后端**: Node.js (http 模块) + SQLite3
- **前端**: 原生 HTML/CSS/JavaScript
- **数据库**: SQLite (data/learning.db)
- **启动方式**: `node server.js` (推荐) 或双击 `start.bat`
- **访问地址**: http://localhost:3000

## 关键路径映射

### URL 路径 → 文件系统路径

| 前端请求 URL | 映射到的实际路径 | 说明 |
|-------------|----------------|------|
| `/kecheng/images/*.png` | `KC-jichujuxing/images/*.png` | 课程图片 |
| `/kecheng/L*.mp4` | `KC-jichujuxing/L*.mp4` | 语法/词汇视频 |
| 其他静态文件 | `webapp/` 目录下对应文件 | HTML/JS/CSS |

URL 前缀 `/kecheng/` 是后端路由抽象，实际映射由 `server.js` 中的 `KECHENG_FOLDER` 常量决定。

### 课程配置路径 (courses-config.json)

| 课程 ID | mediaPath | 实际目录 |
|---------|-----------|---------|
| grammar | `../KC-jichujuxing/` | 语法句型+词汇发音视频 |
| phonics | `../KC-ziranpindu/` | 自然拼读视频 |
| picturebook | `../KC-huiben/` | 绘本阅读视频 |

### server.js 硬编码路径常量

| 常量 | 值 | 说明 |
|------|---|------|
| `KECHENG_FOLDER` | `path.join(__dirname, '..', 'KC-jichujuxing')` | 默认课程目录 |
| `PHONICS_FOLDER` | `path.join(__dirname, '..', 'KC-ziranpindu')` | 自然拼读目录 |
| `PICTUREBOOK_FOLDER` | `path.join(__dirname, '..', 'KC-huiben')` | 绘本目录 |
| flashcards 路径 (3处) | `path.join(__dirname, 'flashcards.json')` | 闪卡数据（与前端读取同一文件） |

## 启动流程

1. `node server.js` 启动 HTTP 服务器 (端口 3000)
2. 扫描课程文件夹，建立课程文件映射
3. 连接 SQLite 数据库，初始化数据表
4. 前端加载 `index.html` → `app.js` → `courses-config.json`

## 核心功能

- 多课程并行学习 (语法/词汇/拼读/绘本)
- 艾宾浩斯遗忘曲线复习计划
- 闪卡复习系统
- 学习进度跟踪
- 日历视图
- 双用户轮询分配

## 维护注意

- 新增课程视频时，文件名需符合对应课程的 `filePattern` 规则
- 闪卡数据存放在 `KC-jichujuxing/flashcards.json`
- 一次性脚本统一放在 `webapp/scripts/` 目录
- 文档统一放在 `webapp/docs/` 目录
- 根目录只保留课程资源目录和 `start.bat`，不应有代码文件
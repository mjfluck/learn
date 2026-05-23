"""
用 python-docx 读取文稿与图片.docx，保持排版结构输出 Markdown
直接写入文件避免 PowerShell 重定向问题
"""
from docx import Document
import sys
import io

# 设置输出编码
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

doc = Document(r"C:\Users\macao\Desktop\webapp\KC-jichujuxing\文稿与图片.docx")

output_lines = []
out = output_lines.append

# 统计
lesson_count = 0
sentence_pattern_count = 0
practice_count = 0
extension_count = 0
vocab_lesson_count = 0
phonetic_count = 0

for i, para in enumerate(doc.paragraphs):
    text = para.text.strip()
    if not text:
        continue

    style_name = para.style.name if para.style else ""

    # 判断是否为课程标题（如 "001课"）
    if text.endswith('课') and len(text) <= 10:
        lesson_count += 1
        out(f"\n## {text}")
        continue

    # 纯数字 - 课程编号
    if text.isdigit() and len(text) <= 4:
        lesson_count += 1
        out(f"\n## 第 {text} 课")
        continue

    # 判断是否为分类标题
    if text in ['句型：', '句型', '练习句：', '练习句', '扩展句：', '扩展句',
                '练习词：', '练习词', '扩展词：', '扩展词',
                '练习：', '练习']:
        if '练习' in text:
            practice_count += 1
        elif '扩展' in text:
            extension_count += 1
        elif '句型' in text:
            sentence_pattern_count += 1
        out(f"\n### {text}")
        continue

    if text in ['词汇发音练习', '词汇训练课']:
        vocab_lesson_count += 1
        out(f"\n### {text}")
        continue

    # 判断是否为句型行（含音标）
    is_phonetic = '/' in text

    if is_phonetic:
        phonetic_count += 1
        out(f"> {text}")
        continue

    # 普通句子
    has_chinese = any('\u4e00' <= c <= '\u9fff' for c in text)

    if has_chinese:
        out(f"- {text}")
    else:
        out(f"- *{text}*")

# 输出统计信息
stats = f"""
---

## 文档统计

| 项目 | 数量 |
|------|------|
| 总段落数 | {len(doc.paragraphs)} |
| 总图片数 | {len(doc.inline_shapes)} |
| 课程数 | {lesson_count} |
| 句型行（含音标） | {phonetic_count} |
| 词汇发音练习课 | {vocab_lesson_count} |
"""

full_output = '\n'.join(output_lines) + stats

# 写入文件
with open(r"C:\Users\macao\Desktop\webapp\KC-jichujuxing\doc_analysis.md", "w", encoding="utf-8") as f:
    f.write(full_output)

# 同时也输出前200行到控制台看效果
print("=== 前200行预览 ===")
lines = full_output.split('\n')
for line in lines[:200]:
    print(line)
print("\n... (内容已保存到 doc_analysis.md)")

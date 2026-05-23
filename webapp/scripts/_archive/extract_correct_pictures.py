import os
import json
import zipfile
import re
from docx import Document

DOCX_PATH = r'C:\Users\macao\Desktop\webapp\kecheng\文稿与图片.docx'
OUTPUT_IMAGES_DIR = r'C:\Users\macao\Desktop\webapp\kecheng\images'
FLASHCARDS_JSON = r'C:\Users\macao\Desktop\webapp\webapp\flashcards.json'

os.makedirs(OUTPUT_IMAGES_DIR, exist_ok=True)

# --- 步骤1：提取所有图片，按自然顺序保存 ---
doc_zip = zipfile.ZipFile(DOCX_PATH)
image_files = [f for f in doc_zip.namelist() if f.startswith('word/media/')]

def natural_sort_key(s):
    parts = re.split(r'(\d+)', s)
    return [int(p) if p.isdigit() else p for p in parts]

image_files = sorted(image_files, key=natural_sort_key)
all_image_paths = []
for i, img_file in enumerate(image_files):
    img_num = i + 1
    ext = os.path.splitext(img_file)[1]
    new_name = f'image_{img_num}{ext}'
    new_path = os.path.join(OUTPUT_IMAGES_DIR, new_name)
    with open(new_path, 'wb') as f:
        f.write(doc_zip.read(img_file))
    all_image_paths.append(f'/kecheng/images/{new_name}')

print(f'成功提取{len(all_image_paths)}张图片')
doc_zip.close()

# --- 步骤2：扫描文档内容，标记空段落为图片占位 ---
doc = Document(DOCX_PATH)
all_paragraphs = []
for p in doc.paragraphs:
    text = p.text.strip()
    if text == '':
        all_paragraphs.append({'type': 'image', 'text': ''})
    else:
        all_paragraphs.append({'type': 'text', 'text': text})

# --- 步骤3：把空段落替换为图片 ---
img_index = 0
for i, p in enumerate(all_paragraphs):
    if p['type'] == 'image' and img_index < len(all_image_paths):
        all_paragraphs[i]['image'] = all_image_paths[img_index]
        img_index += 1

# --- 步骤4：解析课程和句子对 ---
current_lesson = None
lessons = {}
pending_image = None

for i, p in enumerate(all_paragraphs):
    if p['type'] == 'text':
        text = p['text']
        lesson_match = re.search(r'(\d{1,3})[课]', text)
        if lesson_match:
            current_lesson = lesson_match.group(1).lstrip('0')
            if not current_lesson:
                current_lesson = '0'
            if current_lesson not in lessons:
                lessons[current_lesson] = []
            pending_image = None
            continue
        
        if current_lesson:
            if text in ['句型：', '练习句：', '扩展句：']:
                continue
            # 检查前面的图片
            if pending_image is None and i > 0 and all_paragraphs[i-1]['type'] == 'image':
                pending_image = all_paragraphs[i-1].get('image')
            if pending_image is None and i > 1 and all_paragraphs[i-2]['type'] == 'image':
                pending_image = all_paragraphs[i-2].get('image')
            
            lessons[current_lesson].append({
                'text': text,
                'image': pending_image
            })
            pending_image = None

# --- 步骤5：生成配对的英中句对 ---
processed_lessons = {}
for lid in lessons:
    content = lessons[lid]
    pairs = []
    i = 0
    while i < len(content):
        text1 = content[i]['text']
        img1 = content[i]['image']
        is_english = bool(re.search(r'[a-zA-Z]', text1))
        if is_english:
            zh_text = ''
            if i + 1 < len(content):
                zh_text = content[i+1]['text']
            pairs.append({
                'en': text1,
                'zh': zh_text,
                'img': img1
            })
            i += 2
        else:
            i += 1
    processed_lessons[lid] = pairs

print(f"\n=== 前3个课程验证 ===")
for lid in sorted(processed_lessons.keys(), key=int)[:3]:
    pairs = processed_lessons[lid]
    print(f"\nL{lid}: {len(pairs)}对")
    for i, p in enumerate(pairs):
        print(f"  [{i+1}] 英文: {p['en']}")
        print(f"        中文: {p['zh']}")
        print(f"        图片: {p['img']}")

# --- 步骤6：更新flashcards.json ---
with open(FLASHCARDS_JSON, 'r', encoding='utf-8') as f:
    flashcards = json.load(f)

updated = 0
img_used_count = 0
for lid_str in flashcards:
    if lid_str in processed_lessons:
        pairs = processed_lessons[lid_str]
        per_lesson_images = [p['img'] for p in pairs]
        flashcards[lid_str]['perLessonImages'] = per_lesson_images
        if per_lesson_images:
            flashcards[lid_str]['image'] = per_lesson_images[0]
        updated +=1
        img_used_count += len(per_lesson_images)
        if int(lid_str) <= 5:
            print(f"\n✓ 更新L{lid_str}图片绑定: {len(per_lesson_images)}张")
            for i, img in enumerate(per_lesson_images):
                print(f"  第{i+1}句: {img}")

with open(FLASHCARDS_JSON, 'w', encoding='utf-8') as f:
    json.dump(flashcards, f, ensure_ascii=False, indent=2)

print(f"\n=== 完成 ===")
print(f"共更新{updated}个课程，使用{img_used_count}张图片")

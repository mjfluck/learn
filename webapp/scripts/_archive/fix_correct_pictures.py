import os
import json
import zipfile
import re
from docx import Document
from PIL import Image

DOCX_PATH = r'C:\Users\macao\Desktop\webapp\kecheng\文稿与图片.docx'
OUTPUT_IMAGES_DIR = r'C:\Users\macao\Desktop\webapp\kecheng\images'
FLASHCARDS_JSON = r'C:\Users\macao\Desktop\webapp\webapp\flashcards.json'

os.makedirs(OUTPUT_IMAGES_DIR, exist_ok=True)

# --- 步骤1：提取所有图片 ---
doc_zip = zipfile.ZipFile(DOCX_PATH, 'r')
image_files = [f for f in doc_zip.namelist() if f.startswith('word/media/image')]

# 按数字排序图片
def natural_sort_key(s):
    return [int(c) if c.isdigit() else c for c in re.split(r'(\d+)', s)]

image_files = sorted(image_files, key=natural_sort_key)

# 保存图片并建立索引
img_name_to_path = {}
for i, img_file in enumerate(image_files):
    img_num = i + 1
    ext = os.path.splitext(img_file)[1]
    new_name = f'image_{img_num}{ext}'
    new_path = os.path.join(OUTPUT_IMAGES_DIR, new_name)
    with open(new_path, 'wb') as f:
        f.write(doc_zip.read(img_file))
    img_name_to_path[img_file] = f'/kecheng/images/{new_name}'

print(f'共提取图片: {len(image_files)}张')
doc_zip.close()

# --- 步骤2：提取docx文本内容和图片位置关系 ---
doc = Document(DOCX_PATH)

all_content = []  # 所有内容元素（文本或图片引用）
current_img_idx = 0

for para in doc.paragraphs:
    text = para.text.strip()
    # 检查段落是否包含图片
    # 由于docx中图片通常在单独的段落中
    if not text:
        # 空段落很可能是图片占位
        all_content.append({'type': 'image', 'idx': current_img_idx})
        current_img_idx += 1
    else:
        all_content.append({'type': 'text', 'text': text})

print(f'解析出{len(all_content)}个内容元素')

# --- 步骤3：解析课程和句子配对，绑定图片 ---
current_lesson = None
lessons = {}
pending_image_for_next = None

for elem in all_content:
    if elem['type'] == 'text':
        text = elem['text']
        # 尝试匹配课程编号
        lesson_match = re.search(r'(\d{1,3})[课]', text)
        if lesson_match:
            lid = lesson_match.group(1).lstrip('0') or '0'
            current_lesson = lid
            if lid not in lessons:
                lessons[lid] = []
            continue
        
        # 如果是普通文本内容
        if current_lesson:
            # 检查是否有提前收集的图片
            if pending_image_for_next is not None:
                img_idx = pending_image_for_next
                pending_image_for_next = None
            else:
                # 查找这个文本之前最近的图片
                img_idx = None
                lessons[current_lesson].append({
                    'text': text,
                    'image': None
                })
            # 添加文本内容
            lessons[current_lesson].append({
                'text': text,
                'image': f'/kecheng/images/image_{img_idx+1}.png' if img_idx is not None else None
            })
        
    elif elem['type'] == 'image':
        # 图片：要么分配给上一个句子，要么暂存给下一个句子
        if current_lesson and lessons[current_lesson]:
            lessons[current_lesson][-1]['image'] = f'/kecheng/images/image_{elem["idx"]+1}.png'
        else:
            pending_image_for_next = elem['idx']

# --- 步骤4：生成正确的句子配对 + 图片映射 ---
processed_lessons = {}

for lid in lessons:
    # 清理内容，只保留有英文的句子
    cleaned = []
    for item in lessons[lid]:
        text = item['text']
        if text in ['句型', '练习句', '扩展句']:
            continue
        cleaned.append(item)
    
    # 配对英文+中文
    pairs = []
    i = 0
    while i < len(cleaned):
        item = cleaned[i]
        text = item['text']
        is_english = bool(re.search(r'[a-zA-Z]', text))
        if is_english:
            # 尝试取当前句和下一句
            en_text = text
            zh_text = ''
            en_img = item['image']
            if i + 1 < len(cleaned):
                zh_text = cleaned[i+1]['text']
            pairs.append({
                'en': en_text,
                'zh': zh_text,
                'img': en_img
            })
            i += 2
        else:
            i += 1
    processed_lessons[lid] = pairs

print(f'\n解析后的课程:')
for lid in sorted(processed_lessons.keys(), key=int)[:3]:
    print(f'  L{lid} ({len(processed_lessons[lid])}对)')
    for p in processed_lessons[lid][:2]:
        print(f'    {p["en"][:20]}... -> {p["img"]}')

# --- 步骤5：更新flashcards.json ---
with open(FLASHCARDS_JSON, 'r', encoding='utf-8') as f:
    flashcards = json.load(f)

updated_count = 0
img_counter = 0

for lid_str in flashcards:
    if lid_str in processed_lessons:
        fc = flashcards[lid_str]
        pairs = processed_lessons[lid_str]
        per_images = []
        for p in pairs:
            if p['img']:
                per_images.append(p['img'])
            else:
                # 如果没有匹配到图片，用备用方案
                per_images.append(f'/kecheng/images/image_{img_counter+1}.png')
                img_counter +=1
        fc['perLessonImages'] = per_images
        if per_images:
            fc['image'] = per_images[0]
        updated_count +=1
        if int(lid_str) <= 5:
            print(f'\n  L{lid_str}图片绑定: {len(per_images)}张')
            for i, (p, img) in enumerate(zip(pairs, per_images)):
                print(f'    第{i+1}句: {p["en"][:20]} -> {img}')

with open(FLASHCARDS_JSON, 'w', encoding='utf-8') as f:
    json.dump(flashcards, f, ensure_ascii=False, indent=2)

print(f'\n完成！更新了{updated_count}个课程')

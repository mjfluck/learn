import os
import json
import zipfile
import re
from docx import Document

DOCX_PATH = r'C:\Users\macao\Desktop\webapp\kecheng\文稿与图片.docx'
OUTPUT_DIR = r'C:\Users\macao\Desktop\webapp\kecheng\images'
FLASHCARDS_JSON = r'C:\Users\macao\Desktop\webapp\webapp\flashcards.json'

os.makedirs(OUTPUT_DIR, exist_ok=True)

doc = Document(DOCX_PATH)

image_list = []
with zipfile.ZipFile(DOCX_PATH, 'r') as z:
    for file_info in z.infolist():
        if file_info.filename.startswith('word/media/'):
            ext = os.path.splitext(file_info.filename)[1] or '.png'
            img_name = f'img_{len(image_list)+1}{ext}'
            img_path = os.path.join(OUTPUT_DIR, img_name)
            with z.open(file_info.filename) as src, open(img_path, 'wb') as dst:
                dst.write(src.read())
            image_list.append(f'/kecheng/images/{img_name}')

print(f'提取 {len(image_list)} 张图片')

paragraphs = doc.paragraphs
lesson_image_map = {}
lesson_pairs_map = {}
current_lesson = None

for para in paragraphs:
    text = para.text.strip()
    if not text:
        continue

    lesson_match = re.match(r'第?(\d+)\s*课', text)
    if lesson_match:
        lid = str(int(lesson_match.group(1)))
        if current_lesson and lesson_pairs_map.get(current_lesson):
            lesson_image_map[current_lesson] = {
                'totalPairs': len(lesson_pairs_map[current_lesson])
            }
        current_lesson = lid
        lesson_pairs_map[lid] = []
        print(f'课程 L{lid}')
        continue

    if current_lesson:
        is_english = bool(re.search(r'[a-zA-Z]', text))
        if is_english:
            lesson_pairs_map[current_lesson].append(text)

if current_lesson and lesson_pairs_map.get(current_lesson):
    lesson_image_map[current_lesson] = {
        'totalPairs': len(lesson_pairs_map[current_lesson])
    }

print('\n=== 课程图片分布 ===')
total_pairs = 0
for lid in sorted(lesson_image_map.keys(), key=int):
    pairs = lesson_image_map[lid]['totalPairs']
    total_pairs += pairs
    print(f'L{lid}: {pairs} 个句子对')

print(f'\n总计: {len(lesson_image_map)} 个课程, {total_pairs} 个句子对')
print(f'图片 {len(image_list)} / 句子对 {total_pairs} = {len(image_list)/max(1,total_pairs):.2f}')

img_idx = 0
with open(FLASHCARDS_JSON, 'r', encoding='utf-8') as f:
    flashcards = json.load(f)

updated = 0
for lid in sorted(lesson_pairs_map.keys(), key=int):
    pairs = lesson_pairs_map[lid]
    lid_str = str(lid)
    
    if lid_str not in flashcards:
        continue
    
    per_lesson_imgs = []
    for i in range(len(pairs)):
        if img_idx < len(image_list):
            per_lesson_imgs.append(image_list[img_idx])
            img_idx += 1
        else:
            per_lesson_imgs.append('')
    
    flashcards[lid_str]['perLessonImages'] = per_lesson_imgs
    flashcards[lid_str]['image'] = per_lesson_imgs[0] if per_lesson_imgs else ''
    updated += 1
    
    if updated <= 5:
        print(f'L{lid}: {len(pairs)}对 -> {[img.split("/")[-1] for img in per_lesson_imgs[:3]]}...')

print(f'\n更新了 {updated} 个课程的图片映射')
with open(FLASHCARDS_JSON, 'w', encoding='utf-8') as f:
    json.dump(flashcards, f, ensure_ascii=False, indent=2)

print('完成!')

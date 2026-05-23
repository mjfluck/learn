import os
import json
import re
from docx import Document

DOCX_PATH = r'C:\Users\macao\Desktop\webapp\kecheng\文稿与图片.docx'
FLASHCARDS_JSON = r'C:\Users\macao\Desktop\webapp\webapp\flashcards.json'
IMAGES_DIR = r'C:\Users\macao\Desktop\webapp\kecheng\images'

image_files = sorted([f for f in os.listdir(IMAGES_DIR) if f.endswith(('.png', '.jpg', '.jpeg'))])
image_paths = [f'/kecheng/images/{f}' for f in image_files]
print(f'图片文件: {len(image_paths)} 个')

doc = Document(DOCX_PATH)

paragraphs = doc.paragraphs

def split_sentences(text):
    sentences = []
    temp = ''
    for char in text:
        temp += char
        if char in '。.!?' and len(temp) > 2:
            sentences.append(temp.strip())
            temp = ''
    if temp.strip():
        sentences.append(temp.strip())
    return sentences

lesson_map = {}
current_lesson = None
all_lessons_content = []

for para in paragraphs:
    text = para.text.strip()
    if not text:
        continue

    lesson_match = re.match(r'第?(\d+)\s*课', text)
    if lesson_match:
        if current_lesson:
            lesson_map[current_lesson] = all_lessons_content
        current_lesson = int(lesson_match.group(1))
        all_lessons_content = []
        print(f'\n发现课程 L{current_lesson}')
        continue

    if current_lesson:
        all_lessons_content.append(text)

if current_lesson:
    lesson_map[current_lesson] = all_lessons_content

print(f'\n共 {len(lesson_map)} 个课程')

def parse_lesson_content(content_list):
    pairs = []
    i = 0
    while i < len(content_list):
        line = content_list[i].strip()
        is_english = bool(re.search(r'[a-zA-Z]', line))
        is_main_pattern = re.match(r'I\s*am\s*a\.{3}', line, re.IGNORECASE)
        is_structure = '句型' in line or '扩展句' in line or '练习句' in line

        if is_main_pattern or is_structure:
            i += 1
            continue

        if is_english and not is_structure:
            english = line
            chinese = ''
            if i + 1 < len(content_list):
                next_line = content_list[i + 1].strip()
                if not bool(re.search(r'[a-zA-Z]', next_line)) and next_line:
                    chinese = next_line
                    i += 1
            pairs.append({'en': english, 'zh': chinese})
            print(f'  配对: {english[:30]} -> {chinese[:20]}')
        i += 1

    return pairs

print('\n=== 解析所有课程 ===')
all_lesson_pairs = {}
for lid in sorted(lesson_map.keys()):
    pairs = parse_lesson_content(lesson_map[lid])
    all_lesson_pairs[lid] = pairs
    print(f'L{lid}: {len(pairs)} 个配对')

with open(FLASHCARDS_JSON, 'r', encoding='utf-8') as f:
    flashcards = json.load(f)

img_idx = 0
updated = 0
for lid in sorted(all_lesson_pairs.keys()):
    pairs = all_lesson_pairs[lid]
    lid_str = str(lid)

    if lid_str not in flashcards:
        print(f'L{lid} 不在 flashcards.json 中，跳过')
        continue

    per_images = []
    for i in range(len(pairs)):
        if img_idx < len(image_paths):
            per_images.append(image_paths[img_idx])
            img_idx += 1
        else:
            per_images.append('')

    flashcards[lid_str]['sentences'] = []
    flashcards[lid_str]['chinese'] = []
    flashcards[lid_str]['sentencesWithTimestamps'] = []

    base_time = 10
    interval = 5
    duration = 4

    for i, pair in enumerate(pairs):
        flashcards[lid_str]['sentences'].append(pair['en'])
        flashcards[lid_str]['sentences'].append(pair['zh'])
        flashcards[lid_str]['chinese'].append(pair['zh'])

        start_en = base_time + i * interval
        end_en = start_en + duration
        start_zh = end_en
        end_zh = start_zh + duration

        flashcards[lid_str]['sentencesWithTimestamps'].append({
            'text': pair['en'],
            'startTime': start_en,
            'endTime': end_en,
            'isEnglish': True
        })
        flashcards[lid_str]['sentencesWithTimestamps'].append({
            'text': pair['zh'],
            'startTime': start_zh,
            'endTime': end_zh,
            'isEnglish': False
        })

    flashcards[lid_str]['perLessonImages'] = per_images
    flashcards[lid_str]['image'] = per_images[0] if per_images else ''

    updated += 1
    print(f'L{lid}: {len(pairs)} 对, 图片: {[p.split("/")[-1] for p in per_images[:3]]}...')

with open(FLASHCARDS_JSON, 'w', encoding='utf-8') as f:
    json.dump(flashcards, f, ensure_ascii=False, indent=2)

print(f'\n完成! 更新了 {updated} 个课程, 使用了 {img_idx} 张图片')

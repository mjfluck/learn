import os
import json
import re

FLASHCARDS_JSON = r'C:\Users\macao\Desktop\webapp\webapp\flashcards.json'
IMAGES_DIR = r'C:\Users\macao\Desktop\webapp\kecheng\images'

def natural_sort_key(s):
    return [int(c) if c.isdigit() else c.lower() for c in re.split(r'(\d+)', s)]

image_files = sorted(
    [f for f in os.listdir(IMAGES_DIR) if f.lower().endswith(('.png', '.jpg', '.jpeg'))],
    key=natural_sort_key
)
image_paths = [f'/kecheng/images/{f}' for f in image_files]
print(f'图片总数: {len(image_paths)}')
print(f'前20个: {[p.split("/")[-1] for p in image_paths[:20]]}')

with open(FLASHCARDS_JSON, 'r', encoding='utf-8') as f:
    flashcards = json.load(f)

course_img_start = {}
img_idx = 0

for lid in sorted(flashcards.keys(), key=int):
    fc = flashcards[lid]
    pairs_count = len(fc.get('sentencesWithTimestamps', [])) // 2
    if pairs_count == 0:
        continue
    course_img_start[lid] = img_idx
    per_images = []
    for i in range(pairs_count):
        if img_idx < len(image_paths):
            per_images.append(image_paths[img_idx])
            img_idx += 1
        else:
            per_images.append('')
    fc['perLessonImages'] = per_images
    fc['image'] = per_images[0] if per_images else ''

print(f'\n图片分配:')
for lid in sorted(course_img_start.keys(), key=int)[:5]:
    fc = flashcards[lid]
    pairs = len(fc.get('sentencesWithTimestamps', [])) // 2
    start = course_img_start[lid]
    imgs = [p.split('/')[-1] for p in fc.get('perLessonImages', [])]
    print(f'  L{lid}: 从image_{start+1}开始, {pairs}对 -> {imgs}')

with open(FLASHCARDS_JSON, 'w', encoding='utf-8') as f:
    json.dump(flashcards, f, ensure_ascii=False, indent=2)

print(f'\n完成! 分配了 {img_idx} 张图片')

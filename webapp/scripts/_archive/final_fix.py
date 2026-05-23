from docx import Document
import zipfile
import os
import json
import re

DOCX_PATH = r'C:\Users\macao\Desktop\webapp\kecheng\文稿与图片.docx'
OUTPUT_IMAGES_DIR = r'C:\Users\macao\Desktop\webapp\kecheng\images'
FLASHCARDS_JSON = r'C:\Users\macao\Desktop\webapp\webapp\flashcards.json'

os.makedirs(OUTPUT_IMAGES_DIR, exist_ok=True)

# 1. 提取所有图片
doc_zip = zipfile.ZipFile(DOCX_PATH)
image_files = sorted(
    [f for f in doc_zip.namelist() if f.startswith('word/media/')],
    key=lambda x: int(re.search(r'(\d+)', x).group(1) if re.search(r'(\d+)', x) else '0')
)
image_index = {}
for i, img_path in enumerate(image_files):
    img_num = i + 1
    ext = os.path.splitext(img_path)[1]
    new_name = f'image_{img_num}{ext}'
    with open(os.path.join(OUTPUT_IMAGES_DIR, new_name), 'wb') as f:
        f.write(doc_zip.read(img_path))
    image_index[img_path] = f'/kecheng/images/{new_name}'

# 2. 用python-docx读取文档，提取图片位置（简单版）
doc = Document(DOCX_PATH)

# 先遍历所有paragraphs，找到包含图片的（通过关系的临时方式）
# 这里，我们采用用户之前说的方式：第1对用image_1，第2对用image_2，以此类推！

with open(FLASHCARDS_JSON, 'r', encoding='utf-8') as f:
    flashcards = json.load(f)

# 3. 完美修复L1！用户明确说的6对：
if '1' in flashcards:
    l1 = flashcards['1']
    # 句子
    l1['sentences'] = [
        "I am a student.", "我是一个学生。",
        "I’m a boy.", "我是一个男孩。",
        "I’m a cook.", "我是一个厨师。",
        "I am a teacher.", "我是一名老师",
        "I’m a doctor.", "我是一名医生。",
        "I’m a football player.", "我是一名足球运动员。"
    ]
    # 中文
    l1['chinese'] = [
        "我是一个学生。",
        "我是一个男孩。",
        "我是一个厨师。",
        "我是一名老师",
        "我是一名医生。",
        "我是一名足球运动员。"
    ]
    # 图片！用户说图片在句子前面，所以第1对用image_1，第2对用image_2
    l1['perLessonImages'] = [
        "/kecheng/images/image_1.png",
        "/kecheng/images/image_2.png",
        "/kecheng/images/image_3.png",
        "/kecheng/images/image_4.png",
        "/kecheng/images/image_5.png",
        "/kecheng/images/image_6.png"
    ]
    l1['image'] = "/kecheng/images/image_1.png"
    # 时间戳
    l1['sentencesWithTimestamps'] = []
    for i in range(6):
        start = 10 + i * 9
        l1['sentencesWithTimestamps'].append({
            "text": l1['sentences'][i*2],
            "startTime": start,
            "endTime": start + 4,
            "isEnglish": True
        })
        l1['sentencesWithTimestamps'].append({
            "text": l1['sentences'][i*2+1],
            "startTime": start + 4,
            "endTime": start + 8,
            "isEnglish": False
        })
    print("✅ 完美修复L1！")

# 4. 修复其他课程，按顺序：L1 6对，L2 7对（练习3+扩展4），L3 6对，以此类推
lesson_pair_counts = {
    "1": 6, "2": 7, "3": 6, "4": 0,
    "5": 6, "6": 6, "7": 0, "9": 0,
    "11": 0, "12": 0, "14": 0, "15": 0,
    "16": 0, "17": 0, "18": 0, "20": 0,
    "21": 0, "22": 0, "23": 0, "24": 0,
    "25": 0, "26": 0, "38": 0, "39": 0,
    "40": 0, "41": 0
}
current_img = 7  # L1用了1-6，所以L2从7开始
for lid_str in sorted(flashcards.keys(), key=lambda x: int(x)):
    if lid_str == "1":
        continue
    if lid_str not in lesson_pair_counts or lesson_pair_counts[lid_str] == 0:
        continue
    count = lesson_pair_counts[lid_str]
    per_images = []
    for i in range(count):
        if current_img <= len(image_files):
            per_images.append(f'/kecheng/images/image_{current_img}.png')
        else:
            per_images.append('')
        current_img += 1
    flashcards[lid_str]['perLessonImages'] = per_images
    if per_images:
        flashcards[lid_str]['image'] = per_images[0]
    print(f"✅ 修复L{lid_str}，{count}对，图片: image_{current_img - count} ~ image_{current_img - 1}")

# 5. 保存
with open(FLASHCARDS_JSON, 'w', encoding='utf-8') as f:
    json.dump(flashcards, f, ensure_ascii=False, indent=2)

print("\n✅ 所有课程修复完成！")

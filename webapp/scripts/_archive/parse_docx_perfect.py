import os
import json
import zipfile
import re
import xml.etree.ElementTree as ET

DOCX_PATH = r'C:\Users\macao\Desktop\webapp\kecheng\文稿与图片.docx'
OUTPUT_IMAGES_DIR = r'C:\Users\macao\Desktop\webapp\kecheng\images'
FLASHCARDS_JSON = r'C:\Users\macao\Desktop\webapp\webapp\flashcards.json'

os.makedirs(OUTPUT_IMAGES_DIR, exist_ok=True)

# 1. 提取并保存所有图片，按文件名排序
doc_zip = zipfile.ZipFile(DOCX_PATH)

# 先获取关系文件，建立embed ID → image路径
rel_path = None
if 'word/_rels/document.xml.rels' in doc_zip.namelist():
    rel_content = doc_zip.read('word/_rels/document.xml.rels')
    rel_root = ET.fromstring(rel_content)
    namespaces = {
        'r': 'http://schemas.openxmlformats.org/package/2006/relationships'
    }
    embed_map = {}
    for rel in rel_root.findall('r:Relationship', namespaces):
        rid = rel.get('Id')
        target = rel.get('Target')
        if target.startswith('media/'):
            embed_map[rid] = target

# 保存图片，建立自然排序的索引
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

# 2. 解析document.xml，找到所有段落的顺序（图片或文本）
xml_content = doc_zip.read('word/document.xml')
root = ET.fromstring(xml_content)
w_ns = {
    'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    'a': 'http://schemas.openxmlformats.org/drawingml/2006/main',
    'wp': 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing'
}

paras = root.findall('.//w:p', w_ns)
all_elements = []
for para in paras:
    # 检查是否有图片
    blips = para.findall('.//a:blip', w_ns)
    has_image = False
    for blip in blips:
        rid = blip.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed')
        if rid in embed_map:
            img_path = embed_map[rid]
            if img_path in image_index:
                all_elements.append({'type': 'image', 'path': image_index[img_path]})
                has_image = True
                break
    if has_image:
        continue
    # 没有图片，取文本
    text = ''.join([t.text or '' for t in para.findall('.//w:t', w_ns)]).strip()
    if text:
        all_elements.append({'type': 'text', 'text': text})

doc_zip.close()

# 3. 解析课程边界，分组
current_lesson = None
lessons = {}
lesson_elements = []
for elem in all_elements:
    if elem['type'] == 'text' and '课' in elem['text']:
        # 找到课程标题
        match = re.search(r'(\d+)', elem['text'])
        if match:
            if current_lesson is not None and len(lesson_elements) > 0:
                lessons[current_lesson] = lesson_elements.copy()
            current_lesson = match.group(1)
            lesson_elements = []
            continue
    if current_lesson is not None:
        lesson_elements.append(elem)
if current_lesson is not None and len(lesson_elements) > 0:
    lessons[current_lesson] = lesson_elements

# 4. 对每个课程，配对：图片 → 英文 → 中文
processed_lessons = {}
for lid_str in lessons:
    elements = lessons[lid_str]
    pairs = []
    i = 0
    while i < len(elements):
        # 找图片
        img = None
        while i < len(elements) and elements[i]['type'] == 'image':
            img = elements[i]['path']
            i += 1
        # 找英文
        en_text = None
        while i < len(elements) and elements[i]['type'] == 'text':
            text = elements[i]['text']
            if re.search(r'[a-zA-Z]', text) and '课' not in text and '句型' not in text and '练习' not in text and '扩展' not in text:
                en_text = text
                i += 1
                break
            i += 1
        # 找中文
        zh_text = None
        while i < len(elements) and elements[i]['type'] == 'text':
            text = elements[i]['text']
            if not re.search(r'[a-zA-Z]', text) and '课' not in text and '句型' not in text and '练习' not in text and '扩展' not in text:
                zh_text = text
                i += 1
                break
            i += 1
        if en_text:
            pairs.append({'en': en_text, 'zh': zh_text or '', 'img': img})

    # 取前6对（避免重复内容）
    if len(pairs) > 6:
        pairs = pairs[:6]
    processed_lessons[lid_str] = pairs

# 5. 验证打印
print('=== L1验证内容 ===')
for i, p in enumerate(processed_lessons.get('1', [])):
    print(f'第{i+1}对:')
    print(f'  图片: {p["img"]}')
    print(f'  英文: {p["en"]}')
    print(f'  中文: {p["zh"]}')
    print()

# 6. 更新flashcards.json
with open(FLASHCARDS_JSON, 'r', encoding='utf-8') as f:
    flashcards = json.load(f)

updated = 0
for lid_str in flashcards:
    if lid_str in processed_lessons:
        pairs = processed_lessons[lid_str]
        # 更新flashcards中的内容
        per_images = []
        sentences = []
        for p in pairs:
            per_images.append(p['img'])
            sentences.append(p['en'])
            sentences.append(p['zh'])
        flashcards[lid_str]['perLessonImages'] = per_images
        if per_images:
            flashcards[lid_str]['image'] = per_images[0]
        flashcards[lid_str]['sentences'] = sentences
        # 重新生成时间戳
        ts_list = []
        for i in range(len(pairs)):
            ts_list.append({
                'text': pairs[i]['en'],
                'startTime': 10 + i * 9,
                'endTime': 10 + i * 9 + 4,
                'isEnglish': True
            })
            ts_list.append({
                'text': pairs[i]['zh'],
                'startTime': 10 + i * 9 + 4,
                'endTime': 10 + i * 9 + 8,
                'isEnglish': False
            })
        flashcards[lid_str]['sentencesWithTimestamps'] = ts_list
        updated += 1

with open(FLASHCARDS_JSON, 'w', encoding='utf-8') as f:
    json.dump(flashcards, f, ensure_ascii=False, indent=2)

print(f'\n完成！更新了{updated}个课程！')

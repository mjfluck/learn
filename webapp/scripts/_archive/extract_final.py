import os
import json
import zipfile
import re
import xml.etree.ElementTree as ET

DOCX_PATH = r'C:\Users\macao\Desktop\webapp\kecheng\文稿与图片.docx'
OUTPUT_IMAGES_DIR = r'C:\Users\macao\Desktop\webapp\kecheng\images'
FLASHCARDS_JSON = r'C:\Users\macao\Desktop\webapp\webapp\flashcards.json'

os.makedirs(OUTPUT_IMAGES_DIR, exist_ok=True)

# --- 步骤1：解析doc.xml和提取关系---
doc_zip = zipfile.ZipFile(DOCX_PATH)

# 先提取所有图片到对应ID
blip_map = {}
img_idx = 0
for file_name in doc_zip.namelist():
    if file_name.startswith('word/media/image'):
        img_idx +=1
        ext = os.path.splitext(file_name)[1]
        new_name = f'image_{img_idx}{ext}'
        save_path = os.path.join(OUTPUT_IMAGES_DIR, new_name)
        with open(save_path, 'wb') as f:
            f.write(doc_zip.read(file_name))
        # 从关系文件找ID映射
        rel_path = None
        if 'word/_rels/document.xml.rels' in doc_zip.namelist():
            rel_xml = doc_zip.read('word/_rels/document.xml.rels')
            tree = ET.fromstring(rel_xml)
            for rel in tree.findall('.//{http://schemas.openxmlformats.org/package/2006/relationships}Relationship'):
                if rel.get('Target') == 'media/' + os.path.basename(file_name):
                    rid = rel.get('Id')
                    blip_map[rid] = f'/kecheng/images/{new_name}'
                    break

print(f'共提取{img_idx}张图片')

# --- 解析document.xml找到图片和文本的顺序 ---
xml_content = doc_zip.read('word/document.xml')
root = ET.fromstring(xml_content)
w_namespace = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}

all_elements = []
paras = root.findall('.//w:p', w_namespace)

for p in paras:
    # 找图片
    blips = p.findall('.//{http://schemas.openxmlformats.org/drawingml/2006/main}blip', {
        'a': 'http://schemas.openxmlformats.org/drawingml/2006/main'
    })
    image_path = None
    if blips:
        embed = blips[0].get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed')
        if embed in blip_map:
            image_path = blip_map[embed]
        all_elements.append({'type': 'image', 'image': image_path})
        continue
    # 找文本
    text = ''.join(node.text or '' for node in p.findall('.//w:t', w_namespace)).strip()
    if text:
        all_elements.append({'type': 'text', 'text': text})

print(f'解析出{len(all_elements)}个元素')

doc_zip.close()

# --- 步骤3：找到课程边界并配对 ---
lessons = {}
current_lesson = None
elements_after_course_title = []

for elem in all_elements:
    if elem['type'] == 'text':
        text = elem['text']
        lesson_match = re.search(r'(\d{1,3})[课]', text)
        if lesson_match:
            lid = lesson_match.group(1).lstrip('0') or '0'
            current_lesson = lid
            if lid not in lessons:
                lessons[lid] = []
            elements_after_course_title = []
            continue
        if current_lesson:
            elements_after_course_title.append(elem)

# --- 对每个课程解析前半部分（跳过重复后半）---
processed_lessons = {}

for lid in lessons:
    elements = lessons[lid] or elements_after_course_title if elements_after_course_title else []
    pairs = []
    i = 0
    # 跳过标题行直到找到第一个练习句
    while i < len(elements) and elements[i]['type'] == 'text':
        if elements[i]['text'] in ['句型：', '练习句：', '扩展句：']:
            i +=1
            break
        if re.search(r'[a-zA-Z]+.*\/.*\/', elements[i]['text']):  # 带音标的句型介绍
            i +=1
            break
        i +=1
    
    pending_image = None
    
    while i < len(elements):
        elem = elements[i]
        if elem['type'] == 'image':
            pending_image = elem['image']
            i +=1
            continue
        if elem['type'] == 'text':
            text = elem['text']
            is_english = bool(re.search(r'[a-zA-Z]', text))
            if is_english:
                zh_text = ''
                # 取下一个文本作为中文
                if i + 1 < len(elements) and elements[i+1]['type'] == 'text':
                    zh_text = elements[i+1]['text']
                pairs.append({
                    'en': text,
                    'zh': zh_text,
                    'img': pending_image
                })
                i +=2
                pending_image = None
            else:
                i +=1
        else:
            i +=1
    # 取前一半（排除重复）
    if len(pairs) >= 6:
        pairs = pairs[:len(pairs)//2 if len(pairs)>=12 else len(pairs)]
    processed_lessons[lid] = pairs

# --- 打印验证 ---
print(f"\n=== L1验证结果 ===")
for i, p in enumerate(processed_lessons.get('1', [])):
    print(f"[{i+1}] {p['en']}")
    print(f"    {p['zh']}")
    print(f"    {p['img']}")
    print()

# --- 步骤5：更新flashcards.json ---
with open(FLASHCARDS_JSON, 'r', encoding='utf-8') as f:
    flashcards = json.load(f)

updated = 0
for lid_str in flashcards:
    if lid_str in processed_lessons:
        pairs = processed_lessons[lid_str]
        # 如果图片缺失，临时用占位
        per_lesson_images = []
        for p in pairs:
            per_lesson_images.append(p['img'] if p['img'] else '/kecheng/images/image_1.png')
        flashcards[lid_str]['perLessonImages'] = per_lesson_images
        flashcards[lid_str]['image'] = per_lesson_images[0] if per_lesson_images else '/kecheng/images/image_1.png'
        updated +=1

print(f"\n更新了{updated}个课程")

with open(FLASHCARDS_JSON, 'w', encoding='utf-8') as f:
    json.dump(flashcards, f, ensure_ascii=False, indent=2)

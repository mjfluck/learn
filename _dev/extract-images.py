#!/usr/bin/env python3
"""
从 docx 提取所有图片，按课程分组。
使用段落级 XML 解析来检测课标题。
"""

import zipfile
import json
import os
import re
import glob
import shutil
import xml.etree.ElementTree as ET

docx_files = glob.glob('*.docx')
DOCX_PATH = docx_files[0]
OUTPUT_DIR = os.path.abspath('KC-jichujuxing/images')
COURSES_PATH = 'webapp/courses.json'

print('源文件:', repr(DOCX_PATH))
os.makedirs(OUTPUT_DIR, exist_ok=True)

# 读取课程名称
lesson_names = {}
with open(COURSES_PATH, 'r', encoding='utf-8') as f:
    for c in json.load(f):
        lid = c.get('id')
        if lid and 1 <= lid <= 145:
            lesson_names[lid] = c.get('name', '')
print('课程名称:', len(lesson_names))

with zipfile.ZipFile(DOCX_PATH, 'r') as z:
    # 读取 relationships
    rels_xml = z.read('word/_rels/document.xml.rels').decode('utf-8')
    rid_map = {}
    for m in re.finditer(r'Id="([^"]+)"[^>]*Target="([^"]+)"', rels_xml):
        rid = m.group(1)
        target = m.group(2)
        if 'media/' in target:
            rid_map[rid] = os.path.basename(target)
    print('图片引用关系:', len(rid_map))

    # 解析 document.xml 为 XML 树
    doc_xml = z.read('word/document.xml')
    root = ET.fromstring(doc_xml)
    
    # XML 命名空间
    ns = {
        'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
        'wp': 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
        'a': 'http://schemas.openxmlformats.org/drawingml/2006/main',
        'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
        'pic': 'http://schemas.openxmlformats.org/drawingml/2006/picture',
    }

    # ---- 遍历段落，检测课标题和图片 ----
    # 每段包含多个 <w:r>，每个 <w:r> 包含 <w:t>（文本）或 <w:drawing>（图片）
    
    lesson_images = {}  # lesson_id -> [src_name, ...]
    current_lesson = None
    total_images = 0
    total_paragraphs = 0
    lesson_found = set()
    
    body = root.find('.//w:body', ns)
    if body is None:
        print('ERROR: 找不到 body')
        exit(1)
    
    for para in body.findall('w:p', ns):
        total_paragraphs += 1
        
        # ---- 提取段落文本 ----
        para_text = ''
        for t_elem in para.findall('.//w:t', ns):
            if t_elem.text:
                para_text += t_elem.text
        
        # ---- 检测课标题 ----
        stripped = para_text.strip()
        # 匹配 "001课", "001 课", "001" 等格式
        m = re.match(r'(\d{1,3})\s*课?\s*', stripped)
        if m:
            lid = int(m.group(1))
            if 1 <= lid <= 145 and lid != current_lesson:
                current_lesson = lid
                lesson_found.add(lid)
                if len(lesson_found) <= 10 or len(lesson_found) % 20 == 0:
                    print(f'  L{lid}: {repr(stripped[:40])}')
                continue  # 课标题本身可能不含图片
        
        # ---- 检测段落中的图片 ----
        if current_lesson is None:
            continue
        
        # 查找所有 <a:blip r:embed="rId..."> 
        for blip in para.findall('.//a:blip', ns):
            rid = blip.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed')
            # Also try namespace-free version
            if rid is None:
                for key in blip.attrib:
                    if 'embed' in key:
                        rid = blip.attrib[key]
                        break
            if rid and rid in rid_map:
                src_name = rid_map[rid]
                lesson_images.setdefault(current_lesson, []).append(src_name)
                total_images += 1

    print(f'\n解析结果:')
    print(f'总段落数: {total_paragraphs}')
    print(f'找到课程: {len(lesson_found)} 课')
    print(f'总图片数: {total_images} 张')
    
    # 检查缺失的课
    missing = set(range(1, 146)) - lesson_found
    if missing:
        print(f'未找到的课: {sorted(missing)}')
        # 找这些课对应的 3 位数字在文档中的位置
        full_text = ''
        for t_elem in root.findall('.//w:t', ns):
            if t_elem.text:
                full_text += t_elem.text
        
        for n in sorted(missing):
            idx = full_text.find('{:03d}'.format(n))
            if idx >= 0:
                # 存到文件避免编码问题
                with open('lesson_debug.txt', 'a', encoding='utf-8') as df:
                    df.write(f'L{n} at pos {idx}: {repr(full_text[idx:idx+60])}\n')
    
    # 统计
    for lid in sorted(lesson_images.keys()):
        print(f'  L{lid}: {len(lesson_images[lid])} 张')
    
    # ---- 提取图片 ----
    success = 0
    for lid in sorted(lesson_images.keys()):
        imgs = lesson_images[lid]
        for idx, src_name in enumerate(imgs, 1):
            out_name = 'img_{}_{}.png'.format(lid, idx)
            out_path = os.path.join(OUTPUT_DIR, out_name)
            entry_path = 'word/media/' + src_name
            try:
                with z.open(entry_path) as src_f, open(out_path, 'wb') as dst_f:
                    shutil.copyfileobj(src_f, dst_f)
                success += 1
                if success <= 5 or success % 100 == 0:
                    print('  [OK] {} <- {}'.format(out_name, src_name))
            except KeyError:
                pass
    
    print(f'\n提取完成: {success} 张图片')
    
    # ---- 生成 review-cards.json ----
    cards_data = {}
    for lid in sorted(lesson_images.keys()):
        name = lesson_names.get(lid, 'L{}'.format(lid))
        cards = []
        imgs = lesson_images[lid]
        for idx in range(1, len(imgs) + 1):
            cards.append({
                'img': '/kecheng/images/img_{}_{}.png'.format(lid, idx),
                'en': []
            })
        cards_data[str(lid)] = {
            'name': name,
            'cards': cards
        }
    
    with open('review-cards.json', 'w', encoding='utf-8') as f:
        json.dump(cards_data, f, ensure_ascii=False, indent=2)
    
    total_cards = sum(len(v['cards']) for v in cards_data.values())
    print(f'\nreview-cards.json 生成完毕')
    print(f'{len(cards_data)} 课, {total_cards} 张卡片')

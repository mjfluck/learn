#!/usr/bin/env python3
"""
从 docx 提取英文文本，填入 review-cards.json 的 en 字段。
图片后的第一个英文句子 = 该卡片的英文内容。
"""

import zipfile
import json
import os
import re
import glob
import xml.etree.ElementTree as ET

docx_files = glob.glob('*.docx')
DOCX_PATH = docx_files[0]
JSON_PATH = 'review-cards.json'

print('源文件:', repr(DOCX_PATH))

# 读取 relationships
with zipfile.ZipFile(DOCX_PATH, 'r') as z:
    rels_xml = z.read('word/_rels/document.xml.rels').decode('utf-8')
    rid_map = {}
    for m in re.finditer(r'Id="([^"]+)"[^>]*Target="([^"]+)"', rels_xml):
        rid = m.group(1)
        target = m.group(2)
        if 'media/' in target:
            rid_map[rid] = os.path.basename(target)
    print('图片引用关系:', len(rid_map))

    # 读取 document.xml
    doc_xml = z.read('word/document.xml').decode('utf-8')

# 构建反向映射：src_name -> (order, rid)
src_to_rid = {}
for rid, src in rid_map.items():
    src_to_rid.setdefault(src, []).append(rid)

# 解析段落
# 将 XML 按段落分割，每个段落包含文本和可能的图片
paragraphs = []  # 每项: {'texts':[(is_english, text),...], 'imgs':[src_name,...]}

# 用正则提取段落
para_matches = list(re.finditer(r'<w:p\b[^>]*>.*?</w:p>', doc_xml, re.DOTALL))

print(f'总段落数: {len(para_matches)}')

for m in para_matches:
    para_xml = m.group()
    
    # 提取文本
    texts = re.findall(r'<w:t[^>]*>([^<]*)</w:t>', para_xml)
    
    # 提取图片
    imgs = []
    for im in re.finditer(r'r:embed="([^"]+)"', para_xml):
        rid = im.group(1)
        if rid in rid_map:
            imgs.append(rid_map[rid])
    
    # 过滤空段落（只有空白文本，无图片）
    has_content = bool(imgs) or any(t.strip() for t in texts)
    if has_content:
        paragraphs.append({
            'texts': [t.strip() for t in texts if t.strip()],
            'imgs': imgs
        })

print(f'有内容的段落数: {len(paragraphs)}')

# ---- 按课程分配段落 ----
# 先找课边界（每个段落属于哪课）
lesson_ranges = {}
current_lesson = None
lesson_start = 0

for pi, p in enumerate(paragraphs):
    full_text = ''.join(p['texts'])
    m = re.match(r'(\d{1,3})\s*课?\s*', full_text.strip())
    if m:
        lid = int(m.group(1))
        if 1 <= lid <= 145 and lid != current_lesson:
            if current_lesson is not None:
                lesson_ranges[current_lesson] = (lesson_start, pi)
            current_lesson = lid
            lesson_start = pi

if current_lesson is not None:
    lesson_ranges[current_lesson] = (lesson_start, len(paragraphs))

print(f'找到课程边界: {len(lesson_ranges)}')

# ---- 为每课的每张图提取英文 ----
lesson_image_en = {}  # lesson_id -> [(src_name, en_text), ...]

for lid in sorted(lesson_ranges.keys()):
    start, end = lesson_ranges[lid]
    lesson_paras = paragraphs[start:end]
    
    # 按顺序找图片及后面的英文
    results = []
    for pi, p in enumerate(lesson_paras):
        if p['imgs']:
            for src_name in p['imgs']:
                # 在当前段落之后找英文
                en_text = ''
                for lookahead in range(1, 8):
                    if pi + lookahead >= len(lesson_paras):
                        break
                    next_p = lesson_paras[pi + lookahead]
                    # 如果下一段有图，停止
                    if next_p['imgs']:
                        break
                    # 找英文文本
                    for t in next_p['texts']:
                        if t and re.search(r'[a-zA-Z]{2,}', t):
                            # 检查不是中文为主的
                            chinese_count = sum(1 for c in t if '\u4e00' <= c <= '\u9fff')
                            if chinese_count < len(t) / 2:
                                en_text = t
                                break
                    if en_text:
                        break
                
                results.append((src_name, en_text))
    
    if results:
        lesson_image_en[lid] = results
    
    if lid <= 5 or lid % 20 == 0:
        print(f'L{lid}: {len(results)} 张图')

# ---- 更新 review-cards.json ----
with open(JSON_PATH, 'r', encoding='utf-8') as f:
    cards_data = json.load(f)

# 建立 src_name -> en_text 映射
# src_name 是 imageXXX.png 格式
# 而 cards_data 中是 img_X_Y.png 格式
# 我们需要反向映射：找到每课的图片顺序

# 先读 relationships 获取顺序
with zipfile.ZipFile(DOCX_PATH, 'r') as z:
    rels_xml2 = z.read('word/_rels/document.xml.rels').decode('utf-8')
    rid_map2 = {}
    for mm in re.finditer(r'Id="([^"]+)"[^>]*Target="([^"]+)"', rels_xml2):
        rid_map2[mm.group(1)] = os.path.basename(mm.group(2))

    doc_xml2 = z.read('word/document.xml').decode('utf-8')
    
    # 按文档顺序获取所有图片的文件名
    ordered_src = []
    for mm in re.finditer(r'r:embed="([^"]+)"', doc_xml2):
        rid = mm.group(1)
        if rid in rid_map2:
            src = rid_map2[rid]
            if src not in ordered_src:
                ordered_src.append(src)

# 建立 src 到序号的映射（在各自 lesson 内的顺序）
lesson_src_order = {}  # lid -> [src_name, ...]

for lid, results in lesson_image_en.items():
    lesson_src_order[lid] = [r[0] for r in results]

# 为每课填充 en 字段
filled = 0
total_cards = 0

for lid_str, lesson in cards_data.items():
    lid = int(lid_str)
    srcs = lesson_src_order.get(lid, [])
    en_map = {r[0]: r[1] for r in lesson_image_en.get(lid, [])}
    
    for idx, card in enumerate(lesson['cards']):
        total_cards += 1
        if idx < len(srcs):
            src_name = srcs[idx]
            en_text = en_map.get(src_name, '')
            if en_text:
                card['en'] = [en_text]
                filled += 1
            else:
                card['en'] = []

# 写入
with open(JSON_PATH, 'w', encoding='utf-8') as f:
    json.dump(cards_data, f, ensure_ascii=False, indent=2)

print(f'\n完成！')
print(f'总卡片: {total_cards}')
print(f'已填充英文: {filled}')
print(f'空英文: {total_cards - filled}')

# 统计每课有英文的卡片数
for lid_str in sorted(cards_data.keys(), key=int):
    lesson = cards_data[lid_str]
    en_count = sum(1 for c in lesson['cards'] if c['en'])
    total = len(lesson['cards'])
    if en_count < total:
        print(f'  L{lid_str}: {en_count}/{total} 有英文')

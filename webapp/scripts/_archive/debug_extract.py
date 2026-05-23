import os
import json
import zipfile
import re
import xml.etree.ElementTree as ET

DOCX_PATH = r'C:\Users\macao\Desktop\webapp\kecheng\文稿与图片.docx'

doc_zip = zipfile.ZipFile(DOCX_PATH)

# 关系文件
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

# 保存图片，按顺序
image_files = sorted([f for f in doc_zip.namelist() if f.startswith('word/media/')],
                    key=lambda x: int(re.search(r'(\d+)', x).group(1) if re.search(r'(\d+)', x) else '0'))

image_index = {}
for i, img_path in enumerate(image_files):
    image_index[img_path] = f'/kecheng/images/image_{i+1}{os.path.splitext(img_path)[1]}'

# 解析xml
xml_content = doc_zip.read('word/document.xml')
root = ET.fromstring(xml_content)
w_ns = {
    'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    'a': 'http://schemas.openxmlformats.org/drawingml/2006/main'
}
paras = root.findall('.//w:p', w_ns)

all_elements = []
for para in paras:
    blips = para.findall('.//a:blip', w_ns)
    has_img = False
    for blip in blips:
        rid = blip.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed')
        if rid in embed_map:
            img_p = embed_map[rid]
            if img_p in image_index:
                all_elements.append({'type': 'img', 'path': image_index[img_p]})
                has_img = True
                break
    if has_img:
        continue
    text = ''.join([t.text or '' for t in para.findall('.//w:t', w_ns)]).strip()
    if text:
        all_elements.append({'type': 'text', 'text': text})

doc_zip.close()

# 保存到文件以便查看
with open(r'c:\Users\macao\Desktop\webapp\webapp\extracted_elements.txt', 'w', encoding='utf-8') as f:
    for elem in all_elements:
        if elem['type'] == 'img':
            f.write(f'[IMG] {elem["path"]}\n')
        else:
            f.write(f'[TXT] {elem["text"]}\n')
print(f'已保存提取的元素到 extracted_elements.txt')

# 打印前100个
print('\n=== 前100个元素 ===')
for i, elem in enumerate(all_elements[:100]):
    if elem['type'] == 'img':
        print(f'[{i}] IMG: {elem["path"].split("/")[-1]}')
    else:
        print(f'[{i}] TXT: {elem["text"]}')

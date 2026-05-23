import zipfile
import re
import os
from xml.etree.ElementTree import XML

DOCX_PATH = r'C:\Users\macao\Desktop\webapp\kecheng\文稿与图片.docx'
IMAGES_OUTPUT_DIR = r'C:\Users\macao\Desktop\webapp\kecheng\images'

os.makedirs(IMAGES_OUTPUT_DIR, exist_ok=True)

print('第一步：提取所有图片并建立文件')
doc_zip = zipfile.ZipFile(DOCX_PATH, 'r')
image_files = [
    filename for filename in doc_zip.namelist()
    if filename.startswith('word/media/') and filename.lower().endswith(('.png', '.jpg', '.jpeg'))
]

def img_sort_key(x):
    match = re.search(r'\d+', x)
    return int(match.group()) if match else 0
image_files = sorted(image_files, key=img_sort_key)

image_paths = []
for i, img_path in enumerate(image_files):
    img_ext = os.path.splitext(img_path)[1]
    new_img_name = f'img_{i+1}{img_ext}'
    dest_path = os.path.join(IMAGES_OUTPUT_DIR, new_img_name)
    with open(dest_path, 'wb') as f:
        f.write(doc_zip.read(img_path))
    image_paths.append(f'/kecheng/images/{new_img_name}')

print(f'成功提取 {len(image_paths)}张图片')

print('\n第二步：解析document.xml，查找图片位置')
xml_content = doc_zip.read('word/document.xml')
tree = XML(xml_content)
namespaces = {
    'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    'a': 'http://schemas.openxmlformats.org/drawingml/2006/main',
    'wp': 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing'
}
paras = tree.findall('.//w:p', namespaces)
content_list = []
for para in paras:
    blip = para.find('.//a:blip', namespaces)
    has_image = False
    if blip is not None:
        content_list.append({'type': 'image', 'text': ''})
        has_image = True
    else:
        text = ''.join(node.text or '' for node in para.findall('.//w:t', namespaces))
        if text.strip():
            content_list.append({'type': 'text', 'text': text.strip()})

print(f'共解析到 {len(content_list)}个内容元素')
print('\n部分内容：')
for i, c in enumerate(content_list[:80]):
    if c['type'] == 'image':
        print(f'{i}   [图片]')
    else:
        print(f'{i}   [文本] {c["text"][:60]}')
print('...')

print('\n开始构建课程数据')

current_lesson = None
lessons = {}

for elem in content_list:
    if elem['type'] == 'text':
        t = elem['text']
        lesson_match = re.search(r'(\d+)\s*课', t)
        if lesson_match:
            lid = lesson_match.group(1)
            current_lesson = lid
            if lid not in lessons:
                lessons[lid] = {'images': [], 'sentences': []}
            continue
    
    if current_lesson is not None:
        if elem['type'] == 'image':
            lessons[current_lesson]['images'].append(None)
        elif elem['type'] == 'text':
            lessons[current_lesson]['sentences'].append(elem['text'])

print(f'成功解析了 {len(lessons)}个课程')

print('\n每课的内容：')
for lid in sorted(lessons.keys(), key=lambda x: int(x)):
    l = lessons[lid]
    print(f'L{lid}:')
    print(f'  图片: {len(l["images"])}张')
    print(f'  句子: {len(l["sentences"])}句')
    for s in l["sentences"][:4]:
        print(f'    {s}')

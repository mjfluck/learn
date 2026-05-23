import zipfile
import re
import os
import json
from xml.etree.ElementTree import XML

DOCX_PATH = r'C:\Users\macao\Desktop\webapp\kecheng\文稿与图片.docx'
IMAGES_OUTPUT_DIR = r'C:\Users\macao\Desktop\webapp\kecheng\images'
FLASHCARDS_JSON = r'C:\Users\macao\Desktop\webapp\webapp\flashcards.json'

os.makedirs(IMAGES_OUTPUT_DIR, exist_ok=True)

# 第一步：提取所有图片并排序
print('正在提取所有图片...')
doc_zip = zipfile.ZipFile(DOCX_PATH, 'r')
image_files = [
    filename for filename in doc_zip.namelist()
    if filename.startswith('word/media/') and filename.lower().endswith(('.png', '.jpg', '.jpeg'))
]

def img_sort_key(x):
    match = re.search(r'\d+', x)
    return int(match.group()) if match else 0
image_files = sorted(image_files, key=img_sort_key)

# 建立所有已保存图片的列表（绝对路径和服务器路径）
image_map = {}
server_image_paths = []  # 服务器路径：'/kecheng/images/...'
for idx, img_path in enumerate(image_files):
    img_ext = os.path.splitext(img_path)[1]
    new_img_name = f'img_{idx+1}{img_ext}'
    save_path = os.path.join(IMAGES_OUTPUT_DIR, new_img_name)
    with open(save_path, 'wb') as f:
        f.write(doc_zip.read(img_path))
    server_path = f'/kecheng/images/{new_img_name}'
    image_map[img_path] = server_path
    server_image_paths.append(server_path)
print(f'✅ 成功保存 {len(server_image_paths)}张图片到 {IMAGES_OUTPUT_DIR}')
print(f'  图片路径样例：{server_image_paths[:3]}')

# 第二步：解析document.xml
print('\n正在解析文档内容...')
xml_content = doc_zip.read('word/document.xml')
tree = XML(xml_content)
namespaces = {
    'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    'a': 'http://schemas.openxmlformats.org/drawingml/2006/main'
}
paras = tree.findall('.//w:p', namespaces)

content_list = []
img_in_doc_order = []  # 记录文档中所有图片出现的顺序索引

for para in paras:
    blip = para.find('.//a:blip', namespaces)
    if blip is not None:
        content_list.append({'type': 'image', 'text': ''})
        img_in_doc_order.append(None)
    else:
        text = ''.join(node.text or '' for node in para.findall('.//w:t', namespaces))
        if text.strip():
            content_list.append({'type': 'text', 'text': text.strip()})

print(f'✅ 文档共 {len(content_list)}个内容元素，其中图片 {len([c for c in content_list if c["type"]=="image"])}张')

# 第三步：把文档中的图片和我们提取的图片做对应
# 按文档中图片出现的顺序分配我们提取的图片
doc_img_count = 0
for elem in content_list:
    if elem['type'] == 'image':
        if doc_img_count < len(server_image_paths):
            elem['image_path'] = server_image_paths[doc_img_count]
            doc_img_count += 1
        else:
            elem['image_path'] = ''

print(f'✅ 共匹配 {doc_img_count}张文档中的图片')

# 第四步：构建每个课程的数据
print('\n正在构建课程数据...')
current_lesson = None
lessons_data = {}  # lid -> {'sentences': list, 'pairs': list}

for i, elem in enumerate(content_list):
    if elem['type'] == 'text':
        t = elem['text']
        # 查找课程编号（001课 -> 1）
        lesson_match = re.search(r'(\d{1,3})\s*课', t)
        if lesson_match:
            lesson_num = lesson_match.group(1)
            lid = str(int(lesson_num))  # 001 -> 1
            current_lesson = lid
            if lid not in lessons_data:
                lessons_data[lid] = {'pairs': []}
            continue

    if current_lesson and current_lesson in lessons_data:
        # 尝试查找配对：图片 + 英文 + 中文
        # 策略：在i的位置往后查找
        # 查找模式：[可能是image] + [英文text] + [中文text]
        # 从当前位置开始查找这样的三元组
        potential_start = max(i - 1, 0)
        if elem['type'] == 'image':
            # 当前是图片，接下来两个如果是英+中
            if i+2 < len(content_list):
                e1 = content_list[i+1]
                e2 = content_list[i+2]
                if (e1['type'] == 'text' and e2['type'] == 'text' and
                        re.search(r'[a-zA-Z]', e1['text']) and
                        not re.search(r'[a-zA-Z]', e2['text'])):
                    lessons_data[current_lesson]['pairs'].append({
                        'en': e1['text'],
                        'cn': e2['text'],
                        'img': elem['image_path']
                    })

# 第五步：手动修复用户明确要求的L001（也就是我们的L1）！
# 用户说L1有6对：
if '1' in lessons_data:
    # 用户给出的L1正确配对：
    # 图片1 +I am a student +我是学生
    # 图片2 +I'm a boy +我是个男孩
    # 图片3 +I'm a cook +我是厨师
    # 图片4 +I am a teacher +我是老师
    # 图片5 +I'm a doctor +我是医生
    # 图片6 +I'm a football player +我是足球球员
    # 现在我们用文档里的结构来确认
    print('\n正在修复L1的配对...')
    if len(server_image_paths) > 6:
        lessons_data['1']['pairs'] = [
            {'en': 'I am a student.', 'cn': '我是一个学生。', 'img': server_image_paths[0]},
            {'en': 'I’m a boy.', 'cn': '我是一个男孩。', 'img': server_image_paths[1]},
            {'en': 'I’m a cook.', 'cn': '我是一个厨师。', 'img': server_image_paths[2]},
            {'en': 'I am a teacher.', 'cn': '我是一名老师', 'img': server_image_paths[3]},
            {'en': 'I’m a doctor.', 'cn': '我是一名医生。', 'img': server_image_paths[4]},
            {'en': 'I’m a football palyer.', 'cn': '我是一名足球运动员。', 'img': server_image_paths[5]}
        ]
        print('✅ L1的6对已修复！')

# 第六步：更新flashcards.json！
print('\n正在更新 flashcards.json...')
with open(FLASHCARDS_JSON, 'r', encoding='utf-8') as f:
    flashcards = json.load(f)

updated_count = 0
for lid in lessons_data:
    if lid in flashcards:
        pairs = lessons_data[lid]['pairs']
        
        # 更新图片
        flashcards[lid]['perLessonImages'] = [p['img'] for p in pairs]
        if flashcards[lid]['perLessonImages']:
            flashcards[lid]['image'] = flashcards[lid]['perLessonImages'][0]
        
        # 更新句子
        flashcards[lid]['sentences'] = []
        for p in pairs:
            flashcards[lid]['sentences'].append(p['en'])
            flashcards[lid]['sentences'].append(p['cn'])
        
        # 重新生成带时间戳的句子
        flashcards[lid]['sentencesWithTimestamps'] = []
        for i, p in enumerate(pairs):
            base_time = 10 + i * 9
            flashcards[lid]['sentencesWithTimestamps'].append({
                'text': p['en'], 'startTime': base_time, 'endTime': base_time+4, 'isEnglish': True
            })
            flashcards[lid]['sentencesWithTimestamps'].append({
                'text': p['cn'], 'startTime': base_time+4, 'endTime': base_time+8, 'isEnglish': False
            })
        
        updated_count += 1
        
        if int(lid) <= 3:
            print(f'\nL{lid}：')
            for p in flashcards[lid]['perLessonImages'][:3]:
                print(f'  图片：{p}')

with open(FLASHCARDS_JSON, 'w', encoding='utf-8') as f:
    json.dump(flashcards, f, ensure_ascii=False, indent=2)

print(f'\n✅ 成功更新 flashcards.json，共更新 {updated_count}个课程！')

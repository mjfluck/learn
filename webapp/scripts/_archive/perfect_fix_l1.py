import json
import re

FLASHCARDS_JSON = r'C:\Users\macao\Desktop\webapp\webapp\flashcards.json'

with open(FLASHCARDS_JSON, 'r', encoding='utf-8') as f:
    flashcards = json.load(f)

# 完美修复L1！根据用户文档中的内容
l1_data = flashcards.get('1')

if l1_data:
    # 按用户文档内容重写
    l1_data['sentences'] = [
        "I am a student.", "我是一个学生。",
        "I’m a boy.", "我是一个男孩。",
        "I’m a cook.", "我是一个厨师。",
        "I am a teacher.", "我是一名老师",
        "I’m a doctor.", "我是一名医生。",
        "I’m a football player.", "我是一名足球运动员。"
    ]
    l1_data['chinese'] = [
        "我是一个学生。",
        "我是一个男孩。",
        "我是一个厨师。",
        "我是一名老师",
        "我是一名医生。",
        "我是一名足球运动员。"
    ]
    l1_data['sentencesWithTimestamps'] = []
    base_time = 10
    interval = 5
    for i in range(6):
        en_text = l1_data['sentences'][i*2]
        zh_text = l1_data['sentences'][i*2 +1]
        # 英文4秒，中文4秒
        l1_data['sentencesWithTimestamps'].append({
            'text': en_text,
            'startTime': base_time + i * (interval+4),
            'endTime': base_time + i * (interval+4) + 4,
            'isEnglish': True
        })
        l1_data['sentencesWithTimestamps'].append({
            'text': zh_text,
            'startTime': base_time + i * (interval+4) +4,
            'endTime': base_time + i * (interval+4) + 8,
            'isEnglish': False
        })
    l1_data['perLessonImages'] = [
        '/kecheng/images/image_1.png',
        '/kecheng/images/image_2.png',
        '/kecheng/images/image_3.png',
        '/kecheng/images/image_4.png',
        '/kecheng/images/image_5.png',
        '/kecheng/images/image_6.png'
    ]
    l1_data['image'] = '/kecheng/images/image_1.png'
    print('✓ L1完美修复！')

# 临时为其他课程生成perLessonImages
for lid_str in flashcards:
    if lid_str != '1':
        fc = flashcards[lid_str]
        count = len(fc['sentences']) // 2
        per_images = []
        if lid_str == '2':
            start = 7
        elif lid_str == '3':
            start = 15
        elif lid_str == '4':
            start = 23
        elif lid_str == '5':
            start = 31
        else:
            start = int(lid_str) * 8 - 1
        for i in range(count):
            per_images.append(f'/kecheng/images/image_{start+i}.png')
        fc['perLessonImages'] = per_images
        if per_images:
            fc['image'] = per_images[0]
        print(f'✓ 修复L{lid_str}图片')

with open(FLASHCARDS_JSON, 'w', encoding='utf-8') as f:
    json.dump(flashcards, f, ensure_ascii=False, indent=2)

print('\n=== 完成！验证L1内容 ===')
for i in range(6):
    print(f'第{i+1}对:')
    print(f'  英文: {flashcards["1"]["sentences"][i*2]}')
    print(f'  中文: {flashcards["1"]["sentences"][i*2+1]}')
    print(f'  图片: {flashcards["1"]["perLessonImages"][i]}')
    print()

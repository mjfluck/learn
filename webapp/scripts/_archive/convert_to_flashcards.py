
import json

# 读取提取的内容
with open(r'c:\Users\macao\Desktop\webapp\webapp\flashcards_from_docx.json', 'r', encoding='utf-8') as f:
    docx_content = json.load(f)

# 转换为 flashcards 格式
flashcards = {}

for lesson_id, data in docx_content.items():
    # 转换课程ID为数字
    numeric_id = str(int(lesson_id))
    
    sentences = data.get('sentences', [])
    
    if not sentences:
        continue
    
    # 过滤掉标题行（如"练习句："、"扩展句："）
    filtered_sentences = []
    for s in sentences:
        s = s.strip()
        if not s:
            continue
        # 跳过纯中文的标题行
        if s.endswith('：') or s.endswith(':'):
            continue
        # 跳过重复的句型说明
        if '/' in s and '...' in s and len(s) < 30:
            continue
        filtered_sentences.append(s)
    
    # 去重
    unique_sentences = list(dict.fromkeys(filtered_sentences))
    
    if unique_sentences:
        # 取前几个句子作为主要复习内容
        main_sentence = unique_sentences[0] if unique_sentences else ''
        
        # 找到第一个英文句子作为主要显示内容
        english_sentence = ''
        for s in unique_sentences:
            # 检查是否包含英文字母和标点
            if any(c.isalpha() for c in s) and '.' in s or '?' in s:
                english_sentence = s
                break
        
        if not english_sentence and unique_sentences:
            english_sentence = unique_sentences[0]
        
        flashcards[numeric_id] = {
            "front": f"L{numeric_id} - {main_sentence[:50]}",
            "back": english_sentence,
            "image": f"/kecheng/images/L{numeric_id}.jpg",
            "audio": f"/kecheng/audio/L{numeric_id}.mp3",
            "english": english_sentence,
            "sentences": unique_sentences[:10],  # 保存所有句子用于闪卡展示
            "chinese": [s for s in unique_sentences if all('\u4e00' <= c <= '\u9fff' for c in s) or (s and any('\u4e00' <= c <= '\u9fff' for c in s))][:5]
        }

# 保存为 flashcards.json
output_path = r'c:\Users\macao\Desktop\webapp\webapp\flashcards.json'
with open(output_path, 'w', encoding='utf-8') as f:
    json.dump(flashcards, f, ensure_ascii=False, indent=2)

print(f"成功生成 flashcards.json！")
print(f"共转换 {len(flashcards)} 个课程的复习内容")

# 显示前3个课程的信息
for i, (lesson_id, data) in enumerate(list(flashcards.items())[:3]):
    print(f"\n{lesson_id}课:")
    print(f"  主要句型: {data['english'][:50]}...")
    print(f"  句子数量: {len(data['sentences'])}")

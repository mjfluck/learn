
import json
import sys

# 设置输出编码
sys.stdout.reconfigure(encoding='utf-8')

# 读取现有的 flashcards.json
with open(r'c:\Users\macao\Desktop\webapp\webapp\flashcards.json', 'r', encoding='utf-8') as f:
    flashcards = json.load(f)

# 为每个课程添加句子级别的音频时间戳
for lesson_id, data in flashcards.items():
    if 'sentences' in data:
        # 创建带时间戳的句子列表
        sentences_with_timestamps = []
        
        for i, sentence in enumerate(data['sentences']):
            # 假设每句话大约 3-5 秒
            # 第一句从视频的第10秒开始（跳过开头）
            start_time = 10 + (i * 5)  # 每句间隔5秒
            end_time = start_time + 4   # 每句持续4秒
            
            sentences_with_timestamps.append({
                "text": sentence,
                "startTime": start_time,
                "endTime": end_time,
                "isEnglish": any(c.isalpha() and ord(c) < 128 for c in sentence)
            })
        
        data['sentencesWithTimestamps'] = sentences_with_timestamps
        
        # 设置主要句子的时间戳（第一个英文句子）
        if sentences_with_timestamps:
            first_english = next((s for s in sentences_with_timestamps if s['isEnglish']), None)
            if first_english:
                data['audioStartTime'] = first_english['startTime']
                data['audioEndTime'] = first_english['endTime']
            else:
                data['audioStartTime'] = 10
                data['audioEndTime'] = 14

# 保存更新后的文件
with open(r'c:\Users\macao\Desktop\webapp\webapp\flashcards.json', 'w', encoding='utf-8') as f:
    json.dump(flashcards, f, ensure_ascii=False, indent=2)

print("Success! Updated flashcards.json")
print(f"Total lessons updated: {len(flashcards)}")
print("\nExample - Lesson 1 timestamps:")
if '1' in flashcards:
    lesson1 = flashcards['1']
    print(f"Main sentence: {lesson1.get('english', 'N/A')}")
    print(f"Audio start: {lesson1.get('audioStartTime', 'N/A')}s")
    print(f"Audio end: {lesson1.get('audioEndTime', 'N/A')}s")
    print(f"\nAll sentences with timestamps:")
    for i, s in enumerate(lesson1.get('sentencesWithTimestamps', [])[:5]):
        print(f"  {i+1}. [{s['startTime']}s-{s['endTime']}s] {s['text']}")

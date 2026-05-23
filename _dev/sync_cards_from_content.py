#!/usr/bin/env python3
"""
根据 courses_content.json 的数据，匹配并修复 review-cards.json 的英文内容及音频路径。

匹配逻辑：
- 对于 sentence_pattern 课程：图片按顺序对应 practice_en + extension_en 的句子
- 对于 vocab_pronunciation 课程：图片按顺序对应 vocab_words + vocab_extensions
- 如果图片数多于内容数，使用 course_mapping.json 的音频文件名辅助匹配
- 如果某课在 review-cards.json 中缺失，尝试自动创建
- 从 course_mapping.json 匹配每张卡片英文句子对应的音频文件路径
"""

import json
import os
import re

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CONTENT_PATH = os.path.join(BASE_DIR, '..', 'KC-jichujuxing', '_dev', 'courses_content.json')
MAPPING_PATH = os.path.join(BASE_DIR, '..', 'KC-jichujuxing', '_dev', 'course_mapping.json')
CARDS_PATH = os.path.join(BASE_DIR, 'review-cards.json')
OUTPUT_PATH = os.path.join(BASE_DIR, 'review-cards.json')

with open(CONTENT_PATH, encoding='utf-8') as f:
    content_data = json.load(f)

with open(CARDS_PATH, encoding='utf-8') as f:
    cards_data = json.load(f)

content_lessons = {}
for lesson in content_data['lessons']:
    content_lessons[int(lesson['id'])] = lesson

mapping_lessons = {}
try:
    with open(MAPPING_PATH, encoding='utf-8') as f:
        mapping_data = json.load(f)
    for course in mapping_data.get('courses', []):
        mapping_lessons[int(course['id'])] = course
    print(f"已加载 course_mapping.json: {len(mapping_lessons)} 课")
except FileNotFoundError:
    print("course_mapping.json 未找到，将仅使用 courses_content.json")


def normalize_sentence(s):
    """标准化句子用于匹配：统一引号、去除多余空格和标点、转小写"""
    s = s.replace('\u2018', "'").replace('\u2019', "'").replace('\u201c', '"').replace('\u201d', '"')
    s = s.replace('`', "'").replace('\u2014', ' ')
    s = re.sub(r'[\s.,!?;:]+', ' ', s).strip().lower()
    return s


def get_expected_sentences(lesson_id):
    """根据课程类型返回期望的英文句子列表"""
    lesson = content_lessons.get(lesson_id)
    if not lesson:
        return []
    lesson_type = lesson.get('type', '')
    if lesson_type == 'sentence_pattern':
        return lesson.get('practice_en', []) + lesson.get('extension_en', [])
    elif lesson_type == 'vocab_pronunciation':
        return lesson.get('vocab_words', []) + lesson.get('vocab_extensions', [])
    return []


def get_expected_cn_sentences(lesson_id):
    """根据课程类型返回期望的中文句子列表"""
    lesson = content_lessons.get(lesson_id)
    if not lesson:
        return []
    lesson_type = lesson.get('type', '')
    if lesson_type == 'sentence_pattern':
        return lesson.get('practice_cn', []) + lesson.get('extension_cn', [])
    elif lesson_type == 'vocab_pronunciation':
        return []
    return []


def get_audio_file_names(lesson_id):
    """从 course_mapping 获取音频文件名（去掉扩展名）作为句子候补"""
    course = mapping_lessons.get(lesson_id)
    if not course:
        return []
    resources = course.get('resources', {})
    for key in ['audio_original', 'audio_teacher']:
        audio = resources.get(key, {})
        if audio.get('exists'):
            files = audio.get('files', [])
            sentences = []
            for f in files:
                s = re.sub(r'\.mp3$', '', f, flags=re.IGNORECASE)
                if re.search(r'[a-zA-Z]{3,}', s) and len(s) > 3:
                    if s not in sentences:
                        sentences.append(s)
            return sentences
    return []


def match_audio_for_sentence(sentence, course):
    """为英文句子匹配对应的音频文件路径，返回同一音源下所有匹配结果"""
    resources = course.get('resources', {})
    if not resources:
        return None
    normalized = normalize_sentence(sentence)
    audio_sources = [
        ('audio_original', '原音 (原声)'),
        ('audio_teacher', '老师发音 (孙老师带读)'),
    ]
    for key, label in audio_sources:
        audio = resources.get(key, {})
        if not audio.get('exists'):
            continue
        results = []
        for f in audio.get('files', []):
            fname = re.sub(r'\.mp3$', '', f, flags=re.IGNORECASE)
            if normalize_sentence(fname) == normalized:
                results.append({
                    'audio_path': os.path.join(audio['dir'], f),
                    'audio_file': f,
                    'audio_source': label,
                })
        if results:
            return results
        for f in audio.get('files', []):
            fname = re.sub(r'\.mp3$', '', f, flags=re.IGNORECASE)
            fname_norm = normalize_sentence(fname)
            if fname_norm in normalized or normalized in fname_norm:
                results.append({
                    'audio_path': os.path.join(audio['dir'], f),
                    'audio_file': f,
                    'audio_source': label,
                    'fuzzy': True,
                })
        if results:
            return results
    return None


def extract_card_index(img_path):
    """从图片路径提取卡片序号，如 img_5_3.png -> 2 (0-based)"""
    m = re.search(r'img_\d+_(\d+)\.png$', img_path)
    if m:
        return int(m.group(1)) - 1
    return None


def find_best_sentence_for_card(idx, card, expected, audio_sentences):
    """为卡片找到最匹配的英文句子"""
    card_img_idx = extract_card_index(card['img'])

    if card_img_idx is not None and card_img_idx < len(expected):
        return expected[card_img_idx]

    if idx < len(expected):
        return expected[idx]

    if audio_sentences:
        if card_img_idx is not None and card_img_idx < len(audio_sentences):
            return audio_sentences[card_img_idx]
        if idx < len(audio_sentences):
            return audio_sentences[idx]

    return ''


stats = {
    'total_lessons': len(cards_data),
    'total_cards': 0,
    'filled': 0,
    'skipped_same': 0,
    'lessons_fixed': 0,
    'lessons_with_issues': 0,
    'lessons_with_remaining_empty': 0,
    'audio_matched': 0,
    'audio_no_match': 0,
}

for lid_str in sorted(cards_data.keys(), key=int):
    lesson_id = int(lid_str)
    lesson = cards_data[lid_str]
    cards = lesson['cards']
    stats['total_cards'] += len(cards)

    expected = get_expected_sentences(lesson_id)
    expected_cn = get_expected_cn_sentences(lesson_id)
    audio_sentences = get_audio_file_names(lesson_id) if not expected or len(expected) < len(cards) else []
    course = mapping_lessons.get(lesson_id)

    if not expected and not audio_sentences:
        stats['lessons_with_issues'] += 1
        continue

    lesson_fixed = False
    remaining_empty = 0

    for idx, card in enumerate(cards):
        current_en = card.get('en', [])
        current_text = current_en[0].strip() if current_en and current_en[0] else ''

        expected_text = find_best_sentence_for_card(idx, card, expected, audio_sentences)
        if not expected_text:
            remaining_empty += 1
            continue

        expected_norm = expected_text.strip()
        current_norm = current_text.strip()

        if current_norm == expected_norm:
            stats['skipped_same'] += 1
        else:
            card['en'] = [expected_text]
            stats['filled'] += 1
            lesson_fixed = True

        if expected_cn and idx < len(expected_cn):
            cn_text = expected_cn[idx]
            card['cn'] = [cn_text]

        if course:
            match_results = match_audio_for_sentence(expected_text, course)
            if match_results and len(match_results) > 0:
                card['audio'] = {
                    'source': match_results[0]['audio_source'],
                    'files': [r['audio_file'] for r in match_results],
                    'paths': [r['audio_path'] for r in match_results]
                }
                stats['audio_matched'] += 1
            else:
                stats['audio_no_match'] += 1
        else:
            stats['audio_no_match'] += 1

    if lesson_fixed:
        stats['lessons_fixed'] += 1
    if remaining_empty > 0:
        stats['lessons_with_remaining_empty'] += 1

missing_lessons = []
for lesson in content_data['lessons']:
    lid = str(int(lesson['id']))
    if lid not in cards_data:
        missing_lessons.append(lid)

with open(OUTPUT_PATH, 'w', encoding='utf-8') as f:
    json.dump(cards_data, f, ensure_ascii=False, indent=2)

remaining_empty_cards = 0
remaining_empty_detail = []
for lid_str in sorted(cards_data.keys(), key=int):
    for idx, card in enumerate(cards_data[lid_str]['cards']):
        if not card.get('en') or not card['en'][0]:
            remaining_empty_cards += 1
            if len(remaining_empty_detail) < 10:
                remaining_empty_detail.append(f"L{lid_str} 卡片{idx}: {card['img']}")

print("=" * 60)
print("   复习卡片内容匹配报告")
print("=" * 60)
print(f"\n数据源:")
print(f"  courses_content.json 课程总数: {content_data['total']}")
print(f"  review-cards.json 课程数: {stats['total_lessons']}")
print(f"  总卡片数: {stats['total_cards']}")
print(f"\n内容匹配:")
print(f"  已修复/填充卡片: {stats['filled']}")
print(f"  已正确无需修改: {stats['skipped_same']}")
print(f"  已修复课程数: {stats['lessons_fixed']}")
print(f"\n音频匹配:")
print(f"  已匹配音频: {stats['audio_matched']}")
print(f"  未匹配音频: {stats['audio_no_match']}")
if remaining_empty_cards > 0:
    print(f"\n仍空白的卡片数: {remaining_empty_cards}")
    for d in remaining_empty_detail:
        print(f"    {d}")
else:
    print(f"\n  所有卡片已填充完整!")

if missing_lessons:
    print(f"\n注意: courses_content.json 有但 review-cards.json 缺失的课程: {missing_lessons}")

if remaining_empty_cards == 0 and not missing_lessons:
    print(f"\n✅ 所有卡片已完美匹配!")
else:
    print(f"\n✅ 大部分匹配完成，剩余数据受限的卡片请手动处理。")

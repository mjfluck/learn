"""
从 menuL1-145.docx 提取结构化课程内容 → courses_content.json
"""
import os, re, json
from docx import Document

DOCX_PATH = r"C:\Users\macao\Desktop\trae 专用\webapp\KC-jichujuxing\menuL1-145.docx"
OUTPUT = r"C:\Users\macao\Desktop\trae 专用\webapp\KC-jichujuxing\courses_content.json"
IMG_DIR = r"C:\Users\macao\Desktop\trae 专用\webapp\KC-jichujuxing\images"

doc = Document(DOCX_PATH)

lessons = []
current = None
section = None
next_is_pattern = False
is_english_next = False
is_chinese_next = False

def is_lesson_title(text):
    t = text.strip()
    if not re.search(r"\d+", t):
        return False
    if t.isdigit() and len(t) <= 4:
        return True
    if "课" in t and len(t) <= 20:
        return True
    if re.match(r"^L\d+", t):
        return True
    if ("词汇发音" in t or "词汇训练" in t) and re.search(r"\d+", t):
        return True
    return False

def extract_num(text):
    m = re.search(r"(\d+)", text)
    return m.group(1).zfill(3) if m else None

def has_chinese(text):
    return bool(re.search(r"[\u4e00-\u9fff]", text))

# Section headers (without colon variants)
SECTION_HEADERS = {
    "句型", "句型：", "句型:", "句型：  ",
    "练习句", "练习句：", "练习句:", "练习句：  ",
    "扩展句", "扩展句：", "扩展句:",
    "练习词", "练习词：", "练习词:",
    "扩展词", "扩展词：", "扩展词:",
    "练习", "练习：", "练习:",
    "扩展", "扩展：", "扩展:"
}

def is_section_header(text):
    t = text.strip()
    if t in SECTION_HEADERS:
        # Return normalized name
        for prefix, name in [("练习句", "练习句"), ("扩展句", "扩展句"),
                              ("练习词", "练习词"), ("扩展词", "扩展词"),
                              ("句型", "句型"), ("练习", "练习句"),
                              ("扩展", "扩展句")]:
            if t.startswith(prefix):
                return name
        return "句型"
    return None

for para in doc.paragraphs:
    text = para.text.strip()
    if not text:
        continue

    if is_lesson_title(text):
        if current:
            lessons.append(current)
        num = extract_num(text)
        ctype = "vocab_pronunciation" if ("词汇" in text or "发音" in text or "训练" in text) else "sentence_pattern"
        has_vocab_sections = "词汇" in text or "发音" in text or "训练" in text
        current = {
            "id": num, "title": text, "type": ctype,
            "pattern": "", "pattern_phonetic": "",
            "practice_en": [], "practice_cn": [],
            "extension_en": [], "extension_cn": [],
            "vocab_words": [], "vocab_extensions": [],
            "images": []
        }
        section = None
        continue

    if current is None:
        continue

    sec = is_section_header(text)
    if sec:
        section = sec
        continue

    # Content lines
    if section == "练习词":
        current["vocab_words"].append(text)
    elif section == "扩展词":
        current["vocab_extensions"].append(text)
    elif section == "句型":
        current["pattern"] = text
        pm = re.search(r"/[^/]+/", text)
        if pm:
            current["pattern_phonetic"] = pm.group(0)
    elif section in ("练习句", "扩展句"):
        target_en = current["extension_en"] if section == "扩展句" else current["practice_en"]
        target_cn = current["extension_cn"] if section == "扩展句" else current["practice_cn"]
        if has_chinese(text):
            target_cn.append(text)
        else:
            target_en.append(text)
    else:
        # Before any section header - might be a pattern line for some lessons
        if not current["pattern"] and "/" in text:
            current["pattern"] = text
            pm = re.search(r"/[^/]+/", text)
            if pm:
                current["pattern_phonetic"] = pm.group(0)

if current:
    lessons.append(current)

# --- 匹配 images ---
for les in lessons:
    try:
        num = int(les["id"])
    except (ValueError, TypeError):
        continue
    if os.path.isdir(IMG_DIR):
        for fname in sorted(os.listdir(IMG_DIR)):
            if fname.startswith(f"img_{num}_") and fname.endswith(".png"):
                les["images"].append(f"images/{fname}")

lessons = [l for l in lessons if l.get("id")]

# 对037课（L37）手动设类型
for l in lessons:
    if l["id"] == "037":
        l["type"] = "vocab_pronunciation"

lessons.sort(key=lambda x: int(x["id"]) if x.get("id") else 0)
data = {"total": len(lessons), "lessons": lessons}

with open(OUTPUT, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)

print(f"提取完成: {len(lessons)} 课")
ct = sum(1 for l in lessons if l["type"] == "sentence_pattern")
vt = sum(1 for l in lessons if l["type"] == "vocab_pronunciation")
print(f"  句型课: {ct}, 词汇发音课: {vt}")
print(f"  匹配图片: {sum(len(l['images']) for l in lessons)} 张")

for l in lessons[:3]:
    print(f"\n  [{l['id']}] {l['title']}")
    if l["pattern"]:
        print(f"   句型: {l['pattern'][:60]}")
    if l["practice_en"]:
        print(f"   练习句: {l['practice_en'][0]} ({len(l['practice_en'])}句)")
    if l["extension_en"]:
        print(f"   扩展句: {len(l['extension_en'])}句")

for l in lessons:
    if l["type"] == "vocab_pronunciation" and l["vocab_words"]:
        print(f"\n  [{l['id']}] {l['title']} 练习词: {l['vocab_words'][:3]}...")
        break

ids = sorted([int(l["id"]) for l in lessons if l.get("id")])
expected = list(range(1, 146))
missing = [i for i in expected if i not in ids]
if missing:
    print(f"\n缺少课程: {missing}")
else:
    print(f"\n课程编号: 1-145 完整")

# 检查空内容
with_content = [l for l in lessons if l.get("pattern") or l.get("practice_en") or l.get("vocab_words")]
print(f"\n有实际内容的课程: {len(with_content)}")
print(f"仅图片的课程: {len(lessons) - len(with_content)}")

print(f"\n已保存: {OUTPUT}")

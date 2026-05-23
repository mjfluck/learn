from docx import Document
from docx.opc.constants import RELATIONSHIP_TYPE as RT
import os

doc = Document(r"C:\Users\macao\Desktop\webapp\KC-jichujuxing\文稿与图片.docx")

# 获取文档中的图片信息
print("=== 图片/关系信息 ===")
image_count = 0
for rel in doc.part.rels.values():
    if "image" in rel.reltype:
        image_count += 1
        print(f"图片 {image_count}: {rel.target_ref}")

print(f"\n文档中共有 {image_count} 张图片")

# 统计课程总数
lessons = []
for para in doc.paragraphs:
    text = para.text.strip()
    if text.endswith('课') and len(text) <= 10 and any(c.isdigit() for c in text):
        lessons.append(text)

print(f"\n课程总数: {len(lessons)}")
print(f"课程列表 (前20): {lessons[:20]}")
print(f"课程列表 (后20): {lessons[-20:]}")

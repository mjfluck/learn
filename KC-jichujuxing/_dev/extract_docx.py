from docx import Document
import json

doc = Document(r"C:\Users\macao\Desktop\webapp\KC-jichujuxing\文稿与图片.docx")

print(f"=== 文档信息 ===")
print(f"段落总数: {len(doc.paragraphs)}")
print(f"表格数量: {len(doc.tables)}")
print(f"图片/内嵌形状数量: {len(doc.inline_shapes)}")
print()

# 提取所有段落内容
print("=== 全部段落内容 ===")
for i, para in enumerate(doc.paragraphs):
    text = para.text.strip()
    if text:
        style = para.style.name if para.style else "Normal"
        print(f"[{i}][{style}] {text}")

print()
print("=== 表格内容 ===")
for ti, table in enumerate(doc.tables):
    print(f"\n--- 表格 {ti+1} ---")
    for ri, row in enumerate(table.rows):
        cells = [cell.text.strip() for cell in row.cells]
        print(f"  行{ri}: {' | '.join(cells)}")

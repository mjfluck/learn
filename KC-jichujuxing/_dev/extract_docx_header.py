from docx import Document

doc = Document(r"C:\Users\macao\Desktop\webapp\KC-jichujuxing\文稿与图片.docx")

# 先看前300个段落了解整体结构
print("=== 文档前300个段落 (了解整体结构) ===")
for i, para in enumerate(doc.paragraphs):
    text = para.text.strip()
    if text:
        style = para.style.name if para.style else "Normal"
        print(f"[{i}][{style}] {text}")
    if i > 300:
        break

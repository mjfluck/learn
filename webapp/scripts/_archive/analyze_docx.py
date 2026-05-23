from docx import Document
import zipfile
import re

DOCX_PATH = r'C:\Users\macao\Desktop\webapp\kecheng\文稿与图片.docx'

# --- 先看文档原始结构 ---
doc = Document(DOCX_PATH)
print(f"文档共{len(doc.paragraphs)}个段落\n")
print("=== 前50个段落内容（含空行） ===")
for i, p in enumerate(doc.paragraphs[:50]):
    text = repr(p.text) if len(p.text) < 100 else repr(p.text[:100]) + "..."
    print(f"[{i:2d}] {text}")

# --- 再看图片数量和位置 ---
doc_zip = zipfile.ZipFile(DOCX_PATH)
img_files = [f for f in doc_zip.namelist() if f.startswith('word/media/')]
print(f"\n=== 图片: 共{len(img_files)}个 ===")
for f in sorted(img_files, key=lambda x: int(re.findall(r'(\d+)', x)[0]))[:10]:
    print(f"  {f}")

# --- 检查doc.xml文件结构看图片与文本的关系 ---
import xml.etree.ElementTree as ET
xml_content = doc_zip.read('word/document.xml')
root = ET.fromstring(xml_content)
namespaces = {
    'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
}
print(f"\n=== 前30个段落的XML结构概要 ===")
paras = root.findall('.//w:p', namespaces)
for i, para in enumerate(paras[:30]):
    blips = para.findall('.//a:blip', {'a': 'http://schemas.openxmlformats.org/drawingml/2006/main'})
    text = ''.join(node.text or '' for node in para.findall('.//w:t', namespaces))
    has_img = len(blips) > 0
    print(f"[{i:2d}] {'[📷] ' if has_img else '     '}{text}")

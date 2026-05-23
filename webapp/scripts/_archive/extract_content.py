
from docx import Document
import json
import sys

def extract_content(docx_path):
    try:
        doc = Document(docx_path)
        
        result = {}
        current_lesson = None
        
        for para in doc.paragraphs:
            text = para.text.strip()
            
            if not text:
                continue
            
            # 尝试匹配课程编号（如 "001课" 或 "L1" 或 "第1课"）
            import re
            lesson_match = re.match(r'(\d{1,3})课', text)
            if lesson_match:
                current_lesson = lesson_match.group(1)
                if current_lesson not in result:
                    result[current_lesson] = {
                        'sentences': [],
                        'words': []
                    }
                continue
            
            # 如果有当前课程，添加内容
            if current_lesson:
                # 判断是句型还是单词
                if '句型' in text or '句子' in text or 'sentence' in text.lower():
                    # 这是标题行，跳过
                    pass
                elif '单词' in text or '词汇' in text or 'word' in text.lower() or 'vocabulary' in text.lower():
                    # 这是单词部分标题，跳过
                    pass
                else:
                    # 添加到当前课程的内容中
                    result[current_lesson]['sentences'].append(text)
        
        return result
        
    except Exception as e:
        print(f"错误: {e}")
        return None

if __name__ == "__main__":
    docx_path = r'C:\Users\macao\Desktop\webapp\kecheng\文稿与图片.docx'
    
    content = extract_content(docx_path)
    
    if content:
        # 输出为 JSON 格式
        output_path = r'c:\Users\macao\Desktop\webapp\webapp\flashcards_from_docx.json'
        
        with open(output_path, 'w', encoding='utf-8') as f:
            json.dump(content, f, ensure_ascii=False, indent=2)
        
        print(f"成功提取内容！已保存到：{output_path}")
        print(f"\n共提取 {len(content)} 个课程")
        for lesson_id, data in list(content.items())[:5]:
            print(f"\n{lesson_id}课:")
            for sentence in data['sentences'][:3]:
                print(f"  - {sentence}")
            if len(data['sentences']) > 3:
                print(f"  ... 还有 {len(data['sentences']) - 3} 条")
    else:
        print("提取失败！")


from PIL import Image
import os

# 图片文件路径
image_paths = [
    r'c:\Users\macao\AppData\Local\Temp\1\trae\screenshots\page-2026-04-30T01-28-20-906Z.png',
    r'c:\Users\macao\AppData\Local\Temp\1\trae\screenshots\page-2026-04-30T01-28-37-829Z.png',
    r'c:\Users\macao\AppData\Local\Temp\1\trae\screenshots\page-2026-04-30T01-28-47-428Z.png',
    r'c:\Users\macao\AppData\Local\Temp\1\trae\screenshots\page-2026-04-30T01-28-58-500Z.png'
]

# 输出路径
output_path = r'c:\Users\macao\Desktop\webapp\webapp\完整长截图.png'

try:
    # 打开所有图片
    images = [Image.open(path) for path in image_paths if os.path.exists(path)]
    
    if not images:
        print("没有找到图片！")
    else:
        # 获取最大宽度和总高度
        max_width = max(img.width for img in images)
        total_height = sum(img.height for img in images)
        
        # 创建新的大图
        stitched_image = Image.new('RGB', (max_width, total_height), (255, 255, 255))
        
        # 拼接图片
        y_offset = 0
        for img in images:
            stitched_image.paste(img, (0, y_offset))
            y_offset += img.height
        
        # 保存
        stitched_image.save(output_path, 'PNG')
        print(f"图片拼接成功！已保存到：{output_path}")
        
except Exception as e:
    print(f"发生错误：{e}")
    print("请确保已安装 Pillow 库，运行: pip install pillow")

#!/usr/bin/env python3
"""检查 docx 中课标题的格式"""
import zipfile, re, glob

with zipfile.ZipFile(glob.glob('*.docx')[0], 'r') as z:
    xml = z.read('word/document.xml').decode('utf-8')
    texts = [m.group(1) for m in re.finditer(r'<w:t[^>]*>([^<]+)</w:t>', xml)]
    full = ''.join(texts)

    for target in range(1, 146):
        pattern = '{:03d}'.format(target)
        idx = full.find(pattern)
        if idx >= 0:
            ctx = full[max(0,idx-5):idx+40]
            print('L{}: ...{}...'.format(target, repr(ctx)))
        else:
            # 试试没有前导0
            pattern2 = str(target)
            idx2 = full.find(pattern2)
            # 只找不在其他数字内的
            if idx2 >= 0:
                before = full[idx2-1] if idx2 > 0 else ' '
                after = full[idx2+len(pattern2)] if idx2+len(pattern2) < len(full) else ' '
                if not before.isdigit() and not after.isdigit():
                    ctx = full[max(0,idx2-5):idx2+40]
                    print('L{}: ...{}... (no leading zero)'.format(target, repr(ctx)))
                else:
                    print('L{}: 找到但被包含在其他数字中'.format(target))
            else:
                print('L{}: 完全未找到'.format(target))

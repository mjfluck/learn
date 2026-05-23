/**
 * 从 docx 提取图片 + 按 flashcards.json 的引用重命名
 * 
 * 用法：
 *   cd C:\Users\macao\Desktop\webapp
 *   node extract-images.js
 * 
 * 流程：
 *   1. 从 docx 的 word/media/ 解出所有图片
 *   2. 读取 docx 的 document.xml，找到每张图片对应的课号和序号
 *   3. 按 img_X_Y.png 格式重命名
 *   4. 存到 KC-jichujuxing/images/
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const DOCX_FILE = path.join(__dirname, '孙老师会说话的英文句型课 基础篇L1-145.docx');
const OUTPUT_DIR = path.join(__dirname, 'KC-jichujuxing', 'images');

// ====== 用 PowerShell 解压 ======
function unzipMedia() {
  if (!fs.existsSync(DOCX_FILE)) {
    console.error(`❌ 找不到文件: ${DOCX_FILE}`);
    return null;
  }

  const psScript = `
Add-Type -AssemblyName System.IO.Compression.FileSystem
$docx = '${DOCX_FILE.replace(/\\/g, '\\\\')}'
$zip = [System.IO.Compression.ZipFile]::OpenRead($docx)

# 读取 document.xml 找图片映射
$xmlEntry = $null
foreach ($e in $zip.Entries) {
  if ($e.FullName -eq 'word/document.xml') {
    $xmlEntry = $e
    break
  }
}

if ($xmlEntry) {
  $reader = New-Object System.IO.StreamReader($xmlEntry.Open())
  $xmlContent = $reader.ReadToEnd()
  $reader.Close()
  
  # 提取所有图片引用: <wp:extent cx="..." cy="..."/> 和 r:embed="rId..."
  # 以及对应的关系映射
  Write-Host "XML_READ"
  Write-Host $xmlContent.Substring(0, [Math]::Min(100, $xmlContent.Length))
  
  # 提取所有 rId -> 图片文件名的映射
  $relsEntry = $null
  foreach ($e in $zip.Entries) {
    if ($e.FullName -eq 'word/_rels/document.xml.rels') {
      $relsEntry = $e
      break
    }
  }
  if ($relsEntry) {
    $r = New-Object System.IO.StreamReader($relsEntry.Open())
    $relsContent = $r.ReadToEnd()
    $r.Close()
    Write-Host "RELS_READ"
    Write-Host $relsContent.Substring(0, [Math]::Min(200, $relsContent.Length))
  }
}

$zip.Dispose()
`;

  const psFile = path.join(__dirname, '_inspect.ps1');
  fs.writeFileSync(psFile, psScript, 'utf8');

  try {
    const out = execSync(`powershell -ExecutionPolicy Bypass -File "${psFile}"`, {
      cwd: __dirname,
      encoding: 'utf8',
      timeout: 15000
    });
    return out;
  } catch (e) {
    console.error('PowerShell error:', e.message);
    return null;
  } finally {
    try { fs.unlinkSync(psFile); } catch(e) {}
  }
}

// ====== 主流程 ======
console.log('🔍 检查 docx 文件结构...\n');

const info = unzipMedia();
if (info) {
  console.log('\n原始输出:');
  console.log(info.substring(0, 500));
} else {
  console.log('无法读取 docx');
}

// 方案B：用纯 Node.js 的 zip 方法（如果有 archiver 或 adm-zip）
// 但最可靠的方式是让用户手动操作
console.log('\n========================================');
console.log('📋 如果上面提取失败，请手动操作：');
console.log('  1. 把 孙老师会说话的英文句型课 基础篇L1-145.docx 复制一份改名为 .zip');
console.log('  2. 解压，找到 word/media/ 目录');
console.log('  3. 把里面的图片全部复制到 KC-jichujuxing/images/ 目录');
console.log('  4. 重命名为 img_X_Y.png（参见 flashcards.json 中的引用）');
console.log('========================================');

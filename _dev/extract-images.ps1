# 从 docx 提取图片 + 按 flashcards.json 映射重命名
# 用法: powershell -ExecutionPolicy Bypass -File extract-images.ps1

param()

$ErrorActionPreference = "Stop"

$docxPath = Resolve-Path "孙老师会说话的英文句型课 基础篇L1-145.docx"
$outDir = "KC-jichujuxing\images"

if (-not (Test-Path $docxPath)) {
    Write-Host "❌ 找不到文件: 孙老师会说话的英文句型课 基础篇L1-145.docx" -ForegroundColor Red
    exit 1
}

if (-not (Test-Path $outDir)) {
    New-Item -ItemType Directory -Path $outDir -Force | Out-Null
}

Write-Host "📦 正在打开 docx..." -ForegroundColor Cyan

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($docxPath.Path)

# ---- 第1步：读取 relationships ----
Write-Host "🔗 读取图片引用关系..." -ForegroundColor Cyan
$rels = @{}
$relsEntry = $zip.GetEntry("word/_rels/document.xml.rels")
if ($relsEntry) {
    $reader = New-Object System.IO.StreamReader($relsEntry.Open())
    $relsXml = $reader.ReadToEnd()
    $reader.Close()

    $relsMatches = [regex]::Matches($relsXml, 'Id="([^"]+)"[^>]*Target="([^"]+)"')
    foreach ($m in $relsMatches) {
        $rid = $m.Groups[1].Value
        $target = $m.Groups[2].Value
        if ($target -match "media/") {
            $rels[$rid] = [System.IO.Path]::GetFileName($target)
        }
    }
}
Write-Host "  找到 $($rels.Count) 个图片引用"

# ---- 第2步：读取 document.xml 获取图片顺序 ----
Write-Host "📄 读取文档中的图片顺序..." -ForegroundColor Cyan
$xmlEntry = $zip.GetEntry("word/document.xml")
$xmlContent = ""
if ($xmlEntry) {
    $reader = New-Object System.IO.StreamReader($xmlEntry.Open())
    $xmlContent = $reader.ReadToEnd()
    $reader.Close()
}

# 按顺序提取 rId
$ridOrder = @()
$ridMatches = [regex]::Matches($xmlContent, 'r:embed="([^"]+)"')
foreach ($m in $ridMatches) {
    $rid = $m.Groups[1].Value
    if ($ridOrder -notcontains $rid) {
        $ridOrder += $rid
    }
}
Write-Host "  文档中 $($ridOrder.Count) 处图片引用"

# ---- 第3步：显示有哪些图片文件 ----
Write-Host "`n📋 docx 中的 media 文件:" -ForegroundColor Cyan
$allMedia = @()
foreach ($e in $zip.Entries) {
    if ($e.FullName -like "word/media/*") {
        $allMedia += $e
        $name = [System.IO.Path]::GetFileName($e.Name)
        $sizeKB = [math]::Round($e.Length / 1KB, 1)
        Write-Host "  $name  ($sizeKB KB)"
    }
}
Write-Host "  共 $($allMedia.Count) 个 media 文件"

# ---- 第4步：实际提取 ----
Write-Host "`n📥 提取并重命名图片..." -ForegroundColor Cyan

# 读取 flashcards.json 获取 perLessonImages 的映射顺序
$fcPath = "webapp\flashcards.json"
$imageOrder = @()  # 按顺序存储期望的 img_X_Y.png 路径

if (Test-Path $fcPath) {
    Write-Host "  读取 flashcards.json 中的图片引用顺序..." -ForegroundColor DarkGray
    $fcContent = Get-Content $fcPath -Raw -Encoding UTF8
    $parsed = $fcContent | ConvertFrom-Json

    # 遍历 1-145 课
    for ($lessonId = 1; $lessonId -le 145; $lessonId++) {
        $lesson = $parsed."$lessonId"
        if ($lesson -and $lesson.perLessonImages) {
            foreach ($imgPath in $lesson.perLessonImages) {
                $fileName = [System.IO.Path]::GetFileName($imgPath)
                $imageOrder += @{
                    lessonId = $lessonId
                    fileName = $fileName
                }
            }
        }
    }
    Write-Host "  flashcards.json 中引用 $($imageOrder.Count) 张图片"
} else {
    Write-Host "  ⚠ 找不到 flashcards.json，按文档顺序命名" -ForegroundColor Yellow
}

# 提取图片
$extracted = @{}  # 避免重复提取
$successCount = 0

for ($i = 0; $i -lt $ridOrder.Count; $i++) {
    $rid = $ridOrder[$i]
    $imgFile = $rels[$rid]

    if (-not $imgFile) { continue }
    if ($extracted.ContainsKey($imgFile)) { continue }
    $extracted[$imgFile] = $true

    $entry = $zip.GetEntry("word/media/$imgFile")
    if (-not $entry) { continue }

    # 确定输出文件名
    if ($i -lt $imageOrder.Count) {
        $outName = $imageOrder[$i].fileName  # 使用 flashcards.json 中的名称
    } else {
        # 超出范围的用序号命名
        $ext = [System.IO.Path]::GetExtension($imgFile)
        if ([string]::IsNullOrEmpty($ext)) { $ext = ".png" }
        $outName = "img_extra_$i$ext"
    }

    $outPath = Join-Path $outDir $outName
    try {
        [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $outPath, $true)
        $sizeKB = [math]::Round((Get-Item $outPath).Length / 1KB, 1)
        Write-Host "  ✓ $outName  ($sizeKB KB)" -ForegroundColor Green
        $successCount++
    } catch {
        Write-Host "  ✗ $outName 写入失败: $_" -ForegroundColor Red
    }
}

$zip.Dispose()

Write-Host "`n✅ 完成！提取 $successCount 张图片到 $outDir" -ForegroundColor Green

# 检查缺失
$missingCount = $imageOrder.Count - $successCount
if ($missingCount -gt 0) {
    Write-Host "⚠ flashcards.json 中还有 $missingCount 张图片未找到" -ForegroundColor Yellow
}

Write-Host "`n按任意键退出..."
$null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")

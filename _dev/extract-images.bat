@echo off
chcp 65001 >nul
title 从docx提取图片
echo ========================================
echo  从 docx 提取并重命名图片
echo ========================================
echo.

set "DOCX=孙老师会说话的英文句型课 基础篇L1-145.docx"
set "OUT=KC-jichujuxing\images"

if not exist "%DOCX%" (
    echo ❌ 找不到 %DOCX%
    pause
    exit /b 1
)
if not exist "%OUT%" mkdir "%OUT%"

echo 🔍 正在解析 docx 中的图片映射关系...
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
$docxPath = (Resolve-Path '%DOCX%').Path; ^
$outDir = (Resolve-Path '%OUT%').Path; ^
Add-Type -AssemblyName System.IO.Compression.FileSystem; ^
$zip = [System.IO.Compression.ZipFile]::OpenRead($docxPath); ^
^
# 1. 读取 relationships 文件，获取 rId -> 图片文件名的映射 ^
$rels = @{}; ^
$relsEntry = $zip.GetEntry('word/_rels/document.xml.rels'); ^
if ($relsEntry) { ^
    $r = New-Object System.IO.StreamReader($relsEntry.Open()); ^
    $relsXml = $r.ReadToEnd(); ^
    $r.Close(); ^
    $relsMatches = [regex]::Matches($relsXml, 'Id="([^"]+)"[^>]*Target="([^"]+)"'); ^
    foreach ($m in $relsMatches) { ^
        $rid = $m.Groups[1].Value; ^
        $target = $m.Groups[2].Value; ^
        if ($target -match 'media/') { ^
            $rels[$rid] = [System.IO.Path]::GetFileName($target); ^
        } ^
    } ^
} ^
Write-Host ("找到 " + $rels.Count + " 个图片引用关系"); ^
^
# 2. 读取 document.xml，提取图片出现顺序 ^
$xmlEntry = $zip.GetEntry('word/document.xml'); ^
$xmlContent = ''; ^
if ($xmlEntry) { ^
    $r2 = New-Object System.IO.StreamReader($xmlEntry.Open()); ^
    $xmlContent = $r2.ReadToEnd(); ^
    $r2.Close(); ^
} ^
^
# 3. 按顺序提取所有 rId 引用 ^
$ridOrder = @(); ^
$ridMatches = [regex]::Matches($xmlContent, 'r:embed="([^"]+)"'); ^
foreach ($m in $ridMatches) { ^
    $rid = $m.Groups[1].Value; ^
    if (-not ($ridOrder -contains $rid)) { ^
        $ridOrder += $rid; ^
    } ^
} ^
Write-Host ("文档中图片引用顺序: " + $ridOrder.Count + " 处"); ^
^
# 4. 按引用顺序映射到 img_X_Y 命名 ^
#    顺序对应 flashcards.json 中的 perLessonImages 顺序 ^
$imgIndex = 0; ^
$extracted = @{}; ^
$lessonId = 1; ^
$cardIndex = 1; ^
^
foreach ($rid in $ridOrder) { ^
    $imgFile = $rels[$rid]; ^
    if (-not $imgFile) { continue; } ^
    if ($extracted.ContainsKey($imgFile)) { continue; } ^
    $extracted[$imgFile] = $true; ^
    ^
    # 从 zip 中提取该图片 ^
    $entryName = 'word/media/' + $imgFile; ^
    $entry = $zip.GetEntry($entryName); ^
    if ($entry) { ^
        # 确定扩展名 ^
        $ext = [System.IO.Path]::GetExtension($imgFile).ToLower(); ^
        if ($ext -eq '') { $ext = '.png'; } ^
        ^
        # 输出文件名 ^
        $outName = "img_" + $lessonId + "_" + $cardIndex + $ext; ^
        $outPath = Join-Path $outDir $outName; ^
        ^
        [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $outPath, $true); ^
        ^
        $sizeKB = [math]::Round((Get-Item $outPath).Length / 1KB, 1); ^
        Write-Host ("  ✓ " + $outName + "  (" + $sizeKB + " KB)  ← " + $imgFile); ^
        ^
        $cardIndex++; ^
        ^
        # 简单分课：每10张图换一课（后续可根据实际调整） ^
        if ($cardIndex -gt 10) { ^
            $cardIndex = 1; ^
            $lessonId++; ^
        } ^
    } ^
} ^
^
$zip.Dispose(); ^
^
Write-Host (""); ^
Write-Host ("完成！共提取 " + $extracted.Count + " 张图片");

echo.
echo 📋 输出目录: %OUT%
dir /b "%OUT%"

echo.
echo ========================================
echo  注意：重命名规则是按图片在文档中出现顺序
echo  1-10 → L1, 11-20 → L2, 以此类推
echo  如果跟 flashcards.json 中的引用对不上，
echo  告诉我，我调整映射规则
echo ========================================
pause

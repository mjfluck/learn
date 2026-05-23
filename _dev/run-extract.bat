@echo off
chcp 65001 >nul
echo ========================================
echo  从 docx 提取图片
echo ========================================
echo.

powershell -ExecutionPolicy Bypass -File "extract-images.ps1"

pause

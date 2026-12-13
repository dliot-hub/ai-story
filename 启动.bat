@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo   启动 Story Weaver + 导演层（本地预览）
echo   地址：http://127.0.0.1:8820/index.html
echo   预览模式（假数据）：http://127.0.0.1:8820/index.html?demo=1^&mock=1
echo.
start "" http://127.0.0.1:8820/index.html
python -m http.server 8820 --bind 127.0.0.1

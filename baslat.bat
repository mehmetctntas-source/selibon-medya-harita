@echo off
title Turkey Map Game
setlocal
cd /d "%~dp0"

:: 0. Temizlik (Eski node süreçlerini kapat)
taskkill /F /IM node.exe >nul 2>&1

echo ==========================================
echo   TURKIYE HARITASI - BASLATICI
echo ==========================================
echo.

:: 1. Node Modules
echo  [1/3] Paket kontrolu yapiliyor...
if not exist "node_modules" (
    echo    [*] node_modules bulunamadi. Kuruluyor...
    call npm install
    if %errorlevel% neq 0 (
        echo    [!] HATA: npm install basarisiz oldu.
        echo        Node.js yuklu mu? Internet var mi?
        pause
        exit /b
    )
    echo    [+] Paketler kuruldu.
) else (
    echo    [+] Paketler zaten yuklu.
)

:: 2. Baslatma
echo  [2/2] Sunucu baslatiliyor...
echo.
echo  Panel: http://localhost:3000
echo.

:: Oyunu tarayıcıda aç
start http://localhost:3000

:: Botu başlat
node bot.js

:: Eğer bot kapanırsa buraya düşer
echo.
echo  [!] Sunucu kapandi veya bir hata olustu.
pause
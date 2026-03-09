@echo off
echo Puppeteer browser yukleniyor...
echo Bu islem internet hizina bagli olarak biraz surebilir.
call npm install puppeteer
call npx puppeteer browsers install chrome
echo.
echo Yukleme tamamlandi!
pause

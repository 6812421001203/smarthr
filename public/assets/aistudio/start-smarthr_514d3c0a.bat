@echo off
chcp 65001 >nul
echo กำลังเปิดเซิร์ฟเวอร์ SmartHR Manager สำหรับทุกเครื่องในวง Wi-Fi / LAN เดียวกัน...
node "%~dp0server.js"
pause

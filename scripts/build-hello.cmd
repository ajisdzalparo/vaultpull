@echo off
setlocal
set "vswhere=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%vswhere%" exit /b 1
for /f "usebackq tokens=*" %%i in (`"%vswhere%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSINSTALL=%%i"
if not defined VSINSTALL exit /b 1
call "%VSINSTALL%\VC\Auxiliary\Build\vcvars64.bat" || exit /b 1
if not exist dist mkdir dist
cl /nologo /EHsc /std:c++20 /O2 /MT /Fo:dist\hello.obj /Fe:dist\vaultpull-hello.exe scripts\hello.cpp windowsapp.lib user32.lib


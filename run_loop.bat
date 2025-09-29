@echo off
setlocal

REM 移動: このバッチがあるフォルダ
cd /d "%~dp0"

REM Python 検出（py ランチャ優先）
setlocal enabledelayedexpansion
set "PYTHON_CANDIDATES[0]=py"
set "PYTHON_CANDIDATES[1]=python"
set "PYTHON_CANDIDATES[2]=C:\easywan22\EasyTools\Python\env\python312\python.exe"
set "PYTHON_CANDIDATES[3]=C:\wan22\EasyTools\Python\env\python312\python.exe"

for /L %%i in (0,1,3) do (
  set "candidate=!PYTHON_CANDIDATES[%%i]!"
  if "%%i" geq "2" (
    REM 直接パスはwhereを使わず存在チェック
    if exist "!candidate!" (
    set PY=!candidate!
      goto :python_found
    )
  ) else (
    where !candidate! >nul 2>nul
    if !errorlevel!==0 (
      set PY=!candidate!
      goto :python_found
    )
  )
)

:python_found

%PY% -m pip install --upgrade pip
%PY% -m pip install virtualenv --no-warn-script-location
%PY% -m virtualenv --copies venv
call venv\Scripts\activate

echo 依存関係をインストールしています...
%PY% -m pip install -r requirements.txt
if %errorlevel% neq 0 (
  echo 依存インストールに失敗しました。
  pause
  exit /b 1
)

echo loop.py を起動します...
%PY% loop.py
set EXITCODE=%errorlevel%

echo 終了コード: %EXITCODE%
pause
exit /b %EXITCODE%



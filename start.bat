@echo off
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  py -3.12 --version >nul 2>nul && (py -3.12 run.py %* & goto :done)
  py -3.11 --version >nul 2>nul && (py -3.11 run.py %* & goto :done)
  py -3.13 --version >nul 2>nul && (py -3.13 run.py %* & goto :done)
  py -3 run.py %* & goto :done
)
python run.py %*
:done
pause

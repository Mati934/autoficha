@echo off
cd /d "%~dp0"
echo Actualizando AutoFicha...
git pull --ff-only
if errorlevel 1 (
    echo.
    echo No se pudo actualizar. Avisale a Mati con una captura de esta ventana.
) else (
    echo.
    echo Listo. Abre chrome://extensions y pulsa recargar en AutoFicha.
)
pause

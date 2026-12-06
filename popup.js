document.addEventListener('DOMContentLoaded', () => {
    const fileInput = document.getElementById('pdfFile');
    const btnProcesar = document.getElementById('btnProcesar');
    const statusDiv = document.getElementById('status');

    const setStatus = (msg, state = 'info') => {
        statusDiv.textContent = msg;
        statusDiv.className = state;
    };

    btnProcesar.addEventListener('click', async () => {
        btnProcesar.disabled = true;

        try {
            const file = fileInput.files[0];
            if (!file) throw new Error('Selecciona un archivo PDF.');

            setStatus('Comprobando formulario y leyendo documento...', 'info');
            const base64Data = await fileToBase64(file);
            setStatus('Leyendo el PDF y verificando con una segunda lectura independiente...', 'info');

            const response = await new Promise((resolve, reject) => chrome.runtime.sendMessage({
                action: 'procesarFicha',
                pdfBase64: base64Data,
                fijos: globalThis.leerValoresOperativo ? globalThis.leerValoresOperativo() : {}
            }, response => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                    return;
                }
                resolve(response);
            }));

            if (!response?.success) throw new Error(response?.error || 'Respuesta inválida de la extensión.');
            const avisoAplicados = response.avisos?.length
                ? ` Hay ${response.avisos.length} aviso(s) que debes comprobar en la página.` : '';
            if (response.revisiones?.length) {
                setStatus(`Lectura terminada. Revisa ${response.revisiones.length} campo(s) dudoso(s) en el aviso de la página; no se modificaron.${avisoAplicados}`, 'warning');
            } else if (response.avisos?.length) {
                setStatus(`Datos completados.${avisoAplicados}`, 'warning');
            } else {
                setStatus('Datos verificados e inyectados. Revisa la ficha antes de guardar.', 'success');
            }
        } catch (error) {
            setStatus(`Error: ${error.message || 'No se pudo procesar el documento.'}`, 'error');
        } finally {
            btnProcesar.disabled = false;
        }
    });

    function fileToBase64(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                if (typeof reader.result !== 'string') {
                    reject(new Error('No se pudo leer el archivo PDF.'));
                    return;
                }
                const base64String = reader.result.split(',')[1];
                resolve(base64String);
            };
            reader.onerror = () => reject(new Error('Error al leer el archivo PDF.'));
            reader.readAsDataURL(file);
        });
    }
});
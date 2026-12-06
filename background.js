import { crearPrompt, crearSchema, resolverLecturas } from './extraccion.mjs';

// La clave vive en config.json, fuera de git (ver README). Se pasa aparte, no se publica.
let apiKey;
async function obtenerApiKey() {
    if (apiKey) return apiKey;
    let config = null;
    try {
        config = await (await fetch(chrome.runtime.getURL('config.json'))).json();
    } catch {
        // Archivo ausente o mal escrito: se informa abajo.
    }
    if (!config?.geminiApiKey) {
        throw new Error('Falta la clave de Gemini. Pon config.json en la carpeta de la extensión (ver README) y recárgala.');
    }
    apiKey = config.geminiApiKey;
    return apiKey;
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'procesarFicha') {
        procesarFicha(request.pdfBase64, request.fijos || {})
            .then(sendResponse)
            .catch(error => {
                console.error("Error en background:", error);
                sendResponse({ success: false, error: error.message || "Ocurrió un error inesperado." });
            });
        return true;
    }
});

async function procesarFicha(pdfBase64, fijos = {}) {
    const tab = await obtenerPestanaActiva();
    if (!tab?.id || !esPaginaPtrac(tab.url)) {
        throw new Error("Abre el formulario de fichas PTRAC y vuelve a intentarlo.");
    }

    let estadoFormulario;
    try {
        estadoFormulario = await enviarMensaje(tab.id, { action: 'verificarFormulario' });
    } catch {
        await inyectarScriptContenido(tab.id);
        estadoFormulario = await enviarMensaje(tab.id, { action: 'verificarFormulario' });
    }

    if (!estadoFormulario?.ready) {
        const faltantes = estadoFormulario?.missingFields?.join(", ");
        throw new Error(faltantes
            ? `No se encontró el formulario PTRAC completo. Faltan: ${faltantes}.`
            : "No se pudo verificar el formulario PTRAC en esta pestaña.");
    }

    const { datos, revisiones, avisos } = await procesarDocumento(pdfBase64, estadoFormulario.opciones || {}, fijos);
    if (!Object.values(datos).some(valor => valor.length) && !revisiones.length) {
        throw new Error('No se encontraron datos en el documento. No se modificó el formulario.');
    }
    const resultado = await enviarMensaje(tab.id, {
        action: 'inyectarDatos',
        datos,
        revisiones,
        avisos
    });

    if (!resultado?.success) {
        throw new Error(resultado?.error || "No se pudieron completar los datos del formulario.");
    }
    return resultado;
}

function obtenerPestanaActiva() {
    return new Promise((resolve, reject) => {
        chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
            if (chrome.runtime.lastError) {
                reject(new Error(chrome.runtime.lastError.message));
                return;
            }
            resolve(tabs[0]);
        });
    });
}

function enviarMensaje(tabId, message) {
    return new Promise((resolve, reject) => {
        chrome.tabs.sendMessage(tabId, message, response => {
            if (chrome.runtime.lastError) {
                reject(new Error(chrome.runtime.lastError.message));
                return;
            }
            resolve(response);
        });
    });
}

function inyectarScriptContenido(tabId) {
    return new Promise((resolve, reject) => {
        chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] }, () => {
            if (chrome.runtime.lastError) {
                reject(new Error(chrome.runtime.lastError.message));
                return;
            }
            resolve();
        });
    });
}

function esPaginaPtrac(url) {
    if (!url) return false;
    try {
        const pagina = new URL(url);
        return ['http:', 'https:'].includes(pagina.protocol)
            && pagina.hostname === 'ptrac.subdereenlinea.gov.cl';
    } catch {
        return false;
    }
}

async function procesarDocumento(pdfBase64, opciones, fijos = {}) {
    const primera = await leerDocumento(pdfBase64, opciones, false);
    const segunda = await leerDocumento(pdfBase64, opciones, true);
    const resultado = resolverLecturas(primera.lectura, segunda.lectura, opciones, fijos);
    if (primera.esquemaOmitido || segunda.esquemaOmitido) {
        resultado.avisos.unshift({
            campo: 'formato_respuesta',
            motivo: 'Gemini rechazo el esquema estructurado; se uso salida JSON sin esquema. Revisa manualmente todos los campos antes de guardar.'
        });
    }
    return resultado;
}

async function leerDocumento(pdfBase64, opciones, verificacion) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${await obtenerApiKey()}`;

    const payload = {
        contents: [
            {
                parts: [
                    { text: crearPrompt(opciones, verificacion) },
                    { inlineData: { mimeType: "application/pdf", data: pdfBase64 } }
                ]
            }
        ],
        generationConfig: {
            temperature: 0,
            responseMimeType: "application/json",
            responseSchema: crearSchema(opciones)
        }
    };

    let data;
    let esquemaOmitido = false;
    try {
        data = await solicitarGemini(url, payload);
    } catch (error) {
        if (!/generation_config\.response_schema:\s*cannot be empty/i.test(error.message)) throw error;

        const payloadSinEsquema = {
            ...payload,
            generationConfig: { ...payload.generationConfig }
        };
        payloadSinEsquema.contents = payload.contents.map(contenido => ({
            ...contenido,
            parts: contenido.parts.map((parte, partIndex) => partIndex === 0
                ? {
                    ...parte,
                    text: `${parte.text}\n\nDevuelve exactamente la estructura definida por este esquema JSON: ${JSON.stringify(payload.generationConfig.responseSchema)}`
                }
                : parte)
        }));
        delete payloadSinEsquema.generationConfig.responseSchema;
        data = await solicitarGemini(url, payloadSinEsquema);
        esquemaOmitido = true;
    }

    const candidato = data.candidates?.[0];
    if (!candidato || candidato.finishReason !== 'STOP') {
        throw new Error(`La IA no completó la lectura (${candidato?.finishReason || data.promptFeedback?.blockReason || 'sin respuesta'}). No se inyectaron datos.`);
    }
    const jsonText = candidato.content?.parts?.filter(part => !part.thought && typeof part.text === 'string')
        .map(part => part.text).join('');
    if (!jsonText) throw new Error('La IA devolvió una respuesta vacía. No se inyectaron datos.');
    try {
        return { lectura: JSON.parse(jsonText), esquemaOmitido };
    } catch {
        throw new Error('La IA devolvió JSON inválido. No se inyectaron datos.');
    }
}

async function solicitarGemini(url, payload) {
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
        throw new Error(data.error?.message || 'Falla en la API de Gemini');
    }
    return data;
}
const CAMPOS_REQUERIDOS = [
    ['nro_microchip', 'Número de microchip'],
    ['nombre_dueno', 'Nombre del dueño'],
    ['region_dueno_id', 'Región'],
    ['comuna_dueno_id', 'Comuna'],
    ['nombre_paciente', 'Nombre del paciente']
];

const CAMPOS_TEXTO = [
    ['nro_microchip', 'Número de microchip'],
    ['nombre_dueno', 'Nombre del dueño'],
    ['rut', 'RUT'],
    ['fecha_nacimiento_resp', 'Fecha de nacimiento del responsable'],
    ['telefono_fijo', 'Teléfono fijo'],
    ['telefono_movil', 'Teléfono móvil'],
    ['direccion', 'Dirección'],
    ['mail', 'Correo electrónico'],
    ['nombre_paciente', 'Nombre del paciente'],
    ['fecha_nacimiento', 'Fecha de nacimiento del paciente'],
    ['peso', 'Peso'],
    ['nro_animales', 'Número de animales'],
    ['razon_tenencia_otro', 'Razón de tenencia (otro)'],
    ['fecha_def', 'Fecha de defunción'],
    ['causa_def', 'Causa de defunción']
];

// Campos que la página autocompleta (p. ej. el veterinario de la sesión): solo se rellenan si están vacíos.
const CAMPOS_AUTOCOMPLETADOS = [
    ['nombre_vet', 'Nombre del veterinario'],
    ['rut_vet', 'RUT del veterinario']
];

// Orden importante: Sexo muestra Orquiectomía/Ovariohisterectomía y Resultado muestra Egreso.
const RADIOS_PACIENTE = [
    ['es_dueno', '¿Es dueño?'],
    ['especie', 'Especie'],
    ['sexo', 'Sexo'],
    ['tipo_tenencia', 'Tipo de tenencia'],
    ['obtencion', 'Obtención'],
    ['razon_tenencia', 'Razón de tenencia'],
    ['asistido_mv', 'Atención veterinaria previa'],
    ['microchip_nuevo', 'Microchip nuevo']
];
const RADIOS_RESULTADO = [
    ['resultado', 'Resultado'],
    ['obs_rechazo', 'Observación de rechazo'],
    ['momento_def', 'Momento de defunción'],
    ['egreso_entregada', 'Mascota entregada']
];
const RADIOS_PROCEDIMIENTO = ['ovariohisterectomia', 'orquiectomia'];

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'verificarFormulario') {
        const missingFields = CAMPOS_REQUERIDOS
            .filter(([id]) => !document.getElementById(id))
            .map(([, label]) => label);

        sendResponse({ ready: missingFields.length === 0, missingFields, opciones: obtenerOpciones() });
        return;
    }

    if (request.action === 'inyectarDatos') {
        ejecutarInyeccion(request.datos || {}, request.revisiones || [], request.avisos || [])
            .then(sendResponse)
            .catch(error => sendResponse({
                success: false,
                error: error.message || 'Ocurrió un error al completar el formulario.'
            }));
        return true;
    }
});

function obtenerOpciones() {
    const radios = {};
    [...RADIOS_PACIENTE, ...RADIOS_RESULTADO].map(([name]) => name)
        .concat(RADIOS_PROCEDIMIENTO)
        .forEach(name => {
            const etiquetas = radiosDe(name).map(etiquetaDe).filter(Boolean);
            if (etiquetas.length) radios[name] = etiquetas;
        });

    return {
        color: opcionesSelect('color'),
        region_dueno: opcionesSelect('region_dueno_id'),
        radios,
        entregadaEstado: checkboxesEstado().map(etiquetaDe).filter(Boolean)
    };
}

function opcionesSelect(id) {
    const select = document.getElementById(id);
    if (!select) return [];
    return [...select.options].filter(option => option.value).map(option => option.text.trim());
}

async function ejecutarInyeccion(datos, revisiones = [], avisos = []) {
    mostrarRevisiones(revisiones, avisos);
    const camposNoCompletados = [];
    const registrar = (etiqueta, resultado) => {
        if (!resultado) camposNoCompletados.push(etiqueta);
    };

    for (const [name, etiqueta] of RADIOS_PACIENTE) {
        registrar(etiqueta, setRadio(name, datos[name]));
    }
    await esperar(200);

    if (tieneValor(datos.procedimiento)) {
        registrar('Procedimiento (esterilización)', setProcedimiento(datos.procedimiento, datos.sexo));
    }

    for (const [name, etiqueta] of RADIOS_RESULTADO) {
        registrar(etiqueta, setRadio(name, datos[name]));
        await esperar(150);
    }

    if (Array.isArray(datos.entregadaEstado)) {
        registrar('Estado de egreso', sincronizarCheckboxesEstado(datos.entregadaEstado));
    }

    registrar('Región o comuna', await inyectarRegionYComuna(datos.region_dueno, datos.comuna_dueno));

    const valores = {
        ...datos,
        rut: formatearRut(datos.rut),
        telefono_movil: normalizarMovil(datos.telefono_movil),
        telefono_fijo: soloDigitos(datos.telefono_fijo),
        fecha_nacimiento_resp: normalizarFecha(datos.fecha_nacimiento_resp),
        fecha_nacimiento: normalizarFecha(datos.fecha_nacimiento),
        fecha_def: normalizarFecha(datos.fecha_def),
        peso: normalizarPeso(datos.peso),
        nro_animales: soloDigitos(datos.nro_animales),
        nro_microchip: soloDigitos(datos.nro_microchip)
    };
    for (const [id, etiqueta] of CAMPOS_TEXTO) {
        const borrarTelefono = id.startsWith('telefono_')
            && Object.hasOwn(datos, id) && datos[id] === '';
        registrar(etiqueta, setValorInput(id, valores[id], borrarTelefono));
    }

    registrar('Color', setSelectPorTexto('color', datos.color));
    registrar('Raza', await setTypeahead({
        texto: datos.raza,
        url: '/razas/typeahead/',
        extra: { especie: radiosDe('especie').find(r => r.checked)?.value || '' },
        campoTexto: 'raza_ta',
        campoId: 'raza_id',
        campoValor: 'raza'
    }));
    registrar('Comuna de obtención', await setTypeahead({
        texto: datos.comuna_obtencion,
        url: '/comunas/typeahead/',
        campoTexto: 'comuna_obtencion_ta',
        campoId: 'comuna_obtencion_id',
        campoValor: 'comuna_obtencion'
    }));

    await esperar(300);
    const valoresVet = { ...datos, rut_vet: formatearRut(datos.rut_vet) };
    for (const [id, etiqueta] of CAMPOS_AUTOCOMPLETADOS) {
        const el = document.getElementById(id);
        if (el && !el.value.trim()) registrar(etiqueta, setValorInput(id, valoresVet[id]));
    }

    if (camposNoCompletados.length > 0) {
        return {
            success: false,
            error: `Se completó el resto, pero revisa estos campos: ${camposNoCompletados.join(', ')}.`
        };
    }
    return { success: true, revisiones, avisos };
}

function mostrarRevisiones(revisiones, avisos = []) {
    document.getElementById('autoficha-revisiones')?.remove();
    if (!revisiones.length && !avisos.length) return;
    const aviso = document.createElement('div');
    aviso.id = 'autoficha-revisiones';
    aviso.setAttribute('role', 'alert');
    aviso.style.cssText = 'padding:16px;margin:12px;border:2px solid #b77900;background:#fff8df;color:#513900;white-space:pre-wrap;';
    const etiquetas = Object.fromEntries([
        ...CAMPOS_TEXTO, ...CAMPOS_AUTOCOMPLETADOS, ...RADIOS_PACIENTE, ...RADIOS_RESULTADO,
        ['procedimiento', 'Técnica de esterilización'], ['entregadaEstado', 'Estado de egreso'],
        ['region_dueno', 'Región'], ['comuna_dueno', 'Comuna'], ['color', 'Color'],
        ['raza', 'Raza'], ['comuna_obtencion', 'Comuna de obtención'],
        ['formato_respuesta', 'Formato de respuesta']
    ]);
    const lineas = lista => lista.map(({ campo, motivo }) => `${etiquetas[campo] || campo}: ${motivo}`).join('\n');
    const avisosAplicados = avisos.filter(({ campo }) => campo !== 'formato_respuesta');
    const avisosFormato = avisos.filter(({ campo }) => campo === 'formato_respuesta');
    aviso.textContent = [
        revisiones.length ? 'AutoFicha: revisión manual necesaria. Estos campos NO se modificaron; pueden conservar valores anteriores del formulario.\n'
            + lineas(revisiones) : '',
        avisosAplicados.length ? 'AutoFicha: correcciones o inferencias aplicadas. Estos datos SÍ se completaron; compruébalos antes de guardar.\n'
            + lineas(avisosAplicados) : '',
        avisosFormato.length ? 'AutoFicha: Gemini rechazó el esquema estructurado. Se utilizó salida JSON sin esquema; revisa manualmente todos los campos antes de guardar.\n'
            + lineas(avisosFormato) : ''
    ].filter(Boolean).join('\n\n');
    document.body.prepend(aviso);
}

/* --- Campos de texto y selects --- */

function setValorInput(id, valor, permitirVacio = false) {
    if (!tieneValor(valor) && !permitirVacio) return true;
    const el = document.getElementById(id);
    if (!el) return false;

    el.value = String(valor).trim().toLocaleUpperCase('es');
    despacharEventos(el);
    return true;
}

function setSelectPorTexto(id, textoABuscar) {
    if (!tieneValor(textoABuscar)) return true;
    const select = document.getElementById(id);
    if (!select) return false;

    const opciones = [...select.options].filter(option => option.value);
    const opcion = buscarCoincidencia(opciones, option => option.text, textoABuscar);
    if (!opcion) return false;

    select.value = opcion.value;
    despacharEventos(select);
    return true;
}

// Raza y comuna de obtención: la página consulta sugerencias al servidor y guarda el id en un campo oculto.
async function setTypeahead({ texto, url, extra = {}, campoTexto, campoId, campoValor }) {
    if (!tieneValor(texto)) return true;
    const input = document.getElementById(campoTexto);
    const oculto = document.getElementById(campoId);
    if (!input || !oculto) return false;

    const palabras = String(texto).split(/\s+/).filter(p => p.length > 2);
    // Raíces cortas cubren variaciones como "Mestiza" → "Mestizo".
    const raices = palabras.filter(p => p.length > 4).map(p => p.slice(0, -1));
    const busquedas = [...new Set([texto, ...palabras, ...raices])];
    for (const busqueda of busquedas) {
        let resultados;
        try {
            const respuesta = await fetch(url, {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                    'X-Requested-With': 'XMLHttpRequest'
                },
                body: new URLSearchParams({ search_key: busqueda, ...extra })
            });
            resultados = await respuesta.json();
        } catch (error) {
            console.warn(`[AutoFicha] Falló la búsqueda en ${url}:`, error);
            return false;
        }

        const elegido = Array.isArray(resultados) && buscarCoincidencia(resultados, r => r.value, texto);
        if (elegido) {
            input.readOnly = false;
            input.value = elegido.value;
            oculto.value = elegido.id;
            const campoNombre = document.getElementById(campoValor);
            if (campoNombre) campoNombre.value = elegido.value;
            [input, oculto, campoNombre].filter(Boolean).forEach(el => el.dispatchEvent(new Event('change', { bubbles: true })));
            return true;
        }
    }
    return false;
}

/* --- Radios y casillas --- */

const radiosDe = name => [...document.querySelectorAll(`input[type="radio"][name="${name}"]`)];
const checkboxesEstado = () => [...document.querySelectorAll('input[type="checkbox"][name^="entregadaEstado"]')];

function setRadio(name, valor) {
    if (!tieneValor(valor)) return true;
    const radio = buscarOpcion(radiosDe(name), valor);
    return radio ? marcar(radio) : false;
}

function setProcedimiento(valor, sexo) {
    const grupo = normalizarTexto(sexo) === 'macho' ? 'orquiectomia'
        : normalizarTexto(sexo) === 'hembra' ? 'ovariohisterectomia' : '';
    if (!grupo) return false;
    const radio = buscarOpcion(radiosDe(grupo), valor);
    return radio ? marcar(radio) : false;
}

function sincronizarCheckboxesEstado(estados) {
    const inputs = checkboxesEstado();
    const seleccionados = estados.map(estado => buscarOpcion(inputs, estado));
    if (!inputs.length || seleccionados.some(input => !input)) return false;
    for (const input of inputs) {
        const seleccionado = seleccionados.includes(input);
        if (input.checked === seleccionado) continue;
        input.click();
        if (input.checked !== seleccionado) {
            input.checked = seleccionado;
            despacharEventos(input);
        }
    }
    return inputs.every(input => input.checked === seleccionados.includes(input));
}

function buscarOpcion(inputs, buscado) {
    const coincidencias = inputs.filter(input => normalizarTexto(etiquetaDe(input)) === normalizarTexto(buscado));
    return coincidencias.length === 1 ? coincidencias[0] : null;
}

function marcar(input) {
    // click() ejecuta los manejadores de la página que muestran/ocultan campos dependientes.
    input.click();
    if (!input.checked) {
        input.checked = true;
        despacharEventos(input);
    }
    return input.checked;
}

function etiquetaDe(input) {
    if (input.id) {
        const label = document.querySelector(`label[for="${CSS.escape(input.id)}"]`);
        if (label) return label.innerText.trim();
    }
    const padre = input.closest('label');
    if (padre && padre.textContent.trim()) return padre.textContent.trim();

    // Texto suelto junto al input (p. ej. "<input type=radio> Canino").
    let nodo = input.nextSibling;
    while (nodo) {
        if (nodo.nodeType === Node.TEXT_NODE && nodo.textContent.trim()) return nodo.textContent.trim();
        if (nodo.nodeType === Node.ELEMENT_NODE) {
            if (nodo.matches('input, select, textarea, br')) break;
            if (nodo.textContent.trim()) return nodo.textContent.trim();
        }
        nodo = nodo.nextSibling;
    }
    return '';
}

/* --- Región y comuna (la comuna se carga por red al cambiar la región) --- */

async function inyectarRegionYComuna(regionTexto, comunaTexto) {
    if (!tieneValor(regionTexto) && !tieneValor(comunaTexto)) return true;

    const selectRegion = document.getElementById('region_dueno_id');
    const selectComuna = document.getElementById('comuna_dueno_id');
    if (!selectComuna || (tieneValor(regionTexto) && !selectRegion)) return false;

    const valorRegionAnterior = selectRegion?.value;
    const opcionesAnteriores = firmaOpciones(selectComuna);
    if (tieneValor(regionTexto) && !setSelectPorTexto('region_dueno_id', regionTexto)) return false;

    if (tieneValor(regionTexto) && selectRegion.value !== valorRegionAnterior) {
        const cargadas = await esperarComunas(selectComuna, opcionesAnteriores);
        if (!cargadas) return false;
    }

    if (!setSelectPorTexto('comuna_dueno_id', comunaTexto)) return false;
    const oculto = document.getElementById('comuna_dueno_id_hidden');
    if (oculto && selectComuna.value) oculto.value = selectComuna.value;
    return true;
}

function esperarComunas(selectComuna, opcionesAnteriores) {
    return new Promise(resolve => {
        let intentos = 0;
        const interval = setInterval(() => {
            const listo = selectComuna.options.length > 1
                && !selectComuna.disabled
                && firmaOpciones(selectComuna) !== opcionesAnteriores;
            if (listo) {
                clearInterval(interval);
                resolve(true);
            } else if (++intentos >= 50) {
                clearInterval(interval);
                resolve(false);
            }
        }, 200);
    });
}

const firmaOpciones = select => [...select.options].map(option => option.value).join('|');

/* --- Coincidencia de textos --- */

function buscarCoincidencia(elementos, obtenerTexto, buscado) {
    const objetivo = normalizarTexto(buscado);
    if (!objetivo) return null;
    const candidatos = elementos
        .map(el => ({ el, texto: normalizarTexto(obtenerTexto(el)) }))
        .filter(c => c.texto);

    const exacto = candidatos.find(c => c.texto === objetivo);
    if (exacto) return exacto.el;

    // Puntúa por palabras compartidas y penaliza las sobrantes ("negro gris cafe" no debe elegir "negro").
    const palabrasObjetivo = palabras(objetivo);
    let mejor = null;
    for (const c of candidatos) {
        const propias = palabras(c.texto);
        const compartidas = propias.filter(p => palabrasObjetivo.some(o => mismaPalabra(p, o))).length;
        const contiene = c.texto.includes(objetivo) || objetivo.includes(c.texto);
        if (!compartidas && !contiene) continue;
        const puntaje = compartidas * 10 + (contiene ? 5 : 0)
            - (propias.length - compartidas) * 3
            - (palabrasObjetivo.length - compartidas) * 3;
        if (!mejor || puntaje > mejor.puntaje) mejor = { el: c.el, puntaje };
    }
    return mejor?.el || null;
}

function mismaPalabra(a, b) {
    if (a === b) return true;
    // Tolera cambios de género/terminación en palabras largas ("mestiza" ≈ "mestizo").
    return a.length > 4 && b.length > 4 && a.length === b.length && a.slice(0, -1) === b.slice(0, -1);
}

function palabras(texto) {
    const ignoradas = new Set(['de', 'del', 'la', 'el', 'y', 'los', 'las', 'region']);
    return texto.split(/[^a-z0-9]+/).filter(p => p && !ignoradas.has(p));
}

function normalizarTexto(texto) {
    return String(texto ?? '')
        .replace(/\*/g, '')
        .toLocaleLowerCase('es')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[-_/]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/* --- Formatos --- */

function normalizarMovil(valor) {
    let digitos = soloDigitos(valor);
    if (!digitos) return '';
    if (digitos.length === 11 && digitos.startsWith('56')) digitos = digitos.slice(2);
    return digitos;
}

function formatearRut(valor) {
    const limpio = String(valor ?? '').toUpperCase().replace(/[^0-9K]/g, '');
    if (limpio.length < 2) return limpio;
    const cuerpo = limpio.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${cuerpo}-${limpio.slice(-1)}`;
}

function normalizarFecha(valor) {
    const partes = String(valor ?? '').match(/(\d{1,2})\D+(\d{1,2})\D+(\d{2,4})/);
    if (!partes) return valor;
    let [, dia, mes, anio] = partes;
    if (anio.length === 2) anio = (Number(anio) > new Date().getFullYear() % 100 ? '19' : '20') + anio;
    return `${dia.padStart(2, '0')}/${mes.padStart(2, '0')}/${anio}`;
}

function normalizarPeso(valor) {
    return String(valor ?? '').replace(/[^\d.,]/g, '').replace('.', ',');
}

function despacharEventos(elemento) {
    elemento.dispatchEvent(new Event('input', { bubbles: true }));
    elemento.dispatchEvent(new Event('change', { bubbles: true }));
    elemento.dispatchEvent(new Event('blur', { bubbles: true }));
}

const soloDigitos = valor => String(valor ?? '').replace(/\D/g, '');
const tieneValor = valor => valor !== undefined && valor !== null && String(valor).trim() !== '';
const esperar = ms => new Promise(resolve => setTimeout(resolve, ms));

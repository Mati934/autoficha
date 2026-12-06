/*
 * Diagnóstico del formulario PTRAC (pegar en la consola: F12 > Console).
 *
 * 1. Pega este script y presiona Enter: muestra la estructura de todos los campos.
 * 2. Rellena el formulario A MANO (región, especie, etc.). Cada cambio registra
 *    qué otros campos se habilitaron, cambiaron u obtuvieron opciones, y qué
 *    peticiones de red se hicieron (dependencias).
 * 3. Escribe AutoFichaDiag.reporte() en la consola: copia el informe completo
 *    al portapapeles para compartirlo.
 */
(() => {
    if (window.AutoFichaDiag) {
        console.warn('[Diag] Ya estaba activo. Usa AutoFichaDiag.reporte().');
        return;
    }

    const copiar = typeof copy === 'function' ? copy : null;
    const norm = t => (t || '').replace(/\s+/g, ' ').trim();
    const esVisible = el => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    const controles = () => [...document.querySelectorAll('input, select, textarea')]
        .filter(el => !['submit', 'button', 'image', 'reset'].includes(el.type));

    function etiqueta(el) {
        if (el.id) {
            const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
            if (l) return norm(l.innerText);
        }
        const padre = el.closest('label');
        if (padre) return norm(padre.innerText);

        let nodo = el.nextSibling;
        while (nodo) {
            if (nodo.nodeType === Node.TEXT_NODE && norm(nodo.textContent)) return norm(nodo.textContent);
            if (nodo.nodeType === Node.ELEMENT_NODE) {
                if (nodo.matches('input, select, textarea, br')) break;
                if (norm(nodo.innerText)) return norm(nodo.innerText);
            }
            nodo = nodo.nextSibling;
        }
        return '';
    }

    function tituloGrupo(el) {
        const propia = etiqueta(el);
        let ancestro = el.parentElement;
        for (let i = 0; i < 5 && ancestro; i++, ancestro = ancestro.parentElement) {
            const candidatos = [...ancestro.querySelectorAll('label, legend, strong, b, u, h4, h5, span')]
                .filter(c => !c.querySelector('input, select, textarea'))
                .filter(c => c.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
                .map(c => norm(c.innerText))
                .filter(t => t && t !== propia);
            if (candidatos.length) return candidatos[candidatos.length - 1];
        }
        return '';
    }

    function seccion(el) {
        const titulos = [...document.querySelectorAll('h1, h2, h3, h4, legend')]
            .filter(h => h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
        return titulos.length ? norm(titulos[titulos.length - 1].innerText) : '';
    }

    function manejadores(el) {
        const res = [];
        for (const attr of ['onchange', 'onclick', 'onblur', 'onkeyup', 'oninput', 'onfocus']) {
            if (el.getAttribute(attr)) res.push(`${attr}="${el.getAttribute(attr)}"`);
        }
        const jq = window.jQuery || window.$;
        if (jq && jq._data) {
            const eventos = jq._data(el, 'events');
            if (eventos) res.push(`jQuery: ${Object.keys(eventos).join(', ')}`);
        }
        return res.join(' | ');
    }

    function describir(el) {
        const esOpcion = ['radio', 'checkbox'].includes(el.type);
        const info = {
            seccion: seccion(el),
            grupo: esOpcion ? tituloGrupo(el) : '',
            etiqueta: esOpcion ? etiqueta(el) : (etiqueta(el) || tituloGrupo(el)),
            tag: el.tagName.toLowerCase(),
            type: el.type || '',
            id: el.id,
            name: el.name,
            value: el.value,
            required: el.required,
            disabled: el.disabled,
            readonly: el.readOnly || false,
            visible: esVisible(el),
            clases: el.className,
            placeholder: el.placeholder || '',
            maxlength: el.maxLength > 0 ? el.maxLength : '',
            autocomplete: el.getAttribute('autocomplete') || '',
            data: Object.keys(el.dataset).length ? JSON.stringify(el.dataset) : '',
            manejadores: manejadores(el)
        };
        if (el.tagName === 'SELECT') {
            info.opciones = [...el.options].map(o => `${o.value} = ${norm(o.text)}`);
        }
        return info;
    }

    function estructura() {
        const campos = controles().map(describir);
        const grupos = {};
        campos.filter(c => ['radio', 'checkbox'].includes(c.type)).forEach(c => {
            const clave = c.name || c.id;
            grupos[clave] ??= { tipo: c.type, grupo: c.grupo, seccion: c.seccion, opciones: [] };
            grupos[clave].opciones.push(`${c.value} = ${c.etiqueta}${c.id ? ` (#${c.id})` : ''}${c.visible ? '' : ' [oculto]'}`);
        });
        return { url: location.href, campos, grupos };
    }

    const claveDe = (el, i) => el.id
        ? `#${el.id}`
        : `${el.name || el.tagName}[${['radio', 'checkbox'].includes(el.type) ? el.value : i}]`;

    function foto() {
        const mapa = {};
        controles().forEach((el, i) => {
            mapa[claveDe(el, i)] = {
                value: el.value,
                checked: el.checked,
                disabled: el.disabled,
                readonly: el.readOnly,
                visible: esVisible(el),
                opciones: el.tagName === 'SELECT' ? el.options.length : undefined
            };
        });
        return mapa;
    }

    function diferencias(antes, despues, origen) {
        const cambios = [];
        for (const clave of new Set([...Object.keys(antes), ...Object.keys(despues)])) {
            if (clave === origen) continue;
            const a = antes[clave], d = despues[clave];
            if (!a) { cambios.push(`${clave}: APARECIÓ`); continue; }
            if (!d) { cambios.push(`${clave}: DESAPARECIÓ`); continue; }
            for (const prop of Object.keys(d)) {
                if (a[prop] !== d[prop]) cambios.push(`${clave}.${prop}: ${JSON.stringify(a[prop])} → ${JSON.stringify(d[prop])}`);
            }
        }
        return cambios;
    }

    const red = [];
    const registrarRed = (metodo, url, estado, cuerpo) => {
        const entrada = { metodo, url: String(url), estado, respuesta: String(cuerpo ?? '').slice(0, 400) };
        red.push(entrada);
        console.log('%c[Diag red]', 'color:#a0f', metodo, entrada.url, estado, entrada.respuesta);
    };

    const abrirOriginal = XMLHttpRequest.prototype.open;
    const enviarOriginal = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (metodo, url, ...resto) {
        this.__diag = { metodo, url };
        return abrirOriginal.call(this, metodo, url, ...resto);
    };
    XMLHttpRequest.prototype.send = function (cuerpo) {
        this.addEventListener('loadend', () => {
            let respuesta = '';
            try { respuesta = this.responseText; } catch { respuesta = '(binario)'; }
            const detalle = cuerpo ? ` [body: ${String(cuerpo).slice(0, 200)}]` : '';
            registrarRed(this.__diag?.metodo, `${this.__diag?.url}${detalle}`, this.status, respuesta);
        });
        return enviarOriginal.call(this, cuerpo);
    };
    const fetchOriginal = window.fetch;
    window.fetch = async (...args) => {
        const resp = await fetchOriginal(...args);
        resp.clone().text()
            .then(t => registrarRed(args[1]?.method || 'GET', args[0]?.url || args[0], resp.status, t))
            .catch(() => {});
        return resp;
    };

    const cambios = [];
    let fotoAnterior = foto();
    const alCambiar = evento => {
        const el = evento.target;
        if (!el.matches?.('input, select, textarea')) return;
        const origen = claveDe(el, controles().indexOf(el));
        const antes = fotoAnterior;
        setTimeout(() => {
            const despues = foto();
            const efectos = diferencias(antes, despues, origen);
            fotoAnterior = despues;
            const valor = ['radio', 'checkbox'].includes(el.type) ? `${el.value} checked=${el.checked}` : el.value;
            cambios.push({ evento: evento.type, campo: origen, valor, efectos });
            console.groupCollapsed(`%c[Diag] ${evento.type} en ${origen} = ${valor} → ${efectos.length} efecto(s)`, 'color:#087e8b;font-weight:bold');
            efectos.forEach(e => console.log(e));
            console.groupEnd();
        }, 2000);
    };
    document.addEventListener('change', alCambiar, true);

    const datos = estructura();
    console.log('%c[Diag] Estructura del formulario', 'color:#087e8b;font-weight:bold;font-size:14px');
    console.table(datos.campos.map(({ opciones, ...resto }) => resto));
    console.log('%c[Diag] Grupos de radios/checkboxes', 'color:#087e8b;font-weight:bold');
    console.log(datos.grupos);
    console.log('%c[Diag] Selects y sus opciones', 'color:#087e8b;font-weight:bold');
    datos.campos.filter(c => c.opciones).forEach(c => console.log(`#${c.id || c.name} (${c.etiqueta})`, c.opciones));
    console.log('%c[Diag] Ahora rellena el formulario a mano. Al terminar ejecuta: AutoFichaDiag.reporte()', 'color:#c34444;font-weight:bold;font-size:13px');

    window.AutoFichaDiag = {
        estructura,
        cambios,
        red,
        reporte() {
            const informe = JSON.stringify({ ...estructura(), cambios, red }, null, 2);
            if (copiar) {
                copiar(informe);
                console.log(`%c[Diag] Informe copiado al portapapeles (${informe.length} caracteres). Pégalo en un archivo .json y compártelo.`, 'color:#25805b;font-weight:bold');
            } else {
                console.log(informe);
            }
            return 'OK';
        }
    };
})();

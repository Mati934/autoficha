// "Valores del operativo": datos iguales en todas las fichas de un operativo (región, técnica,
// veterinario...). Se guardan en la extensión y se completan sin depender de la lectura de la IA.
(() => {
    const CLAVE = 'valoresOperativo';
    let valores = {};

    const guardar = () => chrome.storage.local.set({ [CLAVE]: valores });
    const activos = () => Object.keys(valores).length;

    globalThis.leerValoresOperativo = () => ({ ...valores });

    // Compara con el manifest publicado en GitHub. Sin conexión o con error, no muestra nada.
    const MANIFEST_PUBLICADO = 'https://raw.githubusercontent.com/Mati934/autoficha/main/manifest.json';
    const partes = v => String(v).split('.').map(n => Number(n) || 0);
    const esMayor = (a, b) => {
        const [x, y] = [partes(a), partes(b)];
        for (let i = 0; i < Math.max(x.length, y.length); i++) {
            if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
        }
        return false;
    };
    async function avisarVersionNueva() {
        const aviso = document.getElementById('versionNueva');
        if (!aviso) return;
        try {
            const respuesta = await fetch(MANIFEST_PUBLICADO, { cache: 'no-store' });
            if (!respuesta.ok) return;
            const { version } = await respuesta.json();
            if (!esMayor(version, chrome.runtime.getManifest().version)) return;
            aviso.textContent = `Hay una versión nueva (v${version}). Haz doble clic en actualizar.bat y luego recarga la extensión en chrome://extensions.`;
            aviso.hidden = false;
        } catch {
            // Sin conexión: se revisa la próxima vez que se abra el popup.
        }
    }

    document.addEventListener('DOMContentLoaded', async () => {
        const version = document.getElementById('version');
        if (version) version.textContent = `v${chrome.runtime.getManifest().version}`;
        avisarVersionNueva();

        const lista = document.getElementById('operativoCampos');
        const resumen = document.getElementById('operativoResumen');
        const btnQuitar = document.getElementById('operativoQuitar');
        const guardado = await chrome.storage.local.get(CLAVE);
        valores = guardado[CLAVE] || {};

        const actualizarResumen = () => {
            const n = activos();
            resumen.textContent = n ? `${n} activo${n === 1 ? '' : 's'}` : 'ninguno';
            resumen.className = n ? 'contador activo' : 'contador';
            btnQuitar.hidden = !n;
        };
        const fijar = (campo, valor) => {
            if (valor === undefined || valor === '') delete valores[campo];
            else valores[campo] = valor;
            guardar();
            actualizarResumen();
        };

        for (const def of globalThis.CAMPOS_OPERATIVO) {
            const fila = document.createElement('div');
            fila.className = 'fila';
            const id = `op_${def.campo}`;
            const etiqueta = document.createElement('label');
            etiqueta.htmlFor = id;
            etiqueta.textContent = def.etiqueta;
            fila.append(etiqueta);

            if (def.tipo === 'multiple') {
                // Activar el interruptor fija la lista, aunque no haya casillas marcadas.
                const activo = Array.isArray(valores[def.campo]);
                const interruptor = document.createElement('input');
                interruptor.type = 'checkbox';
                interruptor.id = id;
                interruptor.checked = activo;
                etiqueta.prepend(interruptor);
                const casillas = document.createElement('div');
                casillas.className = 'casillas';
                casillas.hidden = !activo;
                const leer = () => [...casillas.querySelectorAll('input:checked')].map(c => c.value);
                for (const opcion of def.opciones) {
                    const l = document.createElement('label');
                    const c = document.createElement('input');
                    c.type = 'checkbox';
                    c.value = opcion;
                    c.checked = activo && valores[def.campo].includes(opcion);
                    c.addEventListener('change', () => fijar(def.campo, leer()));
                    l.append(c, ` ${opcion}`);
                    casillas.append(l);
                }
                interruptor.addEventListener('change', () => {
                    casillas.hidden = !interruptor.checked;
                    fijar(def.campo, interruptor.checked ? leer() : undefined);
                });
                fila.append(casillas);
            } else if (def.tipo === 'texto') {
                const input = document.createElement('input');
                input.type = 'text';
                input.id = id;
                input.placeholder = def.ejemplo ? `Leer de la ficha (ej. ${def.ejemplo})` : 'Leer de la ficha';
                input.value = valores[def.campo] || '';
                input.addEventListener('change', () => fijar(def.campo, input.value.trim()));
                fila.append(input);
            } else {
                const select = document.createElement('select');
                select.id = id;
                select.append(new Option('Leer de la ficha', ''));
                def.opciones.forEach(opcion => select.append(new Option(opcion, opcion)));
                select.value = valores[def.campo] || '';
                select.addEventListener('change', () => fijar(def.campo, select.value));
                fila.append(select);
            }
            lista.append(fila);
        }

        btnQuitar.addEventListener('click', () => {
            valores = {};
            guardar();
            lista.querySelectorAll('select, input[type="text"]').forEach(el => { el.value = ''; });
            lista.querySelectorAll('input[type="checkbox"]').forEach(el => { el.checked = false; });
            lista.querySelectorAll('.casillas').forEach(el => { el.hidden = true; });
            actualizarResumen();
        });
        actualizarResumen();
    });
})();

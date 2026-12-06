import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { CAMPOS, crearPrompt, crearSchema, resolverLecturas, rutValido } from './extraccion.mjs';

const opciones = {
    radios: {
        especie: ['Canino', 'Felino'],
        sexo: ['Macho', 'Hembra'],
        obtencion: ['Compra', 'Regalo', 'Recogido', 'Adopción', 'Nació en casa', 'N/a'],
        razon_tenencia: ['Compañía', 'Trabajo', 'Otro'],
        asistido_mv: ['Si', 'No', 'N/S'],
        microchip_nuevo: ['Si', 'No'],
        ovariohisterectomia: ['Línea alba', 'Flanco izquierdo', 'Flanco derecho', 'Mixto'],
        orquiectomia: ['Pre escrotal', 'Escrotal', 'Pre escrotal/inguinal', 'Escrotal/inguinal'],
        resultado: ['Finalizado con éxito', 'Suspendido', 'Rechazado', 'Fallecido'],
        egreso_entregada: ['Viva', 'Fallecida']
    },
    entregadaEstado: ['Consciente', 'Se levanta sola', 'Limpia', 'Identidad corroborada con microchip', 'Herida sin sangre']
};

function lecturaVacia() {
    return Object.fromEntries(CAMPOS.map(campo => [campo, {
        valor: campo === 'entregadaEstado' ? [] : '',
        estado: 'ausente', metodo: 'ninguno', motivo: 'Sin dato escrito',
        alternativas: [], casillas: [],
        ...(campo === 'peso' ? { original: '', fecha_referencia: '' } : {})
    }]));
}

function seguro(lectura, campo, valor, catalogo) {
    lectura[campo] = {
        valor, estado: 'seguro', metodo: 'visual', motivo: 'Trazo visible en el documento',
        alternativas: [],
        ...(campo === 'peso' ? { original: valor, fecha_referencia: '' } : {}),
        casillas: catalogo ? catalogo.map(opcion => ({
            opcion, marca: (Array.isArray(valor) ? valor.includes(opcion) : valor === opcion) ? 'marcada' : 'vacia'
        })) : []
    };
    return lectura;
}

test('schema exige valor, incertidumbre y evidencia para todos los campos', () => {
    const schema = crearSchema(opciones);
    assert.deepEqual(schema.required, CAMPOS);
    assert.deepEqual(schema.properties.entregadaEstado.properties.valor.items.enum, opciones.entregadaEstado);
    assert.deepEqual(schema.properties.obtencion.properties.valor.enum, ['', ...opciones.radios.obtencion]);
    assert.ok(crearPrompt(opciones).includes('tachado'));
    assert.ok(crearPrompt(opciones, true).includes('independiente'));
    assert.ok(crearPrompt(opciones).includes('SIEMPRE empieza por 9'));
    assert.ok(schema.properties.peso.required.includes('original'));
    assert.ok(schema.properties.peso.required.includes('fecha_referencia'));
});

test('casillas del ejemplo: regalo, compañía, hembra, flanco izquierdo y todas las de egreso', () => {
    const a = lecturaVacia();
    for (const [campo, valor] of [
        ['sexo', 'Hembra'], ['obtencion', 'Regalo'], ['razon_tenencia', 'Compañía'],
        ['asistido_mv', 'No'], ['microchip_nuevo', 'Si'], ['resultado', 'Finalizado con éxito'],
        ['egreso_entregada', 'Viva']
    ]) seguro(a, campo, valor, opciones.radios[campo]);
    seguro(a, 'procedimiento', 'Flanco izquierdo', [
        ...opciones.radios.ovariohisterectomia, ...opciones.radios.orquiectomia
    ]);
    seguro(a, 'entregadaEstado', opciones.entregadaEstado, opciones.entregadaEstado);
    const resultado = resolverLecturas(a, structuredClone(a), opciones);
    assert.deepEqual(resultado.revisiones, []);
    assert.equal(resultado.datos.procedimiento, 'Flanco izquierdo');
    assert.equal(resultado.datos.obtencion, 'Regalo');
    assert.deepEqual(resultado.datos.entregadaEstado, opciones.entregadaEstado);
});

test('dos lecturas de 9 y 7 que discrepan no se inyectan', () => {
    const a = seguro(lecturaVacia(), 'telefono_movil', '912345678');
    const b = seguro(lecturaVacia(), 'telefono_movil', '972345678');
    const resultado = resolverLecturas(a, b, opciones);
    assert.equal(resultado.datos.telefono_movil, undefined);
    assert.equal(resultado.revisiones[0].campo, 'telefono_movil');
});

test('móvil antepone o corrige solo el primer 9, con aviso y acuerdo en los otros ocho', () => {
    for (const valor of ['12345678', '712345678']) {
        const a = seguro(lecturaVacia(), 'telefono_movil', valor);
        const b = seguro(lecturaVacia(), 'telefono_movil', '912345678');
        const resultado = resolverLecturas(a, b, opciones);
        assert.equal(resultado.datos.telefono_movil, '912345678');
        assert.equal(resultado.revisiones.length, 0);
        assert.equal(resultado.avisos[0].campo, 'telefono_movil');
        assert.equal(a.telefono_movil.valor, valor);
    }
    const invalido = seguro(lecturaVacia(), 'telefono_movil', '9123456789');
    assert.equal(resolverLecturas(invalido, structuredClone(invalido), opciones).datos.telefono_movil, undefined);
    const a = seguro(lecturaVacia(), 'telefono_movil', '+56912345678');
    const b = seguro(lecturaVacia(), 'telefono_movil', '912345678');
    assert.equal(resolverLecturas(a, b, opciones).revisiones.length, 0);
});

test('RUT usa módulo 11 para rechazar, sin corregir; microchip exige 15 dígitos', () => {
    assert.ok(rutValido('12.345.678-5'));
    assert.ok(!rutValido('12.345.678-9'));
    const a = seguro(lecturaVacia(), 'rut', '12.345.678-9');
    seguro(a, 'nro_microchip', '90000000000000');
    const resultado = resolverLecturas(a, structuredClone(a), opciones);
    assert.equal(resultado.revisiones.length, 2);
    assert.deepEqual(resultado.datos, { telefono_fijo: '', telefono_movil: '' });
});

test('móvil leído como fijo se reclasifica sin duplicar y sin depender del orden de lectura', () => {
    const a = seguro(lecturaVacia(), 'telefono_fijo', '9 1234 5678');
    const b = seguro(lecturaVacia(), 'telefono_movil', '+56 9 1234 5678');
    for (const [primera, segunda] of [[a, b], [b, a]]) {
        const resultado = resolverLecturas(primera, segunda, opciones);
        assert.equal(resultado.datos.telefono_movil, '912345678');
        assert.equal(resultado.datos.telefono_fijo, '');
        assert.equal(resultado.revisiones.length, 0);
        assert.equal(resultado.avisos[0].campo, 'telefono_movil');
    }
    seguro(a, 'telefono_movil', '912345678');
    const duplicado = resolverLecturas(a, structuredClone(a), opciones);
    assert.equal(duplicado.datos.telefono_fijo, '');
    assert.equal(duplicado.datos.telefono_movil, '912345678');
});

test('fijo real se conserva, fijo inválido se rechaza y dos móviles distintos requieren revisión', () => {
    const a = seguro(lecturaVacia(), 'telefono_fijo', '+56 (2) 2345-6789');
    seguro(a, 'telefono_movil', '912345678');
    let resultado = resolverLecturas(a, structuredClone(a), opciones);
    assert.equal(resultado.datos.telefono_fijo, '223456789');
    assert.equal(resultado.datos.telefono_movil, '912345678');
    assert.deepEqual(resultado.avisos, []);
    a.telefono_fijo.valor = '123456789';
    resultado = resolverLecturas(a, structuredClone(a), opciones);
    assert.equal(resultado.datos.telefono_fijo, undefined);
    a.telefono_fijo.valor = '987654321';
    resultado = resolverLecturas(a, structuredClone(a), opciones);
    assert.equal(resultado.datos.telefono_fijo, undefined);
    assert.equal(resultado.datos.telefono_movil, undefined);
    assert.equal(resultado.revisiones.length, 2);
});

test('corregir primer 9 no convierte una lectura dudosa en segura ni resuelve diferencias internas', () => {
    const a = seguro(lecturaVacia(), 'telefono_movil', '712345678');
    const b = seguro(lecturaVacia(), 'telefono_movil', '912345679');
    assert.equal(resolverLecturas(a, b, opciones).datos.telefono_movil, undefined);
    b.telefono_movil.valor = '912345678';
    a.telefono_movil.estado = 'dudoso';
    assert.equal(resolverLecturas(a, b, opciones).datos.telefono_movil, undefined);
});

function pesoInferido() {
    const a = seguro(lecturaVacia(), 'especie', 'Canino', opciones.radios.especie);
    seguro(a, 'raza', 'Labrador');
    seguro(a, 'fecha_nacimiento', '01/01/2024');
    seguro(a, 'peso', '20,5');
    Object.assign(a.peso, {
        original: '205', fecha_referencia: '03/10/2026', metodo: 'inferencia_coma',
        alternativas: ['205', '2,05'],
        motivo: 'Coma ausente; perro Labrador adulto de 2 años, otras posiciones incompatibles con el tamaño observado.'
    });
    return a;
}

test('peso inferido conserva dígitos, exige acuerdo y avisa del valor aplicado', () => {
    const a = pesoInferido();
    const resultado = resolverLecturas(a, structuredClone(a), opciones);
    assert.equal(resultado.datos.peso, '20,5');
    assert.deepEqual(resultado.revisiones, []);
    assert.equal(resultado.avisos[0].campo, 'peso');
    assert.match(resultado.avisos[0].motivo, /20,5 kg con coma inferida/);
    assert.equal(a.peso.original, '205');
});

test('peso inferido falla con discrepancias, contexto incompleto, fecha imposible o dígitos alterados', () => {
    for (const modificar of [
        a => { a.peso.valor = '2,05'; },
        a => { a.peso.original = '2,05'; },
        a => { a.peso.valor = '20,6'; },
        a => { a.peso.alternativas = ['205']; },
        a => { a.peso.alternativas = ['205', '2,06']; },
        a => { a.peso.fecha_referencia = ''; },
        a => { a.peso.fecha_referencia = '31/02/2026'; },
        a => { a.peso.fecha_referencia = '03/10/2025'; },
        a => { a.fecha_nacimiento.valor = '01/01/2027'; },
        a => { a.raza.estado = 'dudoso'; },
        a => { a.especie.estado = 'ausente'; a.especie.valor = ''; },
        a => { a.peso.metodo = 'visual'; }
    ]) {
        const a = pesoInferido();
        const b = structuredClone(a);
        modificar(b);
        const resultado = resolverLecturas(a, b, opciones);
        assert.equal(resultado.datos.peso, undefined);
        assert.ok(resultado.revisiones.some(r => r.campo === 'peso'));
    }
});

test('peso claramente escrito no se mueve por expectativas de raza o edad', () => {
    const a = seguro(lecturaVacia(), 'peso', '2.05');
    let resultado = resolverLecturas(a, structuredClone(a), opciones);
    assert.equal(resultado.datos.peso, '2,05');
    assert.deepEqual(resultado.avisos, []);
    a.peso.valor = '20,5';
    resultado = resolverLecturas(a, structuredClone(a), opciones);
    assert.equal(resultado.datos.peso, undefined);
});

test('duda en cualquier texto se informa, aunque ambas lecturas propongan lo mismo', () => {
    const a = seguro(lecturaVacia(), 'direccion', 'CALLE EJEMPLO 123');
    const b = structuredClone(a);
    b.direccion.estado = 'dudoso';
    b.direccion.motivo = 'No se distingue el número';
    const resultado = resolverLecturas(a, b, opciones);
    assert.equal(resultado.datos.direccion, undefined);
    assert.match(resultado.revisiones[0].motivo, /No se distingue/);
});

test('ausente con un valor o una marca no se trata como ausencia confirmada', () => {
    const a = lecturaVacia();
    a.obtencion.casillas = [{ opcion: 'Regalo', marca: 'marcada' }];
    const resultado = resolverLecturas(a, structuredClone(a), opciones);
    assert.equal(resultado.revisiones[0].campo, 'obtencion');
});

test('una casilla marcada requiere evidencia completa y no admite dos seleccionadas', () => {
    for (const modificar of [
        d => { d.casillas.pop(); },
        d => { d.casillas[0].marca = 'marcada'; },
        d => { d.casillas[0].marca = 'dudosa'; },
        d => { d.valor = '1'; },
        d => { d.casillas = []; }
    ]) {
        const a = seguro(lecturaVacia(), 'obtencion', 'Regalo', opciones.radios.obtencion);
        modificar(a.obtencion);
        const resultado = resolverLecturas(a, structuredClone(a), opciones);
        assert.equal(resultado.datos.obtencion, undefined);
        assert.equal(resultado.revisiones.length, 1);
    }
});

test('descarte permite una candidata con indicio, no una opción ausente o varias dudas', () => {
    const a = seguro(lecturaVacia(), 'obtencion', 'Regalo', opciones.radios.obtencion);
    a.obtencion.metodo = 'descarte';
    a.obtencion.motivo = 'Trazo tenue sobre Regalo, las otras casillas están presentes y vacías';
    a.obtencion.casillas[1].marca = 'dudosa';
    assert.equal(resolverLecturas(a, structuredClone(a), opciones).datos.obtencion, 'Regalo');
    for (const marca of ['no_presente', 'dudosa', 'marcada']) {
        const b = structuredClone(a);
        b.obtencion.casillas[0].marca = marca;
        assert.equal(resolverLecturas(b, structuredClone(b), opciones).datos.obtencion, undefined);
    }
});

test('checkboxes son independientes: lista parcial dudosa se retiene para revisión', () => {
    const a = seguro(lecturaVacia(), 'entregadaEstado', ['Consciente'], opciones.entregadaEstado);
    a.entregadaEstado.casillas[1].marca = 'dudosa';
    a.entregadaEstado.metodo = 'descarte';
    assert.equal(resolverLecturas(a, structuredClone(a), opciones).datos.entregadaEstado, undefined);
    const b = seguro(lecturaVacia(), 'entregadaEstado', [], opciones.entregadaEstado);
    assert.deepEqual(resolverLecturas(b, structuredClone(b), opciones).datos.entregadaEstado, []);
});

test('sexo no confirmado o incompatible impide inyectar técnica de cirugía', () => {
    const a = seguro(lecturaVacia(), 'procedimiento', 'Flanco izquierdo', [
        ...opciones.radios.ovariohisterectomia, ...opciones.radios.orquiectomia
    ]);
    assert.equal(resolverLecturas(a, structuredClone(a), opciones).datos.procedimiento, undefined);
    seguro(a, 'sexo', 'Macho', opciones.radios.sexo);
    assert.equal(resolverLecturas(a, structuredClone(a), opciones).datos.procedimiento, undefined);
});

test('no se inventa comuna de obtención ni se acepta fecha imposible o correo inválido', () => {
    const a = seguro(lecturaVacia(), 'comuna_dueno', 'Comuna de ejemplo');
    seguro(a, 'fecha_nacimiento', '31/02/2026');
    seguro(a, 'mail', 'ejemplo@');
    const resultado = resolverLecturas(a, structuredClone(a), opciones);
    assert.equal(resultado.datos.comuna_obtencion, undefined);
    assert.equal(resultado.revisiones.length, 2);
});

test('inferir texto por descarte exige alternativas y conserva advertencias en contradicciones', () => {
    const a = seguro(lecturaVacia(), 'direccion', 'CALLE EJEMPLO 123');
    a.direccion.metodo = 'descarte';
    assert.equal(resolverLecturas(a, structuredClone(a), opciones).datos.direccion, undefined);
    a.direccion.alternativas = ['CALLE EJEMPLO 723'];
    assert.equal(resolverLecturas(a, structuredClone(a), opciones).datos.direccion, 'CALLE EJEMPLO 123');
    seguro(a, 'resultado', 'Fallecido', opciones.radios.resultado);
    seguro(a, 'egreso_entregada', 'Viva', opciones.radios.egreso_entregada);
    seguro(a, 'fecha_def', '01/01/2026');
    const resultado = resolverLecturas(a, structuredClone(a), opciones);
    assert.equal(resultado.datos.resultado, undefined);
    assert.equal(resultado.datos.egreso_entregada, undefined);
    assert.equal(resultado.datos.fecha_def, undefined);
    assert.equal(resultado.revisiones.length, 3);
});

test('JSON incompleto o con tipos incorrectos falla explícitamente antes de inyectar', () => {
    assert.throws(() => resolverLecturas({}, {}, opciones), /incompleta/);
    const a = lecturaVacia();
    a.entregadaEstado.valor = 'Consciente';
    assert.throws(() => resolverLecturas(a, a, opciones), /entregadaEstado/);
});

async function cargarContenido(inputs = []) {
    const source = await readFile(new URL('./content.js', import.meta.url), 'utf8');
    const contexto = vm.createContext({
        chrome: { runtime: { onMessage: { addListener() {} } } },
        document: {
            querySelectorAll(selector) {
                return inputs.filter(input => selector.includes('checkbox')
                    ? input.type === 'checkbox' : input.type === 'radio' && selector.includes(`name="${input.name}"`));
            }
        },
        setTimeout, console, Event
    });
    vm.runInContext(source, contexto);
    return contexto;
}

function input(name, label, checked = false, type = 'radio') {
    return {
        name, type, checked, value: label.toLowerCase(),
        closest: () => ({ textContent: label }),
        click() { this.checked = !this.checked; },
        dispatchEvent() {}
    };
}

test('inyección no usa coincidencias parciales, posiciones ni values numéricos', async () => {
    const pre = input('orquiectomia', 'Pre escrotal');
    const esc = input('orquiectomia', 'Escrotal');
    const ctx = await cargarContenido([pre, esc]);
    assert.equal(ctx.buscarOpcion([pre, esc], 'Escrotal'), esc);
    assert.equal(ctx.buscarOpcion([pre, esc], 'escrot'), null);
    assert.equal(ctx.buscarOpcion([pre, esc], '1'), null);
    assert.equal(ctx.setProcedimiento('Escrotal', 'Hembra'), false);
    assert.equal(ctx.setProcedimiento('Escrotal', 'Macho'), true);
    assert.equal(esc.checked, true);
    assert.equal(pre.checked, false);
});

test('egreso desmarca valores anteriores y no altera nada si la opción es inválida', async () => {
    const consciente = input('entregadaEstado[1]', 'Consciente', false, 'checkbox');
    const limpia = input('entregadaEstado[3]', 'Limpia', true, 'checkbox');
    const ctx = await cargarContenido([consciente, limpia]);
    assert.equal(ctx.sincronizarCheckboxesEstado(['Consciente']), true);
    assert.equal(consciente.checked, true);
    assert.equal(limpia.checked, false);
    assert.equal(ctx.sincronizarCheckboxesEstado(['inexistente']), false);
    assert.equal(consciente.checked, true);
    assert.equal(ctx.sincronizarCheckboxesEstado([]), true);
    assert.equal(consciente.checked, false);
    assert.equal(ctx.normalizarMovil('712345678'), '712345678');
    assert.equal(ctx.normalizarMovil('12345678'), '12345678');
    assert.equal(ctx.normalizarMovil('+56912345678'), '912345678');
});

test('background envía dos consultas sin historial ni primera respuesta y entrega avisos', async () => {
    const source = await readFile(new URL('./background.js', import.meta.url), 'utf8');
    const a = seguro(lecturaVacia(), 'telefono_movil', '912345678');
    const b = seguro(lecturaVacia(), 'telefono_movil', '972345678');
    const peticiones = [];
    let enviado;
    const ctx = vm.createContext({
        crearPrompt, crearSchema, resolverLecturas, URL, console,
        chrome: {
            runtime: { onMessage: { addListener() {} } },
            tabs: {
                query(_query, callback) { callback([{ id: 1, url: 'http://ptrac.subdereenlinea.gov.cl/formulario' }]); },
                sendMessage(_id, mensaje, callback) {
                    if (mensaje.action === 'verificarFormulario') callback({ ready: true, opciones });
                    else {
                        enviado = mensaje;
                        callback({ success: true, revisiones: mensaje.revisiones, avisos: mensaje.avisos });
                    }
                }
            }
        },
        async fetch(_url, request) {
            peticiones.push(JSON.parse(request.body));
            return {
                ok: true,
                async json() {
                    return { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(peticiones.length === 1 ? a : b) }] } }] };
                }
            };
        }
    });
    vm.runInContext(source.replace(/^import .*;\r?\n/, ''), ctx);
    ctx.obtenerApiKey = async () => 'clave-prueba';
    const resultado = await ctx.procesarFicha('pdf-sintetico');
    assert.equal(peticiones.length, 2);
    for (const request of peticiones) {
        assert.equal(request.contents.length, 1);
        assert.equal(request.contents[0].parts.length, 2);
        assert.equal(request.contents[0].parts[1].inlineData.data, 'pdf-sintetico');
        assert.equal(request.generationConfig.temperature, 0);
        assert.ok(request.generationConfig.responseSchema);
        assert.ok(!request.contents[0].parts[0].text.includes('912345678'));
    }
    assert.ok(peticiones[1].contents[0].parts[0].text.includes('independiente'));
    assert.equal(enviado.datos.telefono_movil, undefined);
    assert.equal(resultado.revisiones[0].campo, 'telefono_movil');
    ctx.fetch = async () => ({
        ok: true,
        json: async () => ({
            candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(pesoInferido()) }] } }]
        })
    });
    const inferido = await ctx.procesarFicha('pdf-con-peso');
    assert.equal(enviado.datos.peso, '20,5');
    assert.equal(enviado.avisos[0].campo, 'peso');
    assert.equal(inferido.avisos[0].campo, 'peso');
    enviado = undefined;
    ctx.fetch = async () => ({
        ok: true,
        json: async () => ({
            candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(lecturaVacia()) }] } }]
        })
    });
    await assert.rejects(ctx.procesarFicha('pdf-vacio'), /No se encontraron datos/);
    assert.equal(enviado, undefined);
});

test('Gemini reintenta sin esquema estructurado solo si informa que esta vacio y avisa', async () => {
    const source = await readFile(new URL('./background.js', import.meta.url), 'utf8');
    const lectura = lecturaVacia();
    const peticiones = [];
    const ctx = vm.createContext({
        crearPrompt, crearSchema, resolverLecturas, URL, console,
        chrome: { runtime: { onMessage: { addListener() {} } } },
        async fetch(_url, request) {
            const payload = JSON.parse(request.body);
            peticiones.push(payload);
            if (payload.generationConfig.responseSchema) {
                return {
                    ok: false,
                    async json() {
                        return {
                            error: {
                                message: 'GenerateContentRequest.generation_config.response_schema: cannot be empty'
                            }
                        };
                    }
                };
            }
            return {
                ok: true,
                async json() {
                    return { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(lectura) }] } }] };
                }
            };
        }
    });
    vm.runInContext(source.replace(/^import .*;\r?\n/, ''), ctx);
    ctx.obtenerApiKey = async () => 'clave-prueba';

    const resultado = await ctx.procesarDocumento('pdf-sintetico', opciones);

    assert.equal(peticiones.length, 4);
    assert.ok(peticiones[0].generationConfig.responseSchema);
    assert.ok(!peticiones[1].generationConfig.responseSchema);
    assert.match(peticiones[1].contents[0].parts[0].text, /Devuelve exactamente la estructura/);
    assert.match(peticiones[1].contents[0].parts[0].text, /nro_microchip/);
    assert.ok(peticiones[2].generationConfig.responseSchema);
    assert.ok(!peticiones[3].generationConfig.responseSchema);
    assert.equal(resultado.avisos[0].campo, 'formato_respuesta');
    assert.match(resultado.avisos[0].motivo, /Revisa manualmente todos los campos/);
});

test('respuesta bloqueada, truncada o JSON inválido no produce datos', async () => {
    const source = await readFile(new URL('./background.js', import.meta.url), 'utf8');
    for (const respuesta of [
        { promptFeedback: { blockReason: 'SAFETY' } },
        { candidates: [{ finishReason: 'MAX_TOKENS' }] },
        { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{' }] } }] },
        { candidates: [{ finishReason: 'STOP', content: { parts: [] } }] }
    ]) {
        const ctx = vm.createContext({
            crearPrompt, crearSchema, resolverLecturas,
            chrome: { runtime: { onMessage: { addListener() {} } } },
            fetch: async () => ({ ok: true, json: async () => respuesta })
        });
        vm.runInContext(source.replace(/^import .*;\r?\n/, ''), ctx);
        ctx.obtenerApiKey = async () => 'clave-prueba';
        await assert.rejects(ctx.leerDocumento('pdf-sintetico', opciones, false), /No se inyectaron datos/);
    }
});

test('aviso en la página persiste y aclara que las dudas conservan valores anteriores', async () => {
    const ctx = await cargarContenido();
    let aviso;
    const existentes = new Map();
    ctx.document.getElementById = id => existentes.get(id);
    ctx.document.createElement = () => ({
        style: {}, setAttribute() {},
        remove() { existentes.delete(this.id); }
    });
    ctx.document.body = {
        prepend(elemento) { aviso = elemento; existentes.set(elemento.id, elemento); }
    };
    ctx.mostrarRevisiones([{ campo: 'telefono_movil', motivo: 'No se distingue el 9' }]);
    assert.equal(aviso.id, 'autoficha-revisiones');
    assert.match(aviso.textContent, /Teléfono móvil: No se distingue el 9/);
    assert.match(aviso.textContent, /NO se modificaron/);
    assert.match(aviso.textContent, /valores anteriores/);
    ctx.mostrarRevisiones([], [{ campo: 'peso', motivo: 'Coma inferida: 20,5 kg' }]);
    assert.match(aviso.textContent, /SÍ se completaron/);
    assert.match(aviso.textContent, /Peso: Coma inferida/);
    assert.ok(!aviso.textContent.includes('NO se modificaron'));
    ctx.mostrarRevisiones([], [{
        campo: 'formato_respuesta',
        motivo: 'Se uso salida JSON sin esquema; revisa todos los campos.'
    }]);
    assert.match(aviso.textContent, /salida JSON sin esquema/);
    assert.match(aviso.textContent, /revisa manualmente todos los campos/);
    assert.ok(!aviso.textContent.includes('correcciones o inferencias aplicadas'));
    ctx.mostrarRevisiones([]);
    assert.equal(existentes.size, 0);
});

test('popup muestra advertencia, no éxito pleno, y habilita botón tras procesamiento', async () => {
    const source = await readFile(new URL('./popup.js', import.meta.url), 'utf8');
    let cargar;
    let procesar;
    const status = {};
    const boton = {
        addEventListener(_evento, callback) { procesar = callback; }
    };
    const elementos = { pdfFile: { files: [{}] }, btnProcesar: boton, status };
    let respuesta = { success: true, revisiones: [{ campo: 'telefono_movil' }] };
    const ctx = vm.createContext({
        document: {
            addEventListener(_evento, callback) { cargar = callback; },
            getElementById: id => elementos[id]
        },
        FileReader: class {
            readAsDataURL() { this.result = 'data:application/pdf;base64,cHJ1ZWJh'; this.onload(); }
        },
        chrome: {
            runtime: {
                sendMessage(_request, callback) {
                    callback(respuesta);
                }
            }
        }
    });
    vm.runInContext(source, ctx);
    cargar();
    await procesar();
    assert.equal(status.className, 'warning');
    assert.match(status.textContent, /1 campo/);
    assert.match(status.textContent, /no se modificaron/);
    assert.equal(boton.disabled, false);
    respuesta = { success: true, avisos: [{ campo: 'peso' }] };
    await procesar();
    assert.equal(status.className, 'warning');
    assert.match(status.textContent, /aviso\(s\)/);
    assert.ok(!status.textContent.includes('no se modificaron'));
});

test('ausencia confirmada limpia teléfono anterior; dato dudoso omitido no se borra', async () => {
    const ctx = await cargarContenido();
    const fijo = { value: '223456789', dispatchEvent() {} };
    ctx.document.getElementById = id => id === 'telefono_fijo' ? fijo : null;
    assert.equal(ctx.setValorInput('telefono_fijo', undefined), true);
    assert.equal(fijo.value, '223456789');
    assert.equal(ctx.setValorInput('telefono_fijo', '', true), true);
    assert.equal(fijo.value, '');
});

test('valores del operativo reemplazan lecturas dudosas y avisan si la ficha dice otra cosa', () => {
    const a = lecturaVacia();
    seguro(a, 'sexo', 'Macho', opciones.radios.sexo);
    seguro(a, 'obtencion', 'Compra', opciones.radios.obtencion);
    a.region_dueno = { ...a.region_dueno, valor: '', estado: 'dudoso', metodo: 'ninguno', motivo: 'Ilegible' };
    const b = structuredClone(a);
    const fijos = {
        region_dueno: "Libertador General Bernardo O'Higgins",
        obtencion: 'Regalo',
        procedimiento_macho: 'Pre escrotal',
        procedimiento_hembra: 'Línea alba',
        entregadaEstado: ['Consciente', 'Limpia'],
        nombre_vet: '   '
    };
    const { datos, revisiones, avisos } = resolverLecturas(a, b, opciones, fijos);
    assert.equal(datos.region_dueno, "Libertador General Bernardo O'Higgins");
    assert.ok(!revisiones.some(r => r.campo === 'region_dueno'));
    assert.equal(datos.procedimiento, 'Pre escrotal', 'la técnica fija se elige por el sexo leído');
    assert.deepEqual(datos.entregadaEstado, ['Consciente', 'Limpia']);
    assert.equal(datos.obtencion, 'Regalo');
    assert.ok(avisos.some(x => x.campo === 'obtencion' && /Compra/.test(x.motivo)));
    assert.equal(datos.nombre_vet, undefined, 'un valor en blanco no se fija');
});

test('técnica fija no se aplica sin sexo confirmado', () => {
    const a = lecturaVacia();
    const { datos } = resolverLecturas(a, structuredClone(a), opciones, { procedimiento_hembra: 'Línea alba' });
    assert.equal(datos.procedimiento, undefined);
});

// Opciones del formulario PTRAC para los "valores del operativo" del popup.
// Copiadas del formulario real (herramientas/diagnostico-formulario.js). Al completar,
// content.js las busca por texto en la página: si PTRAC cambia una etiqueta, avisa del campo.
globalThis.CAMPOS_OPERATIVO = [
    { campo: 'region_dueno', etiqueta: 'Región del responsable', opciones: ['Arica y Parinacota', 'Tarapacá', 'Antofagasta', 'Atacama', 'Coquimbo', 'Valparaiso', 'Metropolitana de Santiago', "Libertador General Bernardo O'Higgins", 'Maule', 'Biobío', 'La Araucanía', 'Los Ríos', 'Los Lagos', 'Aisén del General Carlos Ibáñez del Campo', 'Magallanes y de la Antártica Chilena', 'Ñuble'] },
    { campo: 'comuna_dueno', etiqueta: 'Comuna del responsable', tipo: 'texto', ejemplo: 'Rancagua' },
    { campo: 'es_dueno', etiqueta: '¿Es dueño?', opciones: ['Si', 'No'] },
    { campo: 'especie', etiqueta: 'Especie', opciones: ['Canino', 'Felino'] },
    { campo: 'tipo_tenencia', etiqueta: 'Tipo de tenencia', opciones: ['Con dueño', 'Sin dueño', 'Comunitario'] },
    { campo: 'obtencion', etiqueta: 'Obtención', opciones: ['Compra', 'Regalo', 'Recogido', 'Adopción', 'Nació en casa', 'N/a'] },
    { campo: 'comuna_obtencion', etiqueta: 'Comuna de obtención', tipo: 'texto', ejemplo: 'Rancagua' },
    { campo: 'razon_tenencia', etiqueta: 'Razón de tenencia', opciones: ['Compañía', 'Servicio/Asistencia', 'Guardián/Seguridad', 'Exposición', 'Terapia', 'Trabajo', 'Reproductivo', 'N/s', 'Deporte', 'N/a', 'Caza', 'Otro'] },
    { campo: 'asistido_mv', etiqueta: 'Atención veterinaria previa', opciones: ['Si', 'No', 'N/s'] },
    { campo: 'microchip_nuevo', etiqueta: 'Microchip nuevo', opciones: ['Si', 'No'] },
    { campo: 'procedimiento_hembra', etiqueta: 'Técnica en hembras', opciones: ['Línea alba', 'Flanco izquierdo', 'Flanco derecho', 'Mixto'] },
    { campo: 'procedimiento_macho', etiqueta: 'Técnica en machos', opciones: ['Pre escrotal', 'Escrotal', 'Pre escrotal/inguinal', 'Escrotal/inguinal'] },
    { campo: 'resultado', etiqueta: 'Resultado', opciones: ['Finalizado con éxito', 'Suspendido', 'Rechazado', 'Fallecido'] },
    { campo: 'egreso_entregada', etiqueta: 'Mascota entregada', opciones: ['Viva', 'Fallecida'] },
    { campo: 'entregadaEstado', etiqueta: 'Estado de egreso', tipo: 'multiple', opciones: ['Consciente', 'Se levanta sola', 'Limpia', 'Identidad corroborada con microchip', 'Herida sin sangre'] },
    { campo: 'nombre_vet', etiqueta: 'Nombre del veterinario', tipo: 'texto' },
    { campo: 'rut_vet', etiqueta: 'RUT del veterinario', tipo: 'texto', ejemplo: '12.345.678-9' }
];

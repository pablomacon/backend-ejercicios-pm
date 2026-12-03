export const SLUG = 'ape-evaluacion-1mg-2026';
const ids = ['E01', 'E02', 'E03', 'E04', 'E05'];

export function validarRespuestas(valor) {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null;
  if (Object.keys(valor).some(k => ![...ids, 'E06', 'E07'].includes(k))) return null;
  const resultado = {};
  for (const id of ids) {
    if (valor[id] !== undefined && valor[id] !== null) {
      if (!Number.isInteger(valor[id]) || valor[id] < 0 || valor[id] > 3) return null;
      resultado[id] = valor[id];
    }
  }
  for (const id of ['E06', 'E07']) {
    if (valor[id] === undefined) continue;
    const x = valor[id];
    if (!x || typeof x !== 'object' || Array.isArray(x) || Object.keys(x).some(k => !['codigo', 'pruebas'].includes(k)) || typeof x.codigo !== 'string' || x.codigo.length > 50000 || !Array.isArray(x.pruebas) || x.pruebas.length !== 3) return null;
    const pruebas = [];
    for (const p of x.pruebas) {
      if (!p || typeof p !== 'object' || Array.isArray(p) || Object.keys(p).some(k => !['entrada', 'salida', 'caso'].includes(k)) || ['entrada', 'salida', 'caso'].some(k => typeof p[k] !== 'string' || p[k].length > 2000)) return null;
      pruebas.push({ entrada: p.entrada, salida: p.salida, caso: p.caso });
    }
    resultado[id] = { codigo: x.codigo, pruebas };
  }
  return resultado;
}

export function resumen(intento, banco) {
  const opciones = intento.respuestas || {};
  const puntajeObjetivo = ids.reduce((sum, id) => {
    const item = banco.find(x => x.identificador === id);
    if (!item || !Number.isInteger(item.datos.clave)) throw new Error('Banco incompleto');
    return sum + (opciones[id] === item.datos.clave ? 6 : 0);
  }, 0) / 10;
  const completo = intento.nota_e06 !== null && intento.nota_e06 !== undefined && intento.nota_e07 !== null && intento.nota_e07 !== undefined;
  const total = completo ? Math.round((puntajeObjetivo + Number(intento.nota_e06) + Number(intento.nota_e07)) * 10) / 10 : null;
  const programaConPuntaje = ['E06', 'E07'].some(id => typeof opciones[id]?.codigo === 'string' && opciones[id].codigo.trim() && Number(intento[id === 'E06' ? 'e06_codigo' : 'e07_codigo']) > 0);
  return { puntajeObjetivo, total, aprobado: total === null ? null : total >= 5 && programaConPuntaje };
}

export function nota(valor, maximo = 3) {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < 0 || valor > maximo || !Number.isInteger(valor * 10)) return null;
  return valor;
}

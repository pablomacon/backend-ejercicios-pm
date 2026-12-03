import { neon } from '@neondatabase/serverless';
import { OAuth2Client } from 'google-auth-library';
import { SLUG, nota, resumen } from '../../lib/evaluacion-ape.js';

const origins = new Set(['https://pablomacon.github.io', 'https://actividades.profemacon.net', 'https://pm-actividades-hub.pages.dev', 'https://resultados.profemacon.net', 'https://resultados-pm.pages.dev', 'http://localhost:5500', 'http://127.0.0.1:5500']);
const cliente = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
export function crearHandlerDocente(getSql = () => neon(process.env.DATABASE_URL), verificar = async token => { const payload = (await cliente.verifyIdToken({ idToken: token, audience: process.env.GOOGLE_CLIENT_ID })).getPayload(); return payload?.email_verified === true ? payload.email : null; }) {
  return async function handler(req, res) {
    if (origins.has(req.headers.origin)) res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).json({ ok: false, message: 'Método no permitido.' });
    try {
      let correo;
      try { correo = await verificar(req.body?.idToken); } catch { return res.status(401).json({ ok: false, message: 'Sesión docente inválida.' }); }
      if (!correo) return res.status(401).json({ ok: false, message: 'Sesión docente inválida.' });
      const sql = getSql();
      const docentes = await sql`SELECT id FROM estudiantes WHERE lower(correo_electronico)=lower(${correo}) AND activo AND lower(grupo)='profesor' LIMIT 1`;
      if (!docentes.length) return res.status(403).json({ ok: false, message: 'Acceso docente no autorizado.' });
      const accion = req.body?.accion;
      if (accion === 'corregir') {
        const id = Number(req.body?.intentoId), c6 = nota(req.body?.e06Codigo, 2.5), p6 = nota(req.body?.e06Pruebas, 0.5), c7 = nota(req.body?.e07Codigo, 3.5), p7 = nota(req.body?.e07Pruebas, 0.5), observaciones = req.body?.observaciones;
        if (!Number.isSafeInteger(id) || id < 1 || [c6, p6, c7, p7].includes(null) || typeof observaciones !== 'string' || observaciones.length > 10000) return res.status(400).json({ ok: false, message: 'Datos de corrección inválidos.' });
        const n6 = Math.round((c6 + p6) * 10) / 10, n7 = Math.round((c7 + p7) * 10) / 10;
        const filas = await sql`UPDATE evaluacion_ape_intentos i SET nota_e06=${n6}, nota_e07=${n7}, e06_codigo=${c6}, e06_pruebas=${p6}, e07_codigo=${c7}, e07_pruebas=${p7}, observaciones=${observaciones}, corregido_en=clock_timestamp(), corregido_por=${docentes[0].id}, devolucion_publicada=false FROM evaluacion_ape_config c JOIN actividades a ON a.id=c.actividad_id WHERE i.id=${id} AND i.actividad_id=a.id AND a.slug=${SLUG} AND (i.finalizado IS NOT NULL OR clock_timestamp() >= c.cierre) RETURNING i.id`;
        if (!filas.length) return res.status(409).json({ ok: false, message: 'Intento inexistente o aún abierto.' });
      } else if (accion === 'publicar-devolucion') {
        const id = Number(req.body?.intentoId);
        if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ ok: false, message: 'Intento inválido.' });
        const filas = await sql`UPDATE evaluacion_ape_intentos i SET devolucion_publicada=true FROM actividades a WHERE i.id=${id} AND i.actividad_id=a.id AND a.slug=${SLUG} AND i.corregido_en IS NOT NULL AND i.nota_e06 IS NOT NULL AND i.nota_e07 IS NOT NULL RETURNING i.id`;
        if (!filas.length) return res.status(409).json({ ok: false, message: 'Primero corregí ambos programas.' });
      } else if (accion !== 'listar') return res.status(400).json({ ok: false, message: 'Acción no válida.' });
      const banco = await sql`SELECT identificador,formato,datos FROM ape_ejercicios WHERE actividad_slug=${SLUG} ORDER BY identificador`;
      if (banco.length !== 7 || banco.filter(x => x.formato === 'opcion').length !== 5) throw new Error('Banco incompleto');
      const intentos = await sql`SELECT i.id,i.estudiante_id,e.nombre,e.apellido,i.iniciado,i.actualizado,i.finalizado,i.respuestas,i.nota_e06,i.nota_e07,i.e06_codigo,i.e06_pruebas,i.e07_codigo,i.e07_pruebas,i.observaciones,i.corregido_en,i.devolucion_publicada FROM evaluacion_ape_intentos i JOIN actividades a ON a.id=i.actividad_id JOIN estudiantes e ON e.id=i.estudiante_id WHERE a.slug=${SLUG} ORDER BY e.apellido,e.nombre`;
      return res.status(200).json({ ok: true, banco, intentos: intentos.map(i => ({ ...i, ...resumen(i, banco) })) });
    } catch { return res.status(500).json({ ok: false, message: 'No se pudo procesar la corrección.' }); }
  };
}
export default crearHandlerDocente();

import { neon } from '@neondatabase/serverless';
import { verifyStudentSession } from '../lib/student-session.js';
import { cors } from '../lib/entregas.js';
import { publico } from '../lib/ape.js';
import { SLUG, validarRespuestas, resumen } from '../lib/evaluacion-ape.js';

export function crearHandlerEvaluacion(getSql = () => neon(process.env.DATABASE_URL), verificar = verifyStudentSession) {
  return async function handler(req, res) {
    cors(req, res);
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).json({ ok: false, message: 'Método no permitido.' });
    try {
      const { sessionToken, accion, respuestas, revision } = req.body || {};
      const sesion = verificar(sessionToken, SLUG);
      if (!sesion?.email) return res.status(401).json({ ok: false, message: 'Iniciá sesión nuevamente.' });
      const sql = getSql();
      const autorizados = await sql`SELECT e.id, e.grupo, a.id AS actividad_id FROM estudiantes e JOIN realiza r ON r.estudiante_id=e.id JOIN actividades a ON a.id=r.actividad_id JOIN evaluacion_ape_config c ON c.actividad_id=a.id JOIN evaluacion_ape_autorizados permiso ON permiso.actividad_id=a.id AND permiso.estudiante_id=e.id WHERE lower(e.correo_electronico)=lower(${sesion.email}) AND e.activo AND a.activa AND r.habilitada AND c.habilitada AND a.slug=${SLUG} AND e.grupo='1MG' LIMIT 1`;
      const usuario = autorizados[0];
      if (!usuario) return res.status(403).json({ ok: false, message: 'No tenés acceso a esta evaluación.' });
      if (accion === 'resultado') {
        const intentos = await sql`SELECT respuestas,nota_e06,nota_e07,e06_codigo,e07_codigo,observaciones FROM evaluacion_ape_intentos WHERE actividad_id=${usuario.actividad_id} AND estudiante_id=${usuario.id} AND devolucion_publicada AND corregido_en IS NOT NULL`;
        if (!intentos.length) return res.status(404).json({ ok: false, message: 'La devolución todavía no está disponible.' });
        const banco = await sql`SELECT identificador,datos FROM ape_ejercicios WHERE actividad_slug=${SLUG} AND formato='opcion' ORDER BY identificador`;
        if (banco.length !== 5) throw new Error('Banco incompleto');
        const resultado = resumen(intentos[0], banco);
        if (resultado.total === null) throw new Error('Corrección incompleta');
        return res.status(200).json({ ok: true, ...resultado, notaE06: intentos[0].nota_e06, notaE07: intentos[0].nota_e07, observaciones: intentos[0].observaciones });
      }
      if (accion === 'iniciar') {
        const intentos = await sql`SELECT * FROM evaluacion_ape_iniciar(${usuario.actividad_id}, ${usuario.id})`;
        if (!intentos.length) return res.status(403).json({ ok: false, message: 'La evaluación no está disponible en este horario.' });
        const intento = intentos[0];
        if (intento.finalizado) return res.status(409).json({ ok: false, message: 'Ya finalizaste tu único intento.' });
        const banco = await sql`SELECT identificador,nivel,formato,numero_entrega,datos FROM ape_ejercicios WHERE actividad_slug=${SLUG} ORDER BY identificador`;
        if (banco.length !== 7) throw new Error('Banco incompleto');
        return res.status(200).json({ ok: true, ejercicios: banco.map(publico), respuestas: intento.respuestas, revision: intento.revision });
      }
      if (accion === 'guardar' || accion === 'finalizar') {
        const datos = validarRespuestas(respuestas);
        if (!datos || !Number.isSafeInteger(revision) || revision < 0) return res.status(400).json({ ok: false, message: 'Las respuestas no son válidas.' });
        const guardados = await sql`SELECT * FROM evaluacion_ape_guardar(${usuario.actividad_id}, ${usuario.id}, ${JSON.stringify(datos)}::jsonb, ${accion === 'finalizar'}, ${revision})`;
        if (!guardados.length) return res.status(409).json({ ok: false, message: 'El intento está cerrado, fuera de horario o fue actualizado en otra ventana. Recargá para recuperar lo guardado.' });
        return res.status(200).json({ ok: true, revision: guardados[0].revision, finalizado: accion === 'finalizar' });
      }
      return res.status(400).json({ ok: false, message: 'Acción no válida.' });
    } catch (error) {
      return res.status(500).json({ ok: false, message: 'No se pudo procesar la evaluación.' });
    }
  };
}
export default crearHandlerEvaluacion();

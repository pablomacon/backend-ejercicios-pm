// Genera una carga PRIVADA e inactiva. No conecta ni escribe en la base.
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '..');
const banco = JSON.parse(fs.readFileSync(path.join(base, 'migrations/borrador-ape-evaluacion.json'), 'utf8'));
const destinatarios = JSON.parse(fs.readFileSync(path.join(base, 'migrations/borrador-ape-destinatarios.json'), 'utf8'));
if (banco.length !== 7 || banco.map(x => x.id).join(',') !== 'E01,E02,E03,E04,E05,E06,E07') throw Error('Banco incompleto');
const q = s => "'" + String(s).replaceAll("'", "''") + "'";
if (destinatarios.length !== 4 || destinatarios.some(x => !Number.isSafeInteger(x.id) || x.id < 1 || typeof x.nombre !== 'string' || typeof x.apellido !== 'string')) throw Error('Destinatarios inválidos');
const ids = destinatarios.map(x => x.id).join(',');
const identidades = destinatarios.map(x => `(id=${x.id} AND nombre=${q(x.nombre)} AND apellido=${q(x.apellido)})`).join(' OR ');
const slug = q('ape-evaluacion-1mg-2026'), url = q('/2026/pi/ape/evaluacion/');
const bloques = [
  'BEGIN;',
  `DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM actividades WHERE (slug=${slug} AND (titulo<>'Evaluación APE — Programación I' OR url IS DISTINCT FROM ${url} OR activa)) OR (url=${url} AND slug<>${slug})) THEN RAISE EXCEPTION 'Colisión de actividad, ruta o actividad activa'; END IF;
    IF (SELECT count(*) FROM estudiantes WHERE activo AND grupo='1MG' AND (${identidades})) <> 4 THEN RAISE EXCEPTION 'Identidades o estado modificados'; END IF;
    IF EXISTS (SELECT 1 FROM evaluacion_ape_config c JOIN actividades a ON a.id=c.actividad_id WHERE a.slug=${slug} AND (c.habilitada OR c.inicio<>'2026-12-03 16:10:00-03'::timestamptz OR c.cierre<>'2026-12-03 17:25:00-03'::timestamptz)) THEN RAISE EXCEPTION 'Configuración existente diferente o habilitada'; END IF;
    IF EXISTS (SELECT 1 FROM ape_ejercicios WHERE actividad_slug=${slug} AND identificador NOT IN ('E01','E02','E03','E04','E05','E06','E07')) THEN RAISE EXCEPTION 'Banco existente con ejercicios adicionales'; END IF;
  END $$;`,
  `INSERT INTO actividades (slug,titulo,activa,anio,asignatura,tema,url,descripcion) VALUES (${slug},'Evaluación APE — Programación I',false,2026,'pi','ape',${url},'Evaluación APE') ON CONFLICT (slug) DO NOTHING;`,
  `INSERT INTO evaluacion_ape_config (actividad_id,habilitada,inicio,cierre) SELECT id,false,'2026-12-03 16:10:00-03','2026-12-03 17:25:00-03' FROM actividades WHERE slug=${slug} ON CONFLICT (actividad_id) DO NOTHING;`,
  `INSERT INTO evaluacion_ape_autorizados (actividad_id,estudiante_id) SELECT a.id,e.id FROM actividades a JOIN estudiantes e ON e.id IN (${ids}) WHERE a.slug=${slug} ON CONFLICT (actividad_id,estudiante_id) DO NOTHING;`,
  ...banco.flatMap(x => {
    const id=q(x.id), nivel=q(x.nivel), formato=q(x.formato), numero=x.numeroEntrega || 'NULL', datos=q(JSON.stringify(x.datos))+'::jsonb';
    return [`DO $$ BEGIN IF EXISTS (SELECT 1 FROM ape_ejercicios WHERE actividad_slug=${slug} AND identificador=${id} AND (nivel<>${nivel} OR formato<>${formato} OR numero_entrega IS DISTINCT FROM ${numero} OR datos<>${datos})) THEN RAISE EXCEPTION 'Banco existente diferente: ${x.id}'; END IF; END $$;`, `INSERT INTO ape_ejercicios (actividad_slug,identificador,nivel,formato,numero_entrega,datos) VALUES (${slug},${id},${nivel},${formato},${numero},${datos}) ON CONFLICT (actividad_slug,identificador) DO NOTHING;`];
  }),
  `INSERT INTO realiza (estudiante_id,actividad_id,habilitada) SELECT e.id,a.id,true FROM estudiantes e CROSS JOIN actividades a WHERE a.slug=${slug} AND e.activo AND (e.id IN (${ids}) OR lower(e.grupo)='profesor') ON CONFLICT (estudiante_id,actividad_id) DO NOTHING;`,
  'COMMIT;'
];
const salida = path.join(base, 'migrations/borrador-ape-evaluacion-carga.sql');
fs.writeFileSync(salida, bloques.join('\n\n') + '\n', { encoding: 'utf8', flag: process.argv.includes('--actualizar') ? 'w' : 'wx' });
console.log('Carga privada inactiva generada en migrations/borrador-ape-evaluacion-carga.sql');

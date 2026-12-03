-- Preparación inactiva. La carga del banco y las asignaciones se realizan aparte.
CREATE TABLE IF NOT EXISTS evaluacion_ape_config (
  actividad_id integer PRIMARY KEY REFERENCES actividades(id),
  habilitada boolean NOT NULL DEFAULT false,
  inicio timestamptz NOT NULL,
  cierre timestamptz NOT NULL,
  CHECK (cierre > inicio)
);

CREATE TABLE IF NOT EXISTS evaluacion_ape_autorizados (
  actividad_id integer NOT NULL REFERENCES evaluacion_ape_config(actividad_id),
  estudiante_id integer NOT NULL REFERENCES estudiantes(id),
  PRIMARY KEY (actividad_id, estudiante_id)
);

CREATE TABLE IF NOT EXISTS evaluacion_ape_intentos (
  id bigserial PRIMARY KEY,
  actividad_id integer NOT NULL REFERENCES evaluacion_ape_config(actividad_id),
  estudiante_id integer NOT NULL REFERENCES estudiantes(id),
  iniciado timestamptz NOT NULL DEFAULT clock_timestamp(),
  actualizado timestamptz NOT NULL DEFAULT clock_timestamp(),
  finalizado timestamptz,
  revision integer NOT NULL DEFAULT 0,
  respuestas jsonb NOT NULL DEFAULT '{}'::jsonb,
  nota_e06 numeric(3,1) CHECK (nota_e06 BETWEEN 0 AND 3),
  nota_e07 numeric(3,1) CHECK (nota_e07 BETWEEN 0 AND 4),
  e06_codigo numeric(3,1) CHECK (e06_codigo BETWEEN 0 AND 2.5),
  e06_pruebas numeric(3,1) CHECK (e06_pruebas BETWEEN 0 AND 0.5),
  e07_codigo numeric(3,1) CHECK (e07_codigo BETWEEN 0 AND 3.5),
  e07_pruebas numeric(3,1) CHECK (e07_pruebas BETWEEN 0 AND 0.5),
  observaciones text,
  corregido_en timestamptz,
  corregido_por integer REFERENCES estudiantes(id),
  devolucion_publicada boolean NOT NULL DEFAULT false,
  UNIQUE (actividad_id, estudiante_id),
  CHECK (jsonb_typeof(respuestas) = 'object')
);

ALTER TABLE evaluacion_ape_intentos ADD COLUMN IF NOT EXISTS devolucion_publicada boolean NOT NULL DEFAULT false;

-- Una sola fila por estudiante. El conflicto devuelve el mismo intento, nunca otro.
CREATE OR REPLACE FUNCTION evaluacion_ape_iniciar(p_actividad integer, p_estudiante integer)
RETURNS SETOF evaluacion_ape_intentos LANGUAGE sql AS $$
  INSERT INTO evaluacion_ape_intentos (actividad_id, estudiante_id)
  SELECT c.actividad_id, p_estudiante FROM evaluacion_ape_config c
  WHERE c.actividad_id = p_actividad AND c.habilitada
    AND clock_timestamp() >= c.inicio AND clock_timestamp() < c.cierre
  ON CONFLICT (actividad_id, estudiante_id) DO UPDATE
    SET estudiante_id = evaluacion_ape_intentos.estudiante_id
  RETURNING *;
$$;

-- Una actualización por fila serializa guardado y cierre incluso en solicitudes simultáneas.
CREATE OR REPLACE FUNCTION evaluacion_ape_guardar(p_actividad integer, p_estudiante integer, p_respuestas jsonb, p_finalizar boolean, p_revision integer)
RETURNS SETOF evaluacion_ape_intentos LANGUAGE sql AS $$
  UPDATE evaluacion_ape_intentos i SET respuestas = p_respuestas,
    actualizado = clock_timestamp(), revision = i.revision + 1,
    finalizado = CASE WHEN p_finalizar THEN clock_timestamp() ELSE NULL END
  FROM evaluacion_ape_config c
  WHERE i.actividad_id = p_actividad AND i.estudiante_id = p_estudiante
    AND c.actividad_id = i.actividad_id AND c.habilitada
    AND clock_timestamp() >= c.inicio AND clock_timestamp() < c.cierre
    AND i.finalizado IS NULL AND i.revision = p_revision
  RETURNING i.*;
$$;

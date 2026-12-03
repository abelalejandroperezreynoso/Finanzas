-- Regiones geográficas de cada empresa: de qué parte del mundo salen sus ventas, con su porcentaje.
-- Agrupan el mapa de Inversiones por región (como los sectores propios, pero por geografía). Formato:
--   { "origen": "segmentos" | "manual",
--     "pesos": { "Norteamérica › Estados Unidos": 48.2, "EMEA": 29.1, "Asia-Pacífico": 16.8 },
--     "receta": { "United States": "Norteamérica › Estados Unidos", ... },   -- sólo con segmentos
--     "fuente": "fmp" | "sec", "anio": 2025, "cierre": "2025-12-31", "ignorados": [...],
--     "actualizado": "2026-12-03", "revisado": "2026-12-03", "error": null }
-- Las llaves de pesos son sus regiones ("Región" o "Región › País"). Con receta, la función asistente
-- (modo "pesos") las recalcula con cada reporte anual. Sólo agrega la columna: no toca datos.

ALTER TABLE public.categorias
    ADD COLUMN IF NOT EXISTS pesos_regiones jsonb;

COMMENT ON COLUMN public.categorias.pesos_regiones IS
    'Regiones geográficas de las ventas de la empresa y su porcentaje (origen segmentos o manual, con su receta y periodo). NULL = sin regiones.';

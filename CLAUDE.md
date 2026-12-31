# Finanzas

App personal de finanzas (PWA para iPhone, estilo iOS, en español) sobre Supabase.
La usan dos personas. El dueño trabaja desde el celular: los cambios se suben
directo a `main`, sin ramas ni pull requests, salvo que pida otra cosa.
Si la sesión arranca en una rama (`claude/...`), al terminar fusiona siempre los cambios a `main`
y súbelos ahí; la rama puede quedar igual que `main`.

## Estructura

- `dashboard.html`: toda la app en un solo archivo (CSS y JS en línea). Usa Chart.js
  y librerías locales de `vendor/`.
- `sw.js`: service worker. **En cada cambio de la app sube el número de `CACHE_NAME`**
  (`gastos-app-vNNN`), o el iPhone sigue mostrando la versión vieja. `CACHE_LOGOS`
  no se toca.
- `supabase/functions/asistente/`: Edge Function (Deno) que habla con la API de
  Claude: chat del asistente (meta: todo bajo control y que al usuario le quede más dinero cada
  mes; si algo se sale de control, soluciones claras y directas, sin análisis de más; datos
  correctos como base), revisión diaria proactiva con seguimiento, topes con IA, lectura del saldo desde una captura
  y la pregunta final de Registrar. Para tener todo ordenado, `revisar_orden` (cálculo puro en `orden.ts`) busca
  categorías duplicadas, sin uso, sin descripción, movimientos mal clasificados y lo mismo repartido en varias categorías
  de una cuenta (decide la IA por las descripciones, nunca entre cuentas); `proponer_mover_movimientos` mueve
  varios en una sola tarjeta. Con `proponer_borrar_categoria_o_cuenta` propone borrar una categoría o una
  cuenta completa (sólo si el usuario lo pide o acepta).
  En salud, `resumen_salud` trae un panorama (qué enfermedades están activas, qué hábitos se
  registran y cómo van) con el que empieza la respuesta general, que termina preguntando en qué
  indagar; además compara cada categoría contra lo normal de la persona, sugiere
  hábitos para registrar según la enfermedad y busca relaciones entre hábitos y enfermedades.
  `relacion_salud` (cálculo puro en `relacion.ts`) dice si dos categorías de Salud van juntas: una gráfica de puntos
  (semanas completas, correlación con su recta y si es clara o puede ser casualidad) y una de barras día por día (la segunda
  el mismo día, al día siguiente y sin la primera); la app dibuja el tipo `dispersion`.
  `mostrar_grafica` dibuja en el chat una gráfica (dona, barras horizontales o líneas) con los números que ya trajeron
  otras herramientas; la app la pinta en SVG (`graficaChatHtml`), porque el chat se vuelve a pintar entero. Para registros
  en el tiempo, `de_registros` calcula la serie de la base (cálculo puro en `grafica.ts`: por día, semana o mes;
  registros, días con registro,
  pesos o la cantidad de Salud) y el modelo no cuenta nada. Líneas hasta 400 puntos (si no caben, se agrupan solas por semana o mes); dona y barras hasta 40. Sin `desde` (o con "inicio") va desde el primer registro, que busca la función; por omisión, por semana.  
  Para inversiones, `mercado_acciones` trae datos del día de Finnhub (precio, rendimientos, P/E,
  analistas, titulares) y `programar_recordatorio` propone un aviso a una hora (`recordatorios_ia`).
  `movimiento_hoy` (cálculo puro en `hoy.ts`) dice cuánto ganó o perdió hoy cada empresa en dólares, ya ordenado, con
  precios de Yahoo como la vista Hoy (sin el límite de 60 por minuto de Finnhub, que con muchas empresas dejaba la mayoría sin datos).
  `finanzas_empresa` (cálculo puro en `empresa.ts`) trae los 10-K y 10-Q de la SEC desde Finnhub (ventas,
  utilidades, flujo, deuda, por año fiscal y lo que va del año) y, con FMP, las ventas por segmento y por región.
  Clasificación GICS de las empresas (sector y subindustria, la del mapa del S&P 500): sale de `gics_indices`
  (S&P 500, 400 y 600); lo que no está ahí lo clasifica la IA con el modo `clasificar` (sólo nombres de
  `gics.ts`, más el grupo "ETFs"), y el usuario la cambia a mano en la ficha o con `proponer_clasificacion_empresa`.
  Va en `perfiles_empresas.gics_*` con origen `ia` o `manual`; lo manual manda, luego el índice y al final la IA.
  Es aparte de los sectores propios (`categorias.sectores`), que pueden llevar subsectores propios
  (`categorias.subsectores`, `{"Sector": ["Sub", ...]}`; en el mapa, dentro de un sector propio). Sin porcentajes,
  el mapa reparte la empresa en partes iguales (una por subsector y una por sector sin subsectores); con
  `categorias.pesos_subsectores` usa los suyos. Los propone `proponer_pesos_subsectores` con una receta (segmento de
  ventas → "Sector › Subsector"; cálculo puro en `pesos.ts`). Los segmentos salen de FMP y, si su plan no los trae, del
  reporte anual a la SEC en XBRL (`sec.ts`, cálculo puro; EDGAR pide un User-Agent con contacto); cada receta guarda su
  `fuente` y se recalcula con ésa. De la SEC se toman las ventas a clientes externos (sin lo que se venden entre segmentos);
  si los segmentos de FMP suman más que las ventas, una receta nueva usa los de la SEC. El asistente puede pedir
  una fuente (`fuente`: fmp o sec) cuando la otra no da lo que se pide (FMP parte UnitedHealth por tipo de ingreso). Se avisa si los segmentos cubren menos de 90% de las ventas: los subsectores salen de los segmentos de la
  empresa (los que falten se crean y los sin ventas se quitan, en la misma tarjeta), o a mano; con receta, el modo `pesos` de la función los
  recalcula con cada año fiscal (la app lo llama al abrir, una vez al día) y la app avisa lo que no se pudo calcular. La lista de `gics.ts` está copiada en
  `dashboard.html` (`GICS_SECTORES`): si cambia una, cambia la otra.
  `listado_sectores` (cálculo puro en `pesos.ts`) arma ya escrito el listado de empresas con sectores, subsectores y
  porcentajes ("Empresa (TICKER) · año fiscal 2025" y "Sector - Subsector 80%"), para que el usuario lo copie y se lo pase a
  otra IA (todas, o sólo las que nombró: `empresas`, por ticker o nombre); la función lo manda aparte (`listas`, `{ bloque }`, con `con_bloques`) y el chat lo pinta abajo de la respuesta con botón Copiar: el modelo no lo copia (decía "te lo dejé" sin ponerlo). Lo que hay que revisar
  (sin porcentajes, no se pudieron calcular, repetidas) también va ya escrito: el modelo no agrega nada suyo.
  Antes pregunta si lo quiere con prompt (`con_prompt`: arriba del listado va `PROMPT_REVISION`, qué revisar y cómo leer el formato).
  El prompt le pide a la otra IA un bloque que empieza con `CORRECCIONES_SECTORES` y trae sólo las empresas que cambian; el
  usuario lo pega en el chat y el asistente deja las tarjetas (con receta si hay segmentos; a mano lo que no sale de ellos).
  Si el usuario pega la revisión de la otra IA, el asistente deja las tarjetas (recetas con los segmentos; a mano sólo lo que no sale de ellos).
  Sin límite de empresas: las hace por tandas (los segmentos se bajan de 4 en 4) y, si la función se acerca a su tiempo
  máximo (`SEGUNDOS_TANDAS`), responde `continuar` y la app (`con_seguir`) le pide seguir sola en otro mensaje.
  Regiones geográficas (de dónde salen las ventas, para diversificar por geografía): `categorias.pesos_regiones`, igual que
  los porcentajes de subsectores pero sin otra columna (las llaves de `pesos` son las regiones: "Región" de la lista fija
  `REGIONES` de `regiones.ts`, o "Región › País" si el reporte separa ese país; en una región con países, lo demás va en
  "Sin desglose"). Las propone `proponer_pesos_regiones` con receta (región del reporte → región; cálculo puro en
  `regiones.ts`) con las ventas por región de FMP (revenue-geographic-segmentation) o del XBRL de la SEC (`regionesDeXbrl`
  en `sec.ts`), o a mano; el modo `pesos` las recalcula con cada reporte. `listado_regiones` arma el listado para otra IA
  (`PROMPT_REGIONES`, correcciones con `CORRECCIONES_REGIONES`). El bloque de correcciones lo lee `regiones_desde_correcciones`
  (cálculo puro `leerCorrecciones`): encuentra cada empresa por ticker y deja todas las tarjetas a mano (fuente `revision`);
  las que ya coinciden (±1 punto) o traen un reporte más viejo no cambian. En el mapa, la agrupación del título cicla Empresas →
  Sectores → Regiones (globo), en tres niveles: arriba Estados Unidos, Resto del mundo (todo lo que no es Estados Unidos) y "Américas con EE. UU." (lo que la empresa no separa de Estados Unidos: "Americas", "North America"); dentro del resto, sus regiones (Latinoamérica, Europa, EMEA, Asia-Pacífico...; lo "Internacional" sin desglose en "Todo el resto del mundo"); y dentro, los países, con lo que no separa más en "Toda <región>" (`partesRegionesDeCategoria`). Por regiones, el botón de forma da una vuelta más: cuadros → empresas → mapa del mundo (`pintarMapaMundoInversiones`, `mapaRegionesTreemap`): cada zona (o país con dato propio) en el color de los cuadros según lo que gana o pierde, y abajo una tarjeta por zona (también lo que no cabe en el mapa); al tocar una zona o un país el mapa se acerca con animación (`cajaMapaMundo`, `animarVistaMapaMundo`; las cajas de las zonas en `MAPA_MUNDO.vistas`) y abajo salen sus países y empresas; con un dedo se mueve y con dos se acerca (`gestosMapaMundo`; ⤢ vuelve al mundo entero). En modo mapa sale directo en Portafolio, con todas las cuentas juntas (sin el recuadro de la cuenta). Sigue la vista de arriba como los cuadros (`medidaMapaMundo`): el porcentaje es siempre el peso; color y cifra son la ganancia, el %, el ritmo por mes (Mensual y Sostenido) o la plusvalía. Las fronteras están en `vendor/mapa-mundo.js` (Natural Earth 1:110m ya proyectado en Equal Earth, con el tamaño real de cada país; se rehace con world-atlas, d3-geo e i18n-iso-countries). La ficha de la categoría las enseña.
  Cuándo reporta cada empresa: el modo `pesos` (una vez al día; la app lo llama si hay empresas, con o sin receta) guarda en
  `perfiles_empresas.proximos_reportes` la agenda de Finnhub (trimestre y año fiscal; el anual es el T4, o aproximado si
  todavía no sale), cada semana o en cuanto pasa el que venía (`proximosReportes`/`textoReportes` en `pesos.ts`). Sale en
  la ficha de la empresa, en el listado de sectores y en la columna `reportes` del chat; `agenda_reportes` da la lista ya
  ordenada con los días contados (y pide sólo la agenda de lo que falte, no gasta el límite de Finnhub como `mercado_acciones`). Una receta se revisa cada día
  entre 20 días y 4 meses después de cerrar su siguiente año fiscal, para tomar el reporte anual en cuanto sale.
  `valor_justo` (cálculo puro en `valor.ts`) junta el valor justo de varias fuentes: precio objetivo de analistas
  (Yahoo, Alpha Vantage y FMP, con las claves de Ajustes → Proveedores), el DCF de FMP, un DCF propio (flujo libre de
  Finnhub, `SUPUESTOS_DCF`; no a financieras) y el número de Graham. Se guarda por día en `valores_justos` (con el precio
  del día, fuente `precio`): al abrir la ficha de la empresa si hoy no hay dato, y una vez al día (modo `valor_justo` sin
  ticker) las que tiene y llevan una semana sin revisar. Lo que falló por algo pasajero (límite, no contestó) queda
  marcado en la fila `precio` y se vuelve a pedir, sólo esa fuente, al abrir la ficha (a lo más cada 30 min). La ficha
  enseña el promedio, el de los analistas y el de los modelos (DCF y Graham), cada fuente y la gráfica de los tres
  promedios contra el precio. Todo se toca para explicarlo (`explicacionValorJusto`): la regla (lo más cercano al dedo),
  cada renglón (una fuente trae el botón para no contarla en el promedio, en ese teléfono), un día de la gráfica (qué
  tan arriba o abajo del promedio estaba el precio) y cada línea de la leyenda. La lista de fuentes está copiada en
  `dashboard.html` (`NOMBRES_VALOR_JUSTO`).
  La app le dice cómo están los avisos del teléfono (`avisos`: activos, apagados, negados o
  no_disponible): si están apagados y algo va por aviso, lo dice, y `proponer_avisos` deja una
  tarjeta para activarlos o apagarlos (el permiso del iPhone se pide al tocar Confirmar).
  `como_va_gasto` (cálculo puro en `gasto.ts`) contesta cómo va una categoría de gasto, ya escrito: siempre contra los meses
  anteriores a esta misma fecha (nunca contra meses completos), con el cierre estimado y qué categorías suben. Dice
  también su frecuencia, cuántas veces ha caído a ese ritmo (no son seguidas: puede haber huecos) y siguiente fecha (las de Recurrentes; `ritmoDe` copia los cortes de `describirRecurrencia`) y la gráfica va a ese
  ritmo (`graficaRitmo`: por semana, quincena, año, cada N días o cada N meses, hasta 400 barras; la escala se acomoda a las que están a la vista, `ajustarColumnasChat`). Si es mensual o no es recurrente, deja
  sola una gráfica de barras con todos sus meses, sin límite (con más de 6 se recorre de lado; lo normal sale sólo de los 3 recientes, como en el saludo) (`graficaGasto`, tipo `columnas` en la app: sólido a esta fecha, claro el resto del mes, punteado lo
  estimado y una línea punteada en el promedio de todos los meses completos). Otras comparaciones de dinero (tres cantidades o más) llevan barras con `mostrar_grafica`. El mes en que se
  empezó a registrar ya avanzado no se compara (`mesesComparables`, copiada en `dashboard.html`; si cambia una, cambia la
  otra); igual en `pronostico_mes` y en el saludo del chat, que dice las cifras y lo que más subió.
  `pronostico_mes` pronostica sólo con la lista de Recurrentes que detecta la app (sin promedios ni IA) y trae el desglose exacto de cómo pasa el saldo de hoy a su punto más bajo (el
  modelo no suma) y marca lo vencido (esperado y sin registrar); si no llega al ingreso, trae además la
  respuesta de "Ver soluciones" ya escrita (`control.ts`: qué se espera, cuánto falta, el plan y lo vencido); `proponer_omitir_pago` deja de
  esperar un pago recurrente que esta vez no toca (`ignorar_hasta`); `proponer_no_recurrente` apaga para
  siempre las predicciones de un gasto esporádico (`desactivar_prediccion`, "Omitir predicciones").
  Al revés, `revisar_orden` marca las categorías con predicciones apagadas que sí se repiten (el mismo
  criterio de la app, `constancia` en `orden.ts`) y `proponer_activar_predicciones` las vuelve a encender.
  Lo que el usuario apagó a propósito o no quiso encender queda en su memoria para no insistir.
  El modelo por defecto es Haiku 5.5 (`claude-haiku-5-5`), con o sin el ajuste
  "Solo Haiku"; en el chat se puede elegir otro a mano. La variable `MODELO_IA`
  sólo cambia el respaldo de la función (Haiku 4.5 ya no se usa). El chat piensa antes de
  contestar (esfuerzo medio en Haiku) y manda `thinking.block_binding` con `drop_block` (beta
  `thinking-binding-controls-2026-08-01`): si algo de antes cambió (memoria, categorías, un
  adjunto que ya no está guardado), la API descarta el razonamiento viejo en vez de rechazar el
  mensaje. Las respuestas a `preguntar_al_usuario` van como texto del usuario, no dentro del
  `tool_result`.
- `supabase/functions/precios/`: precios de Yahoo para la app (el de ahora, un día cada 5 min, rangos cortos). Con `historia` da
  el precio de una sola empresa en el periodo del filtro (sin `desde`, desde que salió a la bolsa): es la curva de arriba al dejar
  presionada una empresa en el mapa (`serieDePrecio`), con sus compras y ventas marcadas; el título la cambia a "Mi ganancia".
  Con dos o más marcadas sigue la comparación de lo ganado. Con `maximos` da el precio más alto de cada empresa en su historia,
  para la vista "% vs máximo" del mapa (`cambioPrecioTreemap`; se guarda en el teléfono y se pide una vez al día; en un grupo, lo que vale
  contra lo que valdría con todas en su máximo). "% Último mov." es igual pero contra el precio de la última compra o venta de esa empresa, en cualquier cuenta.
  Con `tamanos` da lo que vale cada empresa en la bolsa (Finnhub, ya en dólares; 0 si es un ETF) para la vista "$ Tamaño"
  (`tamanoEmpresaTreemap`): el recuadro mide la empresa, no tu dinero. Por sectores propios no se parte: va entera en el de más participación (`divisionesDeCategoriaTreemap`). Va por tandas de 30 y se guarda una semana en el teléfono.
  Al cambiar de vista, agrupación o forma, los recuadros viajan a su nuevo lugar (`repintarTreemapAnimado`: una capa encima del mapa ya dibujado).
- `supabase/functions/avisos/`: entrega las notificaciones push (Web Push). No toca la
  base: la tarea `avisos-pagos` de pg_cron (8:00 hora de México) arma los avisos con
  `recordatorios` y `suscripciones_push` y se los pasa con el secreto del Vault
  (`avisos_secreto`). La app sincroniza `recordatorios` con los pagos recurrentes de
  fecha exacta. Las claves las pone una vez el flujo `configurar-avisos.yml`. Los recordatorios
  del asistente (`recordatorios_ia`) los manda cada minuto la tarea `recordatorios-ia` por el
  mismo camino, y la tarea `recordatorio-habitos` (9 p.m.) avisa de las categorías de Salud con
  `recordar_diario` que ese día no tienen registro.
- `migracion_*.sql` en la raíz: migraciones ya aplicadas a mano; quedan como
  historial.
- `supabase/sql/`: migraciones nuevas (ver abajo).

## Publicación automática (GitHub Actions)

`actualizar-gics.yml` corre cada lunes (o a mano): baja de Wikipedia la clasificación GICS del S&P 500, 400 y
600 (`.github/scripts/actualizar_gics.py`) y la guarda en `gics_indices`. Son datos públicos.

Los dos flujos de abajo usan los secretos del repositorio `SUPABASE_ACCESS_TOKEN` y
`SUPABASE_PROJECT_REF`.

- `.github/workflows/deploy-functions.yml`: al subir cambios en
  `supabase/functions/**` a `main` publica todas las funciones. No hace falta
  pegar código en el panel de Supabase.
- `.github/workflows/ejecutar-sql.yml`: al subir archivos `.sql` nuevos o
  modificados en `supabase/sql/` a `main` los ejecuta en la base de datos de
  producción. También se corre a mano (Run workflow) con la ruta de un archivo.

Reglas para el SQL:
- Va en `supabase/sql/` con nombre `AAAA-MM-DD_descripcion.sql`; no se le da al
  usuario para copiar y pegar.
- Debe poder correrse varias veces sin romper nada (`IF NOT EXISTS`,
  `DROP ... IF EXISTS`, `CREATE OR REPLACE`).
- Antes de subir SQL que borre o modifique datos existentes, pregunta al usuario.
- El repositorio es público y los registros de Actions también: nunca imprimas
  datos de la base en un flujo.
- Para leer el resultado de una consulta (solo lectura, en `supabase/consultas/`):
  genera un par de claves RSA en el scratchpad, corre el flujo a mano con
  `clave_publica` (PEM en base64) y descifra `LLAVE_CIFRADA` / `RESULTADO_CIFRADO`
  del registro. Nunca subas la clave privada.
- Después de subir, revisa que la ejecución terminara bien.

## Seguridad y datos

- La clave de Anthropic vive solo en el secreto `ANTHROPIC_API_KEY` de las Edge
  Functions de Supabase. Nunca se pide, escribe ni guarda en el chat, el código o
  la app. Lo mismo con el token de Supabase.
- La clave de Financial Modeling Prep (segmentos) la pone cada usuario en Ajustes → Proveedores → FMP
  (`claves_proveedores`, proveedor `fmp`); la función la lee con el JWT del usuario. Si existe el secreto
  `FMP_API_KEY` de las Edge Functions, manda ése. Sin clave, `finanzas_empresa` sigue con lo de Finnhub y avisa
  que faltan los segmentos.
- Las tablas usan RLS; la función `asistente` usa el JWT del usuario, no la
  service role.
- El asistente de IA solo propone cambios: la app los aplica cuando el usuario
  toca Confirmar. Puede proponer borrar movimientos (`registros`), con una tarjeta que enseña
  cada uno, y categorías o cuentas completas con todos sus movimientos: al tocar Borrar, la app
  vuelve a contar lo que se va y pide otra confirmación con cuántas categorías y movimientos son.
  Nunca su memoria.
  Con dos o más tarjetas pendientes, el chat pone "Confirmar todas" abajo de la última: las guarda en orden (las de
  borrar no entran, van una por una) y refresca una vez al final.
- Excepción: su memoria (`memoria_ia`, notas sobre el usuario) la guarda y corrige
  sola, sin confirmar; no puede borrarla. El usuario la ve y borra en Configuración. La app
  también anota ahí cuando el usuario cancela la propuesta de un hábito de Salud, para que no se
  vuelva a proponer. Si una categoría cambia de nombre (a mano o con una tarjeta), la app cambia ese nombre en las notas
  (`renombrarEnMemoria`), para que reglas como "Café de unos $12 va en Oxxo" sigan sirviendo.
- La revisión diaria corre una vez por usuario y día (`revisiones_ia`); sus
  hallazgos quedan en `hallazgos_ia` con lo que hizo el usuario (atendido o
  descartado) para darles seguimiento.
- Ubicación (`registros.lat`, `lng`, `lugar`): sólo con "Guardar dónde registro" activo
  (por usuario y teléfono) y sólo para lo registrado en el momento; redondeada a ~100 m,
  con nombre de OpenStreetMap. Se anota después de guardar, nunca lo retrasa.
- Los registros de tipo `salud` no son dinero (`monto` 0, valor en `cantidad`) y
  se excluyen de todo cálculo monetario. Cada categoría de Salud tiene `grupo_salud`
  (enfermedad o hábito) y `medida_salud`: intensidad 1–10 (se promedia), veces (se suman),
  horas (por día) o valor, una medición con su unidad en `unidad_salud` (°C, mg/dL, kg; se
  promedia con mínimo y máximo). Los detalles van en la descripción del registro.
- Prioridad de los gastos (`categorias.prioridad`): en la base siguen los nombres de la técnica
  de las 4 N, pero `operativa` es el **pago obligatorio** (renta, mantenimiento, luz, agua,
  créditos: no se evita ni se pospone), `vital` lo **necesario** del día a día (súper, gasolina),
  luego `util` y `prescindible`. El plan del asistente sólo pospone lo útil, lo prescindible y
  las inversiones; un gasto sin prioridad no se mueve. `proponer_prioridades` clasifica varios en
  una tarjeta. Los pendientes de "Pago recurrente" son sólo para pagos (obligatorios o que se
  repiten cada 14 días o más), no para gastos comunes frecuentes como Oxxo.
  En esos pendientes, "Retrasarlo" guarda `categorias.posponer_a`: el pago de ese ciclo se espera
  ese día (pendiente, pronóstico y aviso de las 8:00); `ignorar_hasta` en cambio salta el ciclo.

## Antes de subir

- Extrae los `<script>` en línea de `dashboard.html` a un archivo temporal y
  revisa la sintaxis con `node --check`.
- Si cambias la interfaz, compruébala con Playwright (Chromium ya instalado).
- Textos de la interfaz: en español, cortos, sin explicaciones de más.

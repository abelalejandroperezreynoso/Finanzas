// Regiones geográficas de una empresa: de qué parte del mundo salen sus ventas, sacado de sus ventas por región
// (FMP revenue-geographic-segmentation o su reporte anual a la SEC). Es lo mismo que los sectores propios pero por
// geografía: la "receta" dice a qué región va cada segmento del reporte ("Greater China" → "Asia-Pacífico › China";
// vacío = no cuenta) y con ella los porcentajes se recalculan solos con cada reporte anual.
// Una región es "Región" (de la lista fija REGIONES, para que todas las empresas se junten igual en el mapa) o
// "Región › País" cuando el reporte separa ese país. Se guarda en categorias.pesos_regiones; las llaves de pesos
// son las regiones de la empresa (no hay otra columna). Cálculo puro (sin base ni red), para poder probarlo aparte.
import { aCien, calcularPesos, type Pesos, type Receta, type Segmentos, SEPARADOR, textoReportes } from "./pesos.ts";

// deno-lint-ignore no-explicit-any
type Json = any;

// Las regiones de arriba. Las tres últimas sólo cuando la empresa no separa más (Apple da "Americas"; Microsoft,
// "United States" y "Other countries"): es mejor decir lo que se sabe que repartir a ojo.
export const REGIONES = [
  "Norteamérica", "Latinoamérica", "Europa", "Asia-Pacífico", "Medio Oriente y África",
  "Américas", "EMEA", "Resto del mundo",
];
// Dentro de una región con países, lo que la empresa no separa por país
export const SIN_DESGLOSE = "Sin desglose";

const limpio = (x: unknown) => String(x ?? "").replace(/\s+/g, " ").trim();
const clave = (x: unknown) => limpio(x).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
const ALIAS: Record<string, string> = {
  norteamerica: "Norteamérica", americadelnorte: "Norteamérica", northamerica: "Norteamérica",
  latinoamerica: "Latinoamérica", americalatina: "Latinoamérica", latam: "Latinoamérica", latinamerica: "Latinoamérica",
  europa: "Europa", europe: "Europa",
  asiapacifico: "Asia-Pacífico", asia: "Asia-Pacífico", apac: "Asia-Pacífico", asiapacific: "Asia-Pacífico",
  medioorienteyafrica: "Medio Oriente y África", mea: "Medio Oriente y África", middleeastandafrica: "Medio Oriente y África",
  americas: "Américas", emea: "EMEA",
  restodelmundo: "Resto del mundo", internacional: "Resto del mundo", restofworld: "Resto del mundo", international: "Resto del mundo",
};

// "asia pacifico > china" → "Asia-Pacífico › China"; null si la región no es de la lista o el país está vacío
export function regionDe(texto: unknown): string | null {
  const partes = limpio(texto).split(/\s*(?:›|>|\/)\s*/).map((x) => limpio(x).slice(0, 40)).filter(Boolean);
  if (!partes.length || partes.length > 2) return null;
  const region = ALIAS[clave(partes[0])] ?? REGIONES.find((r) => clave(r) === clave(partes[0]));
  if (!region) return null;
  if (partes.length === 1) return region;
  const pais = partes[1].charAt(0).toUpperCase() + partes[1].slice(1);
  return clave(pais) === clave(region) ? region : `${region}${SEPARADOR}${pais}`;
}

// En una región con países, la región sola pasa a "Región › Sin desglose": así cada región tiene países o no tiene
export function canonicas(destinos: string[]): Record<string, string> {
  const conPais = new Set(destinos.filter((d) => d.includes(SEPARADOR)).map((d) => d.split(SEPARADOR)[0]));
  return Object.fromEntries(destinos.map((d) => [d, !d.includes(SEPARADOR) && conPais.has(d) ? `${d}${SEPARADOR}${SIN_DESGLOSE}` : d]));
}

// Una receta con destinos ya escritos como regiones válidas. error si un destino no es región de la lista
export function limpiarReceta(entrada: Record<string, unknown>): { receta: Receta; destinos: string[] } | { error: string } {
  const receta: Receta = {};
  for (const [k, v] of Object.entries(entrada ?? {})) {
    if (!limpio(v)) { receta[k] = ""; continue; }
    const r = regionDe(v);
    if (!r) return { error: `"${k}" va a "${v}": escríbelo como "Región" o "Región › País", con la región de esta lista: ${REGIONES.join(", ")}.` };
    receta[k] = r;
  }
  const mapa = canonicas([...new Set(Object.values(receta).filter(Boolean))]);
  for (const k of Object.keys(receta)) if (receta[k]) receta[k] = mapa[receta[k]];
  return { receta, destinos: [...new Set(Object.values(receta).filter(Boolean))] };
}

// Sin las que al redondear quedan en 0% (Países Bajos con 0.03% de las ventas de ASML)
const sinCeros = (pesos: Pesos): Pesos => Object.fromEntries(Object.entries(pesos).filter(([, n]) => n > 0));

// Aplica la receta a las ventas por región: la misma suma que los subsectores
// (sin las que quedan en 0%: un país de 0.02% no es una región de la empresa)
export function calcularRegiones(seg: Segmentos, receta: Receta) {
  const res = calcularPesos(seg, receta, [...new Set(Object.values(receta).filter(Boolean))]);
  if (!res.ok) return res;
  const pesos = sinCeros(aCien(Object.fromEntries(Object.entries(res.pesos).filter(([, n]) => n > 0))));
  return { ...res, pesos, sinVentas: [] };
}

// Pesos a mano: { "Europa": 30, "Norteamérica › Estados Unidos": 70 } → regiones válidas que suman 100
export function pesosAMano(entrada: Record<string, unknown>): { pesos: Pesos } | { error: string } {
  const crudos: Record<string, number> = {};
  for (const [k, v] of Object.entries(entrada ?? {})) {
    const r = regionDe(k);
    if (!r) return { error: `"${k}" no es una región: usa "Región" o "Región › País", con la región de esta lista: ${REGIONES.join(", ")}.` };
    crudos[r] = (crudos[r] ?? 0) + Math.max(0, Number(v) || 0);
  }
  const mapa = canonicas(Object.keys(crudos));
  const juntos: Record<string, number> = {};
  for (const [k, n] of Object.entries(crudos)) juntos[mapa[k]] = (juntos[mapa[k]] ?? 0) + n;
  const pesos = sinCeros(aCien(Object.fromEntries(Object.entries(juntos).filter(([, n]) => n > 0))));
  return Object.keys(pesos).length ? { pesos } : { error: "Los porcentajes suman 0." };
}

const datosDe = (c: Json) => c?.pesos_regiones && typeof c.pesos_regiones === "object" && c.pesos_regiones.pesos
  && typeof c.pesos_regiones.pesos === "object" ? c.pesos_regiones : null;

// "Norteamérica › Estados Unidos 62%, Europa 20% [según ventas 2025]" para la columna regiones del catálogo; null sin regiones
export function textoRegiones(c: Json): string | null {
  const pr = datosDe(c);
  if (!pr) return null;
  const lista = Object.entries(pr.pesos as Record<string, number>).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r} ${n}%`).join(", ");
  if (!lista) return null;
  const origen = pr.error ? ` [NO SE PUDIERON ACTUALIZAR: ${pr.error}]`
    : pr.origen === "segmentos" ? ` [según ventas ${pr.anio ?? ""}, se actualizan solas${pr.cobertura ? `; OJO: cubren sólo ${pr.cobertura}% de sus ventas` : ""}]` : " [a mano]";
  return lista + origen;
}

// De dónde salen las regiones de una empresa y si hay algo que revisar
function estado(c: Json): { fuente: string; revisar: string | null } {
  const pr = datosDe(c);
  if (!pr || !Object.keys(pr.pesos).length) return { fuente: "sin regiones", revisar: "sin regiones" };
  if (pr.error) return { fuente: "no se pudieron actualizar", revisar: "no se pudieron actualizar" };
  if (pr.origen !== "segmentos") return { fuente: "a mano", revisar: null };
  const cubre = pr.cobertura ? `cubren ${pr.cobertura}% de sus ventas` : "";
  return { fuente: `año fiscal ${pr.anio ?? ""}`.trim() + (cubre ? `, ${cubre}` : ""), revisar: cubre || null };
}

export const CORRECCIONES_REGIONES = "Correcciones del listado de regiones";
export const PROMPT_REGIONES = "Necesito saber de qué regiones del mundo salen las ventas de cada una de estas empresas (dónde están sus clientes). " +
  "Ve una por una:\n" +
  "- Si dice \"sin regiones\", todavía no tengo nada: búscalas tú en su último reporte anual y dámelas completas. Son las más importantes.\n" +
  "- Si ya trae regiones, revisa que coincidan con su último reporte anual; si algo está mal o desactualizado, explícame por qué en una o dos líneas. " +
  "También cámbiala si no separa Estados Unidos y el reporte sí lo da.\n\n" +
  "De dónde sacarlas: el reporte anual más reciente (10-K, 20-F, 40-F o su informe anual), en la nota de ventas por región o por país " +
  "(\"revenue by geographic area\", \"disaggregation of revenue\") o, si la empresa se organiza por regiones, en sus segmentos. Búscalo en internet. " +
  "Si una empresa vende sólo en su país (una aseguradora de salud de Estados Unidos, una eléctrica, una cadena de restaurantes local), ponla 100% en ese país. " +
  "Un ETF: su exposición por país o región que publica la gestora (ponle \"a mano\"). Lo que no tiene ventas (oro, una materia prima) o una empresa que no cotiza " +
  "y no publica reportes: dime que no aplica y no la pongas en el bloque. Si de verdad no encuentras el reporte, dime que no pudiste; " +
  "si sólo encuentras uno de un año fiscal anterior al que ya tengo, no la cambies.\n\n" +
  "Formato: cada empresa empieza con su nombre, su ticker y de dónde salen los porcentajes (\"año fiscal\" y el año = de sus ventas por región " +
  "de ese año; \"a mano\" = los puse yo; \"sin regiones\" = todavía no tiene) y, si la hay, la fecha de su próximo reporte (T1 a T4 = trimestre de " +
  "su año fiscal; \"anual\" = el que trae sus ventas del año; ~ = aproximada): si su reporte anual ya salió y es más nuevo que el año " +
  "fiscal que tengo, usa ése. Abajo va una línea por región: Región o Región - País y su porcentaje de las ventas.\n\n" +
  `Las regiones son sólo éstas: ${REGIONES.join(", ")}. Dentro de una región va un país sólo si el reporte lo separa (Norteamérica - Estados Unidos, ` +
  `Asia-Pacífico - China); en una región con países, lo que no se separa va en "Región - ${SIN_DESGLOSE}". Américas, EMEA y Resto del mundo ` +
  "sólo cuando la empresa no separa más (\"Other countries\", \"International\" o \"Non-US\" → Resto del mundo). No repartas a ojo lo que el reporte no separa. " +
  "Lo más importante es separar Estados Unidos: casi todas las empresas de Estados Unidos dan sus ventas en Estados Unidos en la nota por país, " +
  "aunque sus regiones digan \"Americas\" o \"North America\". Si el reporte las da, ponlas como \"Norteamérica - Estados Unidos\" y réstalas de " +
  "la región que las incluye: lo que queda va como \"Américas\" o \"Norteamérica\" (ya sin Estados Unidos). Por ejemplo, Americas 40% y " +
  "Estados Unidos 35% → Norteamérica - Estados Unidos 35%, Américas 5%. " +
  "Los porcentajes salen de las cifras del reporte (cada región entre el total) y suman 100.\n\n" +
  `Al final, en un solo bloque de código, dame las correcciones para pegarlas en mi app: la primera línea dice "${CORRECCIONES_REGIONES}" ` +
  "y luego todas las que tenían \"sin regiones\" y encontraste, más las que cambian, completas y en el mismo formato (nombre, ticker y el año " +
  "fiscal del reporte que usaste, como \"Empresa (TICKER) · año fiscal\" y el año, o \"· a mano\" en un ETF; y una línea por región con su porcentaje). " +
  "Sin explicaciones dentro del bloque.";

// El listado para copiar y pasárselo a otra IA:
//   Apple (AAPL) · año fiscal 2025
//   Américas 42.5%
//   Asia-Pacífico - China 16.9%
export function listadoRegiones(empresas: Json[], conPrompt = false, reportes: Record<string, Json> = {}, hoy = ""): string {
  return (conPrompt ? PROMPT_REGIONES + "\n\n" : "") + empresas.map((c) => {
    const pr = datosDe(c);
    const { fuente } = estado(c);
    const ticker = c?.ticker ? limpio(c.ticker).toUpperCase() : "";
    const reporte = ticker && hoy ? textoReportes(reportes[ticker], hoy) : "";
    const titulo = `${limpio(c?.nombre)}${ticker ? ` (${ticker})` : ""}${fuente ? ` · ${fuente}` : ""}${reporte ? ` · ${reporte}` : ""}`;
    const pesos: Pesos = pr ? pr.pesos : {};
    const lineas = Object.keys(pesos).filter((r) => pesos[r] > 0).sort((a, b) => pesos[b] - pesos[a]).map((r) => `${r.split(SEPARADOR).join(" - ")} ${pesos[r]}%`);
    return [titulo, ...lineas].join("\n");
  }).join("\n\n");
}

// Lo que hay que arreglar en el listado ("Space X: sin regiones"); vacío si nada
export function revisarListadoRegiones(empresas: Json[]): string[] {
  return empresas.map((c) => [limpio(c?.nombre), estado(c).revisar]).filter(([, r]) => r).map(([n, r]) => `${n}: ${r}`);
}

// El bloque de correcciones que devuelve la otra IA, ya leído: cada empresa con su ticker, el año fiscal que usó
// (null si es "a mano" o no lo dice) y sus regiones. "EMEA - Italia" → "EMEA › Italia". Lo que no se entiende va en errores.
export type Correccion = { nombre: string; ticker: string; anio: number | null; aMano: boolean; pesos: Pesos | null; error: string | null };
export function leerCorrecciones(texto: string): Correccion[] {
  const lista: Correccion[] = [];
  let actual: (Correccion & { crudos: Record<string, number>; malas: string[] }) | null = null;
  const cerrar = () => {
    if (!actual) return;
    const { crudos, malas, ...c } = actual;
    if (malas.length) c.error = `no entendí ${malas.map((m) => `"${m}"`).join(", ")}`;
    else if (!Object.keys(crudos).length) c.error = "la corrección no trae regiones";
    else {
      const m = pesosAMano(crudos);
      if ("error" in m) c.error = m.error; else c.pesos = m.pesos;
    }
    lista.push(c);
    actual = null;
  };
  for (const crudo of String(texto ?? "").split(/\r?\n/)) {
    const linea = crudo.replace(/^[\s>*•]+/, "").trim();
    if (!linea || linea.startsWith("```") || linea.toLowerCase().startsWith(CORRECCIONES_REGIONES.toLowerCase())) continue;
    const titulo = linea.match(/^(.+?)\s*\(([A-Za-z0-9.\-]{1,12})\)\s*(?:·\s*(.*))?$/);
    if (titulo && !/\d\s*%\s*$/.test(linea)) {
      cerrar();
      const resto = String(titulo[3] ?? "");
      const anio = resto.match(/a[ñn]o fiscal\s+(\d{4})/i);
      actual = { nombre: titulo[1].trim(), ticker: titulo[2].toUpperCase(), anio: anio ? Number(anio[1]) : null, aMano: /a mano/i.test(resto),
        pesos: null, error: null, crudos: {}, malas: [] };
      continue;
    }
    const fila = linea.match(/^(.+?)\s+(\d+(?:[.,]\d+)?)\s*%$/);
    if (!actual || !fila) continue;
    const nombre = fila[1].replace(/\s+-\s+/g, " › ");
    const region = regionDe(nombre);
    if (!region) { actual.malas.push(fila[1]); continue; }
    actual.crudos[region] = (actual.crudos[region] ?? 0) + Number(fila[2].replace(",", "."));
  }
  cerrar();
  return lista;
}

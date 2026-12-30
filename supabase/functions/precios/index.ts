// Precios de respaldo desde Yahoo Finance, para cuando Finnhub no contesta.
//
// Yahoo no pide clave, pero no deja que un navegador le pregunte directo (no manda cabeceras CORS),
// así que la app le pregunta a través de esta función. Sólo lee precios públicos: no toca la base ni
// usa secretos. Pide la sesión del usuario (el JWT que Supabase revisa antes de llegar aquí), para
// que no sea un proxy abierto.
//
//   { tickers: ["AAPL", "BRK-B"], tipo_cambio: true }
//   → { precios: { AAPL: 341.94, "BRK-B": 527.7 }, usdmxn: 18.38 }
//
// Lo que no se encuentra no viene en la respuesta (ni con 0): la app sigue con su siguiente fuente.
//
// Con dia ("AAAA-MM-DD") da cómo se movió cada uno ese día, cada 5 minutos, para la vista Hoy:
//   { dia: "2026-10-15", tickers: ["AAPL"], tipo_cambio: true }
//   → { intradia: { AAPL: { t: [1792071000, …], c: [346.89, …], anterior: 342.96 } }, usdmxn: { t, c, anterior } }
// (t en segundos). Yahoo guarda unos 60 días de datos cada 5 minutos.
//
// Con desde y hasta, lo mismo para varios días, cada 30 minutos o cada hora (las curvas de 7 y 30 días):
//   { desde: "2026-10-23", hasta: "2026-10-29", intervalo: "30m", tickers: ["AAPL"], tipo_cambio: true }
// Yahoo guarda unos 60 días cada 30 minutos y unos 2 años cada hora.
//
// Con historia, el precio de una sola empresa en el periodo, la tenga uno o no desde entonces; sin
// desde, toda su historia en la bolsa. El detalle lo decide la función según lo largo del periodo:
//   { historia: "GOOGL", desde: "2026-10-01", hasta: "2026-12-29" }
//   → { historia: { t, c, anterior, moneda, intervalo } }
//
// Con maximos, el precio más alto que ha tenido cada uno en la bolsa (ya ajustado por splits):
//   { maximos: true, tickers: ["AAPL"] } → { maximos: { AAPL: 360.83 } }
//
// Con tamanos, lo que vale cada empresa en la bolsa, en millones de dólares (de Finnhub; 0 si no es una
// empresa, como un ETF). Lo que no contestó no viene, para volver a pedirlo:
//   { tamanos: true, tickers: ["AAPL", "SPY"] } → { tamanos: { AAPL: 4995600, SPY: 0 } }

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// deno-lint-ignore no-explicit-any
type Json = any;

const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const MAXIMO_TICKERS = 80;
const ESPERA_MS = 7000;
// Cuántas preguntas a Yahoo a la vez: todas juntas a veces contestaba 429 (demasiadas)
const A_LA_VEZ = 8;

async function enTandas<T, R>(lista: T[], fn: (x: T) => Promise<R>): Promise<R[]> {
  const salida: R[] = new Array(lista.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(A_LA_VEZ, lista.length) }, async () => {
    while (i < lista.length) {
      const k = i++;
      salida[k] = await fn(lista[k]);
    }
  }));
  return salida;
}

async function pedirYahoo(simbolo: string, consulta: string): Promise<Json | null> {
  for (const host of ["query1", "query2"]) {
    const control = new AbortController();
    const reloj = setTimeout(() => control.abort(), ESPERA_MS);
    try {
      const res = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simbolo)}?${consulta}`, {
        headers: { "User-Agent": "Mozilla/5.0", "Accept": "application/json" },
        signal: control.signal,
      });
      if (!res.ok) continue;
      const datos = await res.json();
      const resultado = datos?.chart?.result?.[0];
      if (resultado) return resultado;
    } catch {
      // Sin respuesta a tiempo: se prueba el otro servidor
    } finally {
      clearTimeout(reloj);
    }
  }
  return null;
}

// Cómo se movió un símbolo de un día a otro (o uno solo), cada 5 minutos o lo que diga el intervalo.
// Los huecos (minutos sin operaciones) se saltan. "anterior" es su cierre del día hábil anterior al
// primero, también de Yahoo: la vista Hoy mide contra él.
async function intradiaYahoo(simbolo: string, dia: string, hastaDia = dia, intervalo = "5m"): Promise<{ t: number[]; c: number[]; anterior?: number } | null> {
  const desde = Math.floor(Date.parse(`${dia}T00:00:00Z`) / 1000);
  const hasta = Math.floor(Date.parse(`${hastaDia}T00:00:00Z`) / 1000) + 30 * 3600;
  const r = await pedirYahoo(simbolo, `period1=${desde}&period2=${hasta}&interval=${intervalo}`);
  const tiempos: number[] = r?.timestamp ?? [];
  const cierres: (number | null)[] = r?.indicators?.quote?.[0]?.close ?? [];
  const t: number[] = [], c: number[] = [];
  tiempos.forEach((ts, k) => {
    const v = Number(cierres[k]);
    if (v > 0 && Number.isFinite(v)) { t.push(ts); c.push(Math.round(v * 10000) / 10000); }
  });
  const anterior = Number(r?.meta?.chartPreviousClose);
  return t.length ? { t, c, ...(anterior > 0 && Number.isFinite(anterior) ? { anterior } : {}) } : null;
}
const INTERVALOS_RANGO = ["30m", "60m"];
const MAXIMO_DIAS_RANGO = 45;

// Los tickers como los escribe la app y como los entiende Yahoo: letras, números, punto y guion (BRK-B)
const TICKER_VALIDO = /^[A-Z0-9][A-Z0-9.\-]{0,14}$/;

// El último precio de un símbolo según Yahoo
async function precioYahoo(simbolo: string): Promise<number | null> {
  const r = await pedirYahoo(simbolo, "interval=1d&range=1d");
  const precio = Number(r?.meta?.regularMarketPrice);
  return precio > 0 && Number.isFinite(precio) ? precio : null;
}

// El precio más alto de su historia. Las barras por mes traen el máximo del día más alto; el mes en
// curso a veces va atrasado, y lo cubren el máximo de 52 semanas y el del día.
async function maximoYahoo(simbolo: string): Promise<number | null> {
  const r = await pedirYahoo(simbolo, `period1=0&period2=${Math.floor(Date.now() / 1000)}&interval=1mo`);
  const altos: unknown[] = r?.indicators?.quote?.[0]?.high ?? [];
  const maximo = [...altos, r?.meta?.fiftyTwoWeekHigh, r?.meta?.regularMarketDayHigh, r?.meta?.regularMarketPrice]
    .map(Number).reduce((m, v) => Number.isFinite(v) && v > m ? v : m, 0);
  return altos.length && maximo > 0 ? Math.round(maximo * 10000) / 10000 : null;
}

// La misma clave gratuita que usa la app (60 consultas por minuto)
const TOKEN_FINNHUB = "d9c0gnpr01qnupcs8atgd9c0gnpr01qnupcs8au0";

// Finnhub da el valor en la moneda en que reporta la empresa (TSM en dólares taiwaneses, ASML en euros)
async function tamanosEmpresas(tickers: string[]): Promise<Record<string, number>> {
  const cambios: Record<string, Promise<number | null>> = {};
  const salida: Record<string, number> = {};
  await enTandas(tickers, async (t) => {
    let p: Json;
    try {
      const r = await fetch(`https://finnhub.io/api/v1/stock/profile2?symbol=${encodeURIComponent(t.replace("-", "."))}&token=${TOKEN_FINNHUB}`,
        { signal: AbortSignal.timeout(ESPERA_MS) });
      if (!r.ok) { await r.body?.cancel(); return; }
      p = await r.json();
    } catch { return; }
    const valor = Number(p?.marketCapitalization) || 0;
    const moneda = String(p?.currency || "USD").toUpperCase();
    if (!(valor > 0) || moneda === "USD") { salida[t] = Math.round(valor * 10) / 10; return; }
    const [cambio, precio] = await Promise.all([cambios[moneda] ??= precioYahoo(`${moneda}USD=X`), precioYahoo(t)]);
    if (!cambio) return;
    // A veces (Spotify) ya viene en dólares aunque diga otra moneda: si acciones por precio da eso mismo, no se convierte
    const directo = (Number(p?.shareOutstanding) || 0) * (precio ?? 0);
    const lejos = (x: number) => Math.abs(x / directo - 1);
    const yaEnDolares = directo > 0 && lejos(valor) < 0.04 && lejos(valor) < lejos(valor * cambio);
    salida[t] = Math.round(valor * (yaEnDolares ? 1 : cambio) * 10) / 10;
  });
  return salida;
}

const DIA_S = 86400;
const MAXIMO_DIARIOS = 6000;
const enSegundos = (dia: string) => Math.floor(Date.parse(`${dia}T00:00:00Z`) / 1000);

type Historia = { t: number[]; c: number[]; anterior?: number; moneda?: string; intervalo: string };

async function tramoHistoria(simbolo: string, desde: number, hasta: number, intervalo: string): Promise<Historia | null> {
  const r = await pedirYahoo(simbolo, `period1=${desde}&period2=${hasta}&interval=${intervalo}`);
  const tiempos: number[] = r?.timestamp ?? [];
  const cierres: (number | null)[] = r?.indicators?.quote?.[0]?.close ?? [];
  const porDia = !/m$/.test(intervalo);
  const ahora = Math.floor(Date.now() / 1000);
  const t: number[] = [], c: number[] = [];
  tiempos.forEach((ts, k) => {
    const v = Number(cierres[k]);
    if (!(v > 0) || !Number.isFinite(v)) return;
    // La barra de una semana trae la fecha del lunes, pero su cierre es el del viernes
    const cuando = Math.min(ahora, intervalo === "1wk" && ts % 300 === 0 ? ts + 4.5 * DIA_S : ts);
    const precio = Math.round(v * 10000) / 10000;
    // El último dato viene dos veces (su barra y el precio de ahora): queda el más nuevo
    const ultimo = t[t.length - 1];
    if (t.length && (cuando <= ultimo || (porDia && Math.floor(cuando / DIA_S) === Math.floor(ultimo / DIA_S)))) {
      t[t.length - 1] = Math.max(cuando, ultimo);
      c[c.length - 1] = precio;
    } else { t.push(cuando); c.push(precio); }
  });
  if (!t.length) return null;
  const anterior = Number(r?.meta?.chartPreviousClose);
  const moneda = String(r?.meta?.currency ?? "");
  return { t, c, intervalo, ...(anterior > 0 && Number.isFinite(anterior) ? { anterior } : {}), ...(moneda ? { moneda } : {}) };
}

async function historiaYahoo(simbolo: string, desdeDia: string, hastaDia: string): Promise<Historia | null> {
  const ahora = Math.floor(Date.now() / 1000);
  const hasta = hastaDia ? Math.min(ahora, enSegundos(hastaDia) + 30 * 3600) : ahora;
  if (!desdeDia) {
    // Por día; con más de unos 24 años en la bolsa pesaría demasiado para el teléfono y va por semana
    const diaria = await tramoHistoria(simbolo, 0, hasta, "1d");
    if (diaria && diaria.t.length <= MAXIMO_DIARIOS) return diaria;
    return (await tramoHistoria(simbolo, 0, hasta, "1wk")) ?? diaria;
  }
  const desde = enSegundos(desdeDia);
  if (desde >= hasta) return null;
  const dias = Math.round((enSegundos(hastaDia || new Date().toISOString().slice(0, 10)) - desde) / DIA_S) + 1;
  const atras = (ahora - desde) / DIA_S;
  if (dias <= 1 && atras <= 700) {
    const intervalo = atras <= 50 ? "5m" : "60m";
    const delDia = await tramoHistoria(simbolo, desde, hasta, intervalo);
    if (delDia) return delDia;
    // Sin bolsa ese día (o todavía no abre): el último día que sí hubo
    const previos = await tramoHistoria(simbolo, desde - 6 * DIA_S, hasta, intervalo);
    if (!previos) return null;
    const ultimoDia = Math.floor(previos.t[previos.t.length - 1] / DIA_S);
    const k = previos.t.findIndex((x) => Math.floor(x / DIA_S) === ultimoDia);
    return { ...previos, t: previos.t.slice(k), c: previos.c.slice(k), anterior: k > 0 ? previos.c[k - 1] : previos.anterior };
  }
  const intervalo = dias <= 10 && atras <= 50 ? "30m" : dias <= 35 && atras <= 700 ? "60m" : dias <= MAXIMO_DIARIOS * 1.45 ? "1d" : "1wk";
  return (await tramoHistoria(simbolo, desde, hasta, intervalo))
    ?? (intervalo === "1d" ? null : await tramoHistoria(simbolo, desde, hasta, "1d"));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return responder({ error: "Método no permitido" }, 405);

  let entrada: Json;
  try {
    entrada = await req.json();
  } catch {
    return responder({ error: "Cuerpo inválido" }, 400);
  }

  const tickers = [...new Set((Array.isArray(entrada?.tickers) ? entrada.tickers : [])
    .map((t: unknown) => String(t ?? "").trim().toUpperCase())
    .filter((t: string) => TICKER_VALIDO.test(t)))].slice(0, MAXIMO_TICKERS) as string[];

  const deHistoria = String(entrada?.historia ?? "").trim().toUpperCase();
  if (deHistoria) {
    if (!TICKER_VALIDO.test(deHistoria)) return responder({ error: "Ticker inválido" }, 400);
    const fecha = (x: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(x ?? "")) ? String(x) : "";
    return responder({ historia: await historiaYahoo(deHistoria, fecha(entrada?.desde), fecha(entrada?.hasta)) });
  }

  if (entrada?.maximos) {
    const maximos = await enTandas(tickers, async (t) => [t, await maximoYahoo(t)] as const);
    return responder({ maximos: Object.fromEntries(maximos.filter(([, m]) => m !== null)) });
  }

  if (entrada?.tamanos) return responder({ tamanos: await tamanosEmpresas(tickers) });

  const dia = String(entrada?.dia ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(dia)) {
    const [series, tc] = await Promise.all([
      enTandas(tickers, async (t) => [t, await intradiaYahoo(t, dia)] as const),
      entrada?.tipo_cambio ? intradiaYahoo("MXN=X", dia) : Promise.resolve(null),
    ]);
    return responder({
      intradia: Object.fromEntries(series.filter(([, x]) => x !== null)),
      ...(tc ? { usdmxn: tc } : {}),
    });
  }

  const desde = String(entrada?.desde ?? ""), hasta = String(entrada?.hasta ?? "");
  const intervalo = String(entrada?.intervalo ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(desde) && /^\d{4}-\d{2}-\d{2}$/.test(hasta) && INTERVALOS_RANGO.includes(intervalo)) {
    const dias = (Date.parse(hasta) - Date.parse(desde)) / 86400000;
    if (!(dias >= 0 && dias <= MAXIMO_DIAS_RANGO)) return responder({ error: "Rango inválido" }, 400);
    const [series, tc] = await Promise.all([
      enTandas(tickers, async (t) => [t, await intradiaYahoo(t, desde, hasta, intervalo)] as const),
      entrada?.tipo_cambio ? intradiaYahoo("MXN=X", desde, hasta, intervalo) : Promise.resolve(null),
    ]);
    return responder({
      intradia: Object.fromEntries(series.filter(([, x]) => x !== null)),
      ...(tc ? { usdmxn: tc } : {}),
    });
  }

  const [precios, usdmxn] = await Promise.all([
    enTandas(tickers, async (t) => [t, await precioYahoo(t)] as const),
    entrada?.tipo_cambio ? precioYahoo("MXN=X") : Promise.resolve(null),
  ]);

  return responder({
    precios: Object.fromEntries(precios.filter(([, p]) => p !== null)),
    ...(usdmxn ? { usdmxn } : {}),
  });
});

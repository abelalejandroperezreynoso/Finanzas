// relacion_salud (cálculo puro): ¿dos categorías de Salud van juntas? Dos vistas con los mismos registros:
// - por semana: cada semana completa es un punto (días con X contra días con Y, o la intensidad promedio de Y),
//   con su correlación, la recta de tendencia y si la relación es clara o puede ser casualidad;
// - día por día: qué tan seguido hubo Y el mismo día que X, al día siguiente de X y en los días sin X.
// El modelo sólo cuenta lo que esto ya trae escrito.

const DIA_MS = 86_400_000;
const aFecha = (d: string) => new Date(`${d}T12:00:00Z`);
const aTexto = (t: Date) => t.toISOString().slice(0, 10);
export const sumarDias = (d: string, n: number) => aTexto(new Date(aFecha(d).getTime() + n * DIA_MS));
const lunes = (d: string) => sumarDias(d, -((aFecha(d).getUTCDay() + 6) % 7));

export type RegistroSalud = { dia: string; cantidad: number | null };
export type MedidaY = "dias" | "intensidad";

// Probabilidad de que una normal estándar quede a más de |z| (dos colas)
function pDosColas(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  // Aproximación de erf (Abramowitz y Stegun 7.1.26), error < 1.5e-7
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return Math.max(0, Math.min(1, 1 - erf));
}

export function fuerzaRelacion(r: number): string {
  const a = Math.abs(r);
  if (a < 0.1) return "sin relación";
  const signo = r < 0 ? "negativa" : "positiva";
  return `relación ${signo} ${a < 0.3 ? "débil" : a < 0.5 ? "moderada" : "fuerte"}`;
}

const redondear = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export function relacionSalud(opciones: {
  x: RegistroSalud[]; y: RegistroSalud[]; nombreX: string; nombreY: string;
  desde: string; hasta: string; medidaY: MedidaY;
}) {
  const { x, y, nombreX, nombreY, desde, hasta, medidaY } = opciones;
  const diasX = new Set(x.filter((r) => r.dia >= desde && r.dia <= hasta).map((r) => r.dia));
  const diasY = new Set(y.filter((r) => r.dia >= desde && r.dia <= hasta).map((r) => r.dia));
  const cantidadesY: Record<string, number[]> = {};
  y.forEach((r) => {
    if (r.dia < desde || r.dia > hasta || r.cantidad === null || !Number.isFinite(Number(r.cantidad))) return;
    (cantidadesY[r.dia] = cantidadesY[r.dia] || []).push(Number(r.cantidad));
  });

  // --- Por semana: sólo semanas completas (lunes a domingo dentro del periodo), para que todas cuenten igual
  const semanas: { semana: string; x: number; y: number | null }[] = [];
  for (let l = lunes(desde) < desde ? sumarDias(lunes(desde), 7) : lunes(desde); sumarDias(l, 6) <= hasta; l = sumarDias(l, 7)) {
    let cx = 0, cy = 0;
    const cantidades: number[] = [];
    for (let k = 0; k < 7; k++) {
      const d = sumarDias(l, k);
      if (diasX.has(d)) cx++;
      if (diasY.has(d)) cy++;
      if (cantidadesY[d]) cantidades.push(...cantidadesY[d]);
    }
    const valorY = medidaY === "intensidad" ? (cantidades.length ? cantidades.reduce((a, b) => a + b, 0) / cantidades.length : null) : cy;
    semanas.push({ semana: l, x: cx, y: valorY === null ? null : redondear(valorY) });
  }
  const pares = semanas.filter((s) => s.y !== null) as { semana: string; x: number; y: number }[];
  const n = pares.length;
  let r: number | null = null, pendiente = 0, ordenada = 0, pR: number | null = null;
  if (n >= 3) {
    const mx = pares.reduce((a, p) => a + p.x, 0) / n, my = pares.reduce((a, p) => a + p.y, 0) / n;
    let sxy = 0, sxx = 0, syy = 0;
    pares.forEach((p) => { sxy += (p.x - mx) * (p.y - my); sxx += (p.x - mx) ** 2; syy += (p.y - my) ** 2; });
    if (sxx > 0 && syy > 0) {
      r = sxy / Math.sqrt(sxx * syy);
      pendiente = sxy / sxx;
      ordenada = my - pendiente * mx;
      // Prueba de Fisher: con pocas semanas, una correlación mediana puede salir por casualidad
      pR = n > 3 && Math.abs(r) < 1 ? pDosColas(Math.atanh(r) * Math.sqrt(n - 3)) : 0;
    }
  }
  // Semanas con los mismos valores se juntan en un solo punto, más grande
  const conteo = new Map<string, number>();
  pares.forEach((p) => conteo.set(`${p.x}|${p.y}`, (conteo.get(`${p.x}|${p.y}`) || 0) + 1));
  const puntos = [...conteo.entries()].map(([k, c]) => { const [px, py] = k.split("|").map(Number); return [px, py, c]; });

  const queY = medidaY === "intensidad" ? `intensidad promedio de ${nombreY}` : `días con ${nombreY}`;
  let lecturaSemanas: string;
  const semanaClara = r !== null && Math.abs(r) >= 0.1 && pR !== null && pR < 0.05;
  if (r === null) lecturaSemanas = n < 3 ? "Muy pocas semanas completas para calcular una relación." : `No se puede calcular: ${nombreX} o ${nombreY} no cambió de una semana a otra.`;
  else {
    const fuerza = fuerzaRelacion(r);
    const clara = pR !== null && pR < 0.05;
    const sentido = Math.abs(r) < 0.1 ? `${nombreY} no cambia con ${nombreX}`
      : r < 0 ? `en las semanas con más ${nombreX} hubo menos ${queY}` : `en las semanas con más ${nombreX} hubo más ${queY}`;
    lecturaSemanas = `${fuerza[0].toUpperCase()}${fuerza.slice(1)} (r = ${redondear(r).toFixed(2).replace("-", "−")}): ${sentido}${Math.abs(r) >= 0.1 ? (clara ? "; la relación es clara" : "; puede ser casualidad") : ""}.`;
  }

  // --- Día por día (desde el segundo día, para saber si el anterior tuvo X)
  const grupos = { mismo: { dias: 0, conY: 0, int: [] as number[] }, despues: { dias: 0, conY: 0, int: [] as number[] }, sin: { dias: 0, conY: 0, int: [] as number[] } };
  for (let d = sumarDias(desde, 1); d <= hasta; d = sumarDias(d, 1)) {
    const hoy = diasX.has(d), ayer = diasX.has(sumarDias(d, -1));
    const tocan = [hoy ? grupos.mismo : null, ayer ? grupos.despues : null, !hoy && !ayer ? grupos.sin : null].filter(Boolean) as typeof grupos.sin[];
    tocan.forEach((g) => {
      g.dias++;
      if (diasY.has(d)) { g.conY++; if (cantidadesY[d]) g.int.push(...cantidadesY[d]); }
    });
  }
  const pct = (g: typeof grupos.sin) => g.dias ? redondear((g.conY / g.dias) * 100, 1) : null;
  const intensidad = (g: typeof grupos.sin) => g.int.length ? redondear(g.int.reduce((a, b) => a + b, 0) / g.int.length, 1) : null;
  // El mismo día y el día siguiente a X, cada uno contra los días sin X (prueba de dos proporciones)
  const claras: { cuando: string; dif: number }[] = [];
  const comparar = (g: typeof grupos.sin, cuando: string) => {
    const b = grupos.sin;
    if (g.dias < 5 || b.dias < 5) return `${cuando}: muy pocos días para comparar.`;
    const p1 = g.conY / g.dias, p2 = b.conY / b.dias, p = (g.conY + b.conY) / (g.dias + b.dias);
    const ee = Math.sqrt(p * (1 - p) * (1 / g.dias + 1 / b.dias));
    const pDif = ee > 0 ? pDosColas((p1 - p2) / ee) : 1;
    const dif = Math.round((p1 - p2) * 100);
    if (Math.abs(dif) >= 3 && pDif < 0.05) claras.push({ cuando, dif });
    return Math.abs(dif) < 3 ? `${cuando}: casi igual que sin ${nombreX} (${pct(g)} % contra ${pct(b)} %).`
      : `${cuando}: ${dif < 0 ? "menos" : "más"} ${nombreY} que sin ${nombreX}, ${pct(g)} % contra ${pct(b)} % (${dif > 0 ? "+" : "−"}${Math.abs(dif)} puntos)${pDif < 0.05 ? "; la diferencia es clara" : "; puede ser casualidad"}.`;
  };
  const lecturaDias = `${comparar(grupos.mismo, `El mismo día que ${nombreX}`)} ${comparar(grupos.despues, `El día después`)}`;

  // El resumen para el chat, ya escrito: el modelo lo pega tal cual (repetía los porcentajes de la tarjeta)
  const partes: string[] = [];
  if (semanaClara && r !== null) partes.push(`por semana, con más ${nombreX} hubo ${r < 0 ? "menos" : "más"} ${queY} (${fuerzaRelacion(r)})`);
  claras.forEach((c) => partes.push(`${c.cuando[0].toLowerCase()}${c.cuando.slice(1)} hubo ${c.dif < 0 ? "menos" : "más"} ${nombreY} que sin ${nombreX}`));
  const resumen = partes.length
    ? `Sí se ve una relación entre ${nombreX} y ${nombreY}: ${partes.join(", y ")}. Una relación no prueba que una cause la otra.`
    : r === null && (grupos.despues.dias < 5 || grupos.sin.dias < 5)
      ? `Todavía hay muy pocos registros para saber si ${nombreX} y ${nombreY} se relacionan.`
      : `No se ve una relación clara entre ${nombreX} y ${nombreY}: ${r !== null && Math.abs(r) < 0.1 ? "por semana no cambian juntas" : "por semana la relación es débil"} y día por día las diferencias son chicas y pueden ser casualidad.`;

  return {
    resumen,
    semanas: { n, r: r === null ? null : redondear(r), p: pR === null ? null : redondear(pR, 3), pendiente: redondear(pendiente, 3), ordenada: redondear(ordenada, 3), puntos, lectura: lecturaSemanas, queY },
    dias: {
      grupos: [
        { etiqueta: `Mismo día con ${nombreX}`, pct: pct(grupos.mismo), dias: grupos.mismo.dias, intensidad: intensidad(grupos.mismo) },
        { etiqueta: `Día después de ${nombreX}`, pct: pct(grupos.despues), dias: grupos.despues.dias, intensidad: intensidad(grupos.despues) },
        { etiqueta: `Sin ${nombreX} ese día ni el anterior`, pct: pct(grupos.sin), dias: grupos.sin.dias, intensidad: intensidad(grupos.sin) },
      ],
      lectura: lecturaDias,
    },
  };
}

// Series para mostrar_grafica calculadas de los registros (cálculo puro): así el modelo no cuenta ni
// suma a mano y una serie larga (un año por día) no depende de cuántos movimientos le caben en una consulta.

export type FilaSerie = { dia: string; monto: number; cantidad: number | null; categoria_id: string };
export type CategoriaSerie = { id: string; nombre: string; tipo?: string | null; medida_salud?: string | null };
export type Por = "dia" | "semana" | "mes";
export type Valor = "registros" | "dias" | "monto" | "cantidad";

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const DIA_MS = 86_400_000;
const aFecha = (d: string) => new Date(`${d}T12:00:00Z`);
const aTexto = (t: Date) => t.toISOString().slice(0, 10);

// El periodo al que pertenece un día: él mismo, el lunes de su semana o el día 1 de su mes
export function periodo(dia: string, por: Por): string {
  if (por === "mes") return `${dia.slice(0, 7)}-01`;
  if (por === "semana") {
    const t = aFecha(dia);
    return aTexto(new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * DIA_MS));
  }
  return dia;
}

export function periodos(desde: string, hasta: string, por: Por): string[] {
  const fin = periodo(hasta, por);
  const lista: string[] = [];
  let p = periodo(desde, por);
  while (p <= fin && lista.length < 5000) {
    lista.push(p);
    const t = aFecha(p);
    p = por === "mes" ? aTexto(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1, 12))) : aTexto(new Date(t.getTime() + (por === "semana" ? 7 : 1) * DIA_MS));
  }
  return lista;
}

export function etiquetaPeriodo(p: string, por: Por, variosAnios: boolean): string {
  const t = aFecha(p);
  const mes = MESES[t.getUTCMonth()];
  if (por === "mes") return variosAnios ? `${mes} ${String(t.getUTCFullYear()).slice(2)}` : mes;
  return `${t.getUTCDate()} ${mes}${variosAnios && por === "semana" && t.getUTCMonth() === 0 && t.getUTCDate() <= 7 ? ` ${String(t.getUTCFullYear()).slice(2)}` : ""}`;
}

// Cómo se junta la cantidad de Salud en un periodo: las veces se suman; intensidad, horas y valor se promedian
export const promediaCantidad = (c: CategoriaSerie) => c.medida_salud !== "veces";

export function serieRegistros(filas: FilaSerie[], categorias: CategoriaSerie[], desde: string, hasta: string, por: Por, valor: Valor) {
  const lista = periodos(desde, hasta, por);
  const indice = new Map(lista.map((p, i) => [p, i]));
  const variosAnios = desde.slice(0, 4) !== hasta.slice(0, 4);
  const series = categorias.map((c) => {
    const suma = new Array(lista.length).fill(0);
    const cuantos = new Array(lista.length).fill(0);
    const diasVistos = new Set<string>();
    filas.forEach((f) => {
      if (f.categoria_id !== c.id || f.dia < desde || f.dia > hasta) return;
      const i = indice.get(periodo(f.dia, por));
      if (i === undefined) return;
      if (valor === "registros") suma[i] += 1;
      else if (valor === "dias") {
        if (!diasVistos.has(f.dia)) { diasVistos.add(f.dia); suma[i] += 1; }
      }
      else if (valor === "monto") suma[i] += Math.abs(Number(f.monto) || 0);
      else {
        const n = Number(f.cantidad);
        if (!Number.isFinite(n)) return;
        suma[i] += n;
        cuantos[i] += 1;
      }
    });
    const promedio = valor === "cantidad" && promediaCantidad(c);
    // Un promedio sin registros no es 0: queda vacío y la línea se corta ahí
    const valores = suma.map((s, i) => promedio ? (cuantos[i] ? Math.round((s / cuantos[i]) * 100) / 100 : null) : Math.round(s * 100) / 100);
    return { nombre: c.nombre, valores };
  });
  // La primera semana o mes se nombra desde el día que se pidió (no "31 ago" si se pidió desde el 1 de septiembre)
  return { etiquetas: lista.map((p, i) => etiquetaPeriodo(i === 0 && por !== "mes" && p < desde ? desde : p, por, variosAnios)), series };
}

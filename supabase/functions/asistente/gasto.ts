// Cómo va el gasto en una categoría (o varias de lo mismo) este mes contra los anteriores A ESTA MISMA FECHA, con
// cuánto cerraría y qué es lo que sube en el mes. Cálculo puro (sin base ni IA): el modelo comparaba un mes a medias
// contra meses completos, contaba el mes en que se empezó a registrar y sacaba el cierre a ojo.

export type GastoDia = { dia: string; monto: number; categoria: string }; // monto positivo = gasto
export type DatosGasto = {
  hoy: string;                       // AAAA-MM-DD
  gastos: GastoDia[];                // de las pedidas, todos; de las del total, los de este mes y los 3 anteriores
  pedidas: string[];                 // ids
  enTotal: string[];                 // ids que cuentan en el gasto del mes (sin lo esporádico)
  etiqueta: Record<string, string>;
  primerGasto: string | null;        // primer día con un gasto registrado en la app
  primeroPedidas: string | null;     // primer día con un gasto en las categorías pedidas
  recurrente?: Recurrente | null;    // el patrón que la app detectó (pantalla Recurrentes), si lo tiene
  conGrafica?: boolean;              // las cifras de cada mes ya se ven en las barras: no van en el texto
};

// seguidos: cuántas veces ha caído a ese ritmo; puede haber huecos en medio, así que no se dice "seguidas"
export type Recurrente = { cada_dias: number; siguiente: string; seguidos: number; monto: number };

// El ritmo de un gasto con los mismos cortes y nombres que `describirRecurrencia` de dashboard.html: si cambian allá,
// cambian aquí. `cada` es de cuánto en cuánto se parte la gráfica.
type Ritmo = { unidad: "dias" | "semana" | "quincena" | "meses" | "anio"; cada: number; es: string; por: string };
export function ritmoDe(dias: number): Ritmo {
  if (dias >= 6 && dias <= 8) return { unidad: "semana", cada: 1, es: "semanal", por: "semana" };
  if (dias >= 14 && dias <= 16) return { unidad: "quincena", cada: 1, es: "quincenal", por: "quincena" };
  if (dias >= 28 && dias <= 32) return { unidad: "meses", cada: 1, es: "mensual", por: "mes" };
  if (dias >= 360) return { unidad: "anio", cada: 1, es: "anual", por: "año" };
  const es = dias === 1 ? "de todos los días" : `de cada ~${dias} días`;
  // Más de un mes se parte en meses enteros (cada ~61 días = de dos en dos); menos, en bloques de esos días
  if (dias > 32) { const k = Math.max(1, Math.round(dias / 30.44)); return { unidad: "meses", cada: k, es, por: k === 1 ? "mes" : `${k} meses` }; }
  return { unidad: "dias", cada: dias, es, por: dias === 1 ? "día" : `${dias} días` };
}

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const nombreMes = (m: string) => MESES[Number(m.slice(5, 7)) - 1];
const pesos = (v: number) => `${Math.round(v) < 0 ? "−" : ""}$${Math.abs(Math.round(v)).toLocaleString("en-US")}`;
const lista = (xs: string[]) => xs.length > 1 ? `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}` : xs[0] ?? "";
const veces = (n: number) => n === 1 ? "1 vez" : `${n} veces`;
const diasDe = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();

// Los 3 meses anteriores, del más reciente al más viejo
export function mesesPrevios(hoy: string): string[] {
  return [1, 2, 3].map((k) => new Date(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)) - 1 - k, 1)).toISOString().slice(0, 7));
}

// Con cuáles se puede comparar: sin los de antes de empezar a registrar ni el mes en que se empezó ya avanzado (después
// del día 3). Si no queda ninguno, se devuelven todos: es lo único que hay. La misma regla está en `mesesComparables`
// de dashboard.html: si cambia una, cambia la otra.
export function mesesComparables(previos: string[], primerGasto: string | null): string[] {
  if (!primerGasto) return previos;
  const mes = primerGasto.slice(0, 7), dia = Number(primerGasto.slice(8, 10));
  const buenos = previos.filter((m) => m > mes || (m === mes && dia <= 3));
  return buenos.length ? buenos : previos;
}

export function comoVaGasto(d: DatosGasto) {
  const mes = d.hoy.slice(0, 7), dia = Number(d.hoy.slice(8, 10));
  const pedidas = new Set(d.pedidas), enTotal = new Set(d.enTotal);
  const comparables = mesesComparables(mesesPrevios(d.hoy), d.primerGasto);
  // Una categoría más nueva sólo se compara desde el mes en que apareció
  const desde = d.primeroPedidas?.slice(0, 7) ?? mes;
  const meses = comparables.filter((m) => m >= desde);
  const incompleto = d.primerGasto && meses.includes(d.primerGasto.slice(0, 7)) && Number(d.primerGasto.slice(8, 10)) > 3 ? d.primerGasto : null;

  // Todos los meses de la categoría, para la gráfica y su promedio: lo normal sale sólo de los 3 recientes, como en el
  // saludo y el pronóstico. Sin el mes en que se empezó a registrar a medias (salvo que sea lo único que hay)
  const aMedias = d.primerGasto && Number(d.primerGasto.slice(8, 10)) > 3 ? d.primerGasto.slice(0, 7) : null;
  const historial: string[] = [];
  for (let k = 1; ; k++) {
    const m = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1 - k, 1)).toISOString().slice(0, 7);
    if (m < desde || k > 600) break;
    if (m !== aMedias || meses.includes(m)) historial.push(m);
  }

  const sumar = (ids: Set<string>, m: string, hasta = 31) => {
    const xs = d.gastos.filter((g) => ids.has(g.categoria) && g.dia.slice(0, 7) === m && Number(g.dia.slice(8, 10)) <= hasta);
    // Un reembolso baja el total, pero no es una vez que se gastó
    return { total: xs.reduce((t, g) => t + g.monto, 0), n: xs.filter((g) => g.monto > 0).length };
  };
  const prom = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
  const lleva = sumar(pedidas, mes, dia);
  const filas = meses.map((m) => ({ mes: m, aFecha: sumar(pedidas, m, dia), completo: sumar(pedidas, m) }));
  const todas = historial.map((m) => ({ mes: m, aFecha: sumar(pedidas, m, dia), completo: sumar(pedidas, m) }));
  const normalFecha = prom(filas.map((f) => f.aFecha.total)), normalMes = prom(filas.map((f) => f.completo.total));
  const diferencia = lleva.total - normalFecha;
  // Con cuánto cerraría: si es recurrente, con los pagos que tocan de aquí a fin de mes (el promedio contaba dos veces uno
  // mensual que ya se pagó); si no, con lo que suele gastar en estos días que faltan
  const rec = d.recurrente && d.recurrente.cada_dias > 0 && d.recurrente.monto > 0 ? d.recurrente : null;
  const finMes = `${mes}-${diasDe(mes)}`, proximo = rec && rec.siguiente > d.hoy ? rec.siguiente : d.hoy;
  const porPagar = rec && proximo <= finMes ? Math.floor((Date.parse(finMes) - Date.parse(proximo)) / 86_400_000 / rec.cada_dias) + 1 : 0;
  const cierre = lleva.total + (rec ? porPagar * rec.monto : normalMes - normalFecha);
  const hayComparacion = filas.length > 0 && (normalMes > 0 || lleva.total > 0);
  const parecido = Math.abs(diferencia) <= Math.max(normalFecha * 0.1, 1);

  // La última vez y cada cuánto, contado entre días distintos de los meses recientes
  const dias = [...new Set(d.gastos.filter((g) => pedidas.has(g.categoria) && g.monto > 0 && g.dia <= d.hoy && g.dia.slice(0, 7) >= (meses.at(-1) ?? mes)).map((g) => g.dia))].sort();
  const n = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
  const ultimo = dias.at(-1) ?? null;
  const hace = ultimo ? n(ultimo, d.hoy) : null;
  const cadaDias = dias.length >= 3 ? Math.round(n(dias[0], dias.at(-1)!) / (dias.length - 1)) : null;

  // El mes entero y lo que más sube, para no contestar "son otras categorías" sin decir cuáles
  const totalMes = sumar(enTotal, mes, dia).total;
  const totalNormal = prom(comparables.map((m) => sumar(enTotal, m, dia).total));
  const mesArriba = totalNormal > 0 && totalMes > totalNormal * 1.1;
  const suben = d.enTotal.map((id) => {
    const uno = new Set([id]);
    const llevas = sumar(uno, mes, dia).total, normal = prom(comparables.map((m) => sumar(uno, m, dia).total));
    return { id, categoria: d.etiqueta[id] ?? id, llevas, normal, sube: llevas - normal };
  }).filter((x) => x.sube >= Math.max(100, x.normal * 0.1)).sort((a, b) => b.sube - a.sube).slice(0, 3);

  const nombre = lista(d.pedidas.map((id) => d.etiqueta[id] ?? id));
  // Un párrafo por idea: cómo va, contra qué se compara, y el panorama
  const parrafos: string[][] = [[], [], []];
  let textos = parrafos[0];
  const cuandoFue = hace === null ? "" : hace === 0 ? "hoy" : hace === 1 ? "ayer" : `hace ${hace} días`;
  textos.push(lleva.n
    ? `En ${nombre} llevas **${pesos(lleva.total)}** este mes (${veces(lleva.n)}${cuandoFue ? `; la última, ${cuandoFue}` : ""}).`
    : `En ${nombre} no llevas gastos este mes${cuandoFue ? ` (la última vez fue ${cuandoFue})` : ""}.`);
  if (d.recurrente && d.recurrente.cada_dias > 0) {
    const r = d.recurrente, ritmo = ritmoDe(r.cada_dias), falta = n(d.hoy, r.siguiente);
    const monto = r.monto > 0 ? `, de unos ${pesos(r.monto)}` : "";
    textos.push(`Es un gasto **${ritmo.es}**${r.seguidos > 1 ? ` (${r.seguidos} veces a ese ritmo)` : ""}: ` + (falta < 0
      ? `el siguiente se esperaba ${falta === -1 ? "ayer" : `hace ${-falta} días`}${monto}, y no está registrado.`
      : `el siguiente se espera ${falta === 0 ? "hoy" : falta === 1 ? "mañana" : `en ${falta} días`}${monto}.`));
  }
  textos = parrafos[1];
  if (hayComparacion) {
    const porMes = filas.map((f) => `${nombreMes(f.mes)} ${pesos(f.aFecha.total)}`).join(", ");
    // El 31 (o el último día) ya se compara con los meses completos
    const enteros = filas.every((f) => dia >= diasDe(f.mes));
    if (!lleva.total && !normalFecha) textos.push("A esta fecha tampoco llevabas nada en los meses anteriores.");
    else textos.push((filas.length > 1
      ? `${enteros ? "En" : `Al día ${dia} de`} los ${filas.length} meses anteriores ${enteros ? "gastaste" : "llevabas"} en promedio **${pesos(normalFecha)}**${d.conGrafica ? "" : ` (${porMes})`}`
      : `${enteros ? "En" : `Al día ${dia} de`} ${nombreMes(filas[0].mes)} ${enteros ? "gastaste" : "llevabas"} **${pesos(normalFecha)}**`) +
      (parecido ? ": vas igual que siempre." : `: vas **${pesos(Math.abs(diferencia))} ${diferencia > 0 ? "arriba" : "abajo"}**.`));
    if (incompleto) textos.push(`Ojo: ${nombreMes(incompleto)} está incompleto, empezaste a registrar el ${Number(incompleto.slice(8, 10))}.`);
    if (dia < diasDe(mes) && Math.round(cierre) > Math.round(lleva.total)) {
      textos.push(`${rec ? `Con lo que se espera de aquí a fin de mes` : "Si lo que falta del mes es como siempre"}, cerrarías cerca de **${pesos(cierre)}**; lo normal son ${pesos(normalMes)} al mes.`);
    }
    textos = parrafos[2];
    if (todas.length > filas.length) {
      const primero = todas.at(-1)!.mes, anio = primero.slice(0, 4) !== mes.slice(0, 4) ? ` de ${primero.slice(0, 4)}` : "";
      textos.push(`Desde ${nombreMes(primero)}${anio} (${todas.length} meses) tu promedio es de **${pesos(prom(todas.map((f) => f.completo.total)))}** al mes.`);
    }
  } else textos.push("Todavía no hay meses anteriores para comparar.");
  textos = parrafos[2];
  if (mesArriba && suben.length) {
    const otras = suben.filter((x) => !pedidas.has(x.id)), esta = suben.length > otras.length;
    const detalle = lista(otras.map((x) => `${x.categoria} (+${pesos(x.sube)})`));
    if (esta) textos.push(`Es de lo que más sube este mes${detalle ? `, junto con ${detalle}` : ""}.`);
    else if (detalle) textos.push(`Lo que más sube este mes: ${detalle}.`);
  }

  const r0 = Math.round;
  return {
    respuesta: parrafos.filter((p) => p.length).map((p) => p.join(" ")).join("\n\n"),
    llevas: r0(lleva.total), veces: lleva.n,
    normal_a_esta_fecha: hayComparacion ? r0(normalFecha) : null, diferencia: hayComparacion ? r0(diferencia) : null,
    normal_del_mes: hayComparacion ? r0(normalMes) : null, cierre_estimado: hayComparacion ? r0(cierre) : null,
    cada_dias: d.recurrente?.cada_dias || cadaDias, ultimo_dia: ultimo,
    promedio_mensual_de_todos: todas.length ? r0(prom(todas.map((f) => f.completo.total))) : null,
    meses_anteriores: todas.map((f) => ({
      mes: f.mes, a_esta_fecha: r0(f.aFecha.total), veces_a_esta_fecha: f.aFecha.n, mes_completo: r0(f.completo.total), veces_mes_completo: f.completo.n,
    })),
    gasto_total_del_mes: { llevas: r0(totalMes), normal_a_esta_fecha: r0(totalNormal) },
    lo_que_mas_sube: suben.map((x) => ({ categoria: x.categoria, llevas: r0(x.llevas), normal_a_esta_fecha: r0(x.normal), sube: r0(x.sube) })),
  };
}

// Las barras de la respuesta, una por mes desde el primero de la categoría: lo gastado a esta fecha y, encima, el resto del mes (en el actual, lo que
// se estima). Sin columnas (app vieja), sólo lo de a esta fecha. null si no hay con qué comparar.
export function graficaGasto(r: ReturnType<typeof comoVaGasto>, hoy: string, titulo: string, columnas: boolean) {
  const dia = Number(hoy.slice(8, 10));
  const corto = (m: string) => { const n = nombreMes(m).slice(0, 3); return n[0].toUpperCase() + n.slice(1); };
  const meses = [...r.meses_anteriores].reverse();
  // Si abarca más de un año, el año va en la primera barra y en cada enero
  const varios = meses.length > 0 && meses[0].mes.slice(0, 4) !== hoy.slice(0, 4);
  const etiqueta = (m: string, i: number) => corto(m) + (varios && (i === 0 || m.slice(5, 7) === "01") ? ` ${m.slice(2, 4)}` : "");
  const aFecha = [...meses.map((m) => m.a_esta_fecha), r.llevas].map((v) => Math.max(0, v));
  const resto = [...meses.map((m) => m.mes_completo - m.a_esta_fecha), (r.cierre_estimado ?? r.llevas) - r.llevas].map((v) => Math.max(0, v));
  if (!meses.length || ![...aFecha, ...resto].some((v) => v > 0)) return null;
  const base = { titulo: titulo.slice(0, 80), formato: "mxn", etiquetas: [...meses.map((m) => m.mes), hoy].map(etiqueta) };
  const alDia = `Al día ${dia}`;
  // La app vieja sólo admite pocas barras: las últimas 12
  if (!columnas) return { ...base, etiquetas: base.etiquetas.slice(-12), subtitulo: `${alDia} de cada mes`, tipo: "barras", series: [{ nombre: alDia, valores: aFecha.slice(-12) }] };
  const falta = resto.at(-1)! > 0;
  return {
    ...base, tipo: "columnas",
    series: [{ nombre: alDia, valores: aFecha }, ...(resto.some((v) => v > 0) ? [{ nombre: "Resto del mes", valores: resto }] : [])],
    ...(falta ? { estimado: true } : {}),
    // La línea punteada: el promedio por mes completo (con un solo mes sería esa misma barra)
    ...(meses.length > 1 && r.promedio_mensual_de_todos ? { promedio: r.promedio_mensual_de_todos } : {}),
  };
}

// Las barras al ritmo del gasto: una por semana si es semanal, por quincena, cada 2 días... La última es el periodo en
// curso y, si el siguiente pago cae en él, lo que se espera va estimado. null si el ritmo es de cada mes (ahí sirve más
// graficaGasto, que compara a la misma fecha) o si todavía no hay dos periodos.
const MAX_BARRAS = 400;
const DIA_MS = 86_400_000;
export function graficaRitmo(d: DatosGasto, titulo: string) {
  const r = d.recurrente;
  if (!r || !(r.cada_dias > 0) || !d.primeroPedidas) return null;
  const { unidad, cada, por } = ritmoDe(r.cada_dias);
  if (unidad === "meses" && cada === 1) return null;
  const texto = (t: number) => new Date(t).toISOString().slice(0, 10);
  const mover = (f: string, dias: number) => texto(Date.parse(f) + dias * DIA_MS);
  const mesMenos = (f: string, k: number) => texto(Date.UTC(Number(f.slice(0, 4)), Number(f.slice(5, 7)) - 1 - k, 1));

  // Los inicios de cada periodo, del actual hacia atrás hasta el que trae el primer gasto
  const lunes = mover(d.hoy, -((new Date(`${d.hoy}T00:00:00Z`).getUTCDay() + 6) % 7));
  let inicio = unidad === "semana" ? lunes : unidad === "quincena" ? `${d.hoy.slice(0, 8)}${d.hoy.slice(8) > "15" ? "16" : "01"}`
    : unidad === "meses" ? mesMenos(d.hoy, cada - 1) : unidad === "anio" ? `${d.hoy.slice(0, 4)}-01-01` : mover(d.hoy, 1 - cada);
  const anterior = (f: string) => unidad === "semana" ? mover(f, -7) : unidad === "dias" ? mover(f, -cada) : unidad === "meses" ? mesMenos(f, cada)
    : unidad === "anio" ? `${Number(f.slice(0, 4)) - 1}-01-01` : f.slice(8) === "16" ? `${f.slice(0, 8)}01` : `${mesMenos(f, 1).slice(0, 8)}16`;
  const fin = unidad === "semana" ? mover(inicio, 6) : unidad === "anio" ? `${d.hoy.slice(0, 4)}-12-31`
    : unidad === "quincena" && inicio.slice(8) === "01" ? `${d.hoy.slice(0, 8)}15` : unidad === "dias" ? d.hoy : `${d.hoy.slice(0, 8)}${diasDe(d.hoy)}`;
  const inicios = [inicio];
  while (inicio > d.primeroPedidas && inicios.length < MAX_BARRAS) inicios.unshift(inicio = anterior(inicio));
  if (inicios.length < 2) return null;

  const totales = new Array(inicios.length).fill(0);
  const pedidas = new Set(d.pedidas);
  for (const g of d.gastos) {
    if (!pedidas.has(g.categoria) || g.dia > d.hoy || g.dia < inicios[0]) continue;
    let a = 0, b = inicios.length - 1;
    while (a < b) { const m = Math.ceil((a + b) / 2); if (inicios[m] <= g.dia) a = m; else b = m - 1; }
    totales[a] += g.monto;
  }
  const valores = totales.map((v) => Math.max(0, Math.round(v)));
  if (!valores.some((v) => v > 0)) return null;

  const corto = (f: string) => nombreMes(f).slice(0, 3);
  const varios = inicios[0].slice(0, 4) !== d.hoy.slice(0, 4);
  const etiquetas = inicios.map((f, i) => {
    if (unidad === "anio") return f.slice(0, 4);
    const anio = varios && (i === 0 || inicios[i - 1].slice(0, 4) !== f.slice(0, 4)) ? ` ${f.slice(2, 4)}` : "";
    return unidad === "meses" ? `${corto(f)}${anio}` : `${Number(f.slice(8, 10))} ${corto(f)}${anio}`;
  });
  const espera = r.monto > 0 && r.siguiente <= fin ? Math.round(r.monto) : 0;
  const previos = totales.slice(0, -1);
  const promedio = Math.round(previos.reduce((a, b) => a + b, 0) / previos.length);
  const nombrePor = unidad === "dias" && cada > 1 ? `Cada ${por}` : `Por ${por}`;
  return {
    titulo: titulo.slice(0, 80), tipo: "columnas", formato: "mxn", etiquetas,
    subtitulo: unidad === "meses" ? `Cada ${por}, desde el mes de abajo` : unidad === "anio" || (unidad === "dias" && cada === 1) ? nombrePor : `${nombrePor}, desde la fecha de abajo`,
    series: [{ nombre: "Gastado", valores }, ...(espera ? [{ nombre: "Se espera", valores: valores.map((_, i) => i === valores.length - 1 ? espera : 0) }] : [])],
    ...(espera ? { estimado: true } : {}),
    // Con un solo periodo anterior, el promedio sería esa misma barra
    ...(previos.length > 1 && promedio > 0 ? { promedio, promedio_por: cada > 1 ? `cada ${por}` : `por ${por}` } : {}),
  };
}

// Las gráficas de gasto que sí van con la respuesta: si el modelo consultó una categoría por error y contestó de otra,
// la de sobra no se enseña; si consultó dos veces la misma, queda la última. Quita la marca `gasto` (sus nombres).
// deno-lint-ignore no-explicit-any
export function graficasDeLaRespuesta(listas: any[], texto: string): any[] {
  const plano = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  // "Lo que más sube: Oxxo" nombra otras categorías sin hablar de ellas
  const cuerpo = plano(texto.split(/(?<=[.\n])/).filter((f) => !/lo que más sub/i.test(f)).join(" "));
  const nombrada = (l: any) => l.gasto.some((n: string) => cuerpo.includes(plano(n)));
  const alguna = listas.some((l) => l.gasto && nombrada(l));
  return listas.filter((l, i) => !l.gasto || ((!alguna || nombrada(l)) && !listas.some((o, j) => j > i && o.gasto && o.gasto.join() === l.gasto.join())))
    .map(({ gasto: _, ...l }) => l);
}

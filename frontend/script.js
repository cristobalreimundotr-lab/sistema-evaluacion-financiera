/**
 * script.js
 * -----------------------------------------------------------------------------
 * Capa de interfaz y lógica de negocio visible:
 * - Login visual y permisos por rol.
 * - Cálculo financiero y motor de recomendación.
 * - Render de KPIs, gráficos, filtros, tabla, modal y exportaciones.
 *
 * La persistencia vive en dataService.js. Este archivo no debe conocer si los
 * datos vienen de localStorage, PHP, Node.js, MySQL o una API REST.
 */

const ESTADOS = ["Aprobado", "Revisar", "Rechazado"];
const RUBROS = ["Servicios", "Construcción", "Comercio", "Industria", "Tecnología", "Transporte"];

const ESTADOS_REVISION = ["Pendiente", "En análisis", "Aprobado final", "Rechazado final"];
const PERMISOS_ROL = {
  Analista: ["evaluate", "save"],
  Supervisor: ["viewAnalysis", "exportPdf", "changeReview"],
  Gerente: ["kpis", "exportCsv", "clearPortfolio", "changeReview"]
};

let ultimaEvaluacion = null;
let graficoRiesgo = null;
let graficoEstado = null;
let graficoMontoRubro = null;
let graficoScoreRubro = null;
let evaluacionModalActual = null;
let sesionActual = dataService.obtenerSesion();

const idsDinero = ["ventas", "costos", "deuda", "patrimonio", "flujo", "monto"];

// -----------------------------------------------------------------------------
// Utilidades de UI y formato
// -----------------------------------------------------------------------------

function $(id) {
  return document.getElementById(id);
}

function obtenerNumero(id) {
  const valor = parseFloat($(id).value);
  return Number.isNaN(valor) ? 0 : valor;
}

function obtenerDinero(id) {
  const valor = $(id).value
    .replace(/\$/g, "")
    .replace(/\./g, "")
    .replace(/,/g, "")
    .replace(/\s/g, "");

  return parseFloat(valor) || 0;
}

function formatoCLP(valor) {
  return valor.toLocaleString("es-CL", {
    style: "currency",
    currency: "CLP",
    maximumFractionDigits: 0
  });
}

function formatoFecha(fechaISO) {
  if (!fechaISO) return "Sin fecha";

  return new Date(fechaISO).toLocaleDateString("es-CL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
}

function formatoFechaHora(fechaISO) {
  if (!fechaISO) return "Sin fecha";

  return new Date(fechaISO).toLocaleString("es-CL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function normalizarRut(rut) {
  return String(rut || "").toLowerCase().replace(/[^0-9k]/g, "");
}

// -----------------------------------------------------------------------------
// Adaptadores de datos usados por la UI
// -----------------------------------------------------------------------------

async function obtenerHistorial() {
  return dataService.obtenerEvaluaciones();
}

// Compatibilidad interna: mantiene el nombre anterior, pero delega en dataService.
async function guardarHistorial(historial) {
  await dataService.limpiarEvaluaciones();
  await Promise.all(historial.map((evaluacion) => dataService.guardarEvaluacion(evaluacion)));
}

function obtenerBitacora() {
  return dataService.obtenerBitacora();
}

function guardarBitacora(bitacora) {
  dataService.guardarBitacora(bitacora);
}

// -----------------------------------------------------------------------------
// Seguridad visual, roles y bitácora operativa
// -----------------------------------------------------------------------------

function tienePermiso(permiso) {
  if (!sesionActual) return false;
  return (PERMISOS_ROL[sesionActual.rol] || []).includes(permiso);
}

function requerirPermiso(permiso, mensaje) {
  if (tienePermiso(permiso)) return true;
  alert(mensaje || "Tu rol no tiene permisos para realizar esta acción.");
  return false;
}

function registrarAccion(accion) {
  const bitacora = obtenerBitacora();
  const usuario = sesionActual
    ? `${sesionActual.usuario} / ${sesionActual.rol}`
    : "Sistema / Sin sesión";

  bitacora.unshift({
    fecha: new Date().toISOString(),
    usuario,
    accion
  });

  guardarBitacora(bitacora);
  renderBitacora();
}

async function iniciarSesion() {
  sesionActual = {
    usuario: $("usuarioLogin").value.trim() || "Usuario interno",
    rol: $("rolLogin").value
  };

  dataService.guardarSesion(sesionActual);
  await aplicarSesion();
  registrarAccion("Inicio de sesión");
}

async function cerrarSesion() {
  registrarAccion("Cierre o cambio de sesión");
  sesionActual = null;
  dataService.limpiarSesion();
  await aplicarSesion();
}

async function aplicarSesion() {
  const loginScreen = $("loginScreen");
  const sessionInfo = $("sessionInfo");

  if (loginScreen) {
    loginScreen.classList.toggle("is-hidden", Boolean(sesionActual));
  }

  if (sessionInfo) {
    sessionInfo.textContent = sesionActual
      ? `${sesionActual.usuario} · ${sesionActual.rol}`
      : "Sin usuario";
  }

  document.querySelectorAll("[data-permission]").forEach((elemento) => {
    const permiso = elemento.dataset.permission;
    const permitido = tienePermiso(permiso);

    if (elemento.tagName === "BUTTON" || elemento.tagName === "SELECT") {
      elemento.disabled = !permitido;
    }

    elemento.classList.toggle("is-disabled", !permitido);
    elemento.hidden = !permitido;
  });

  await renderHistorial();
  renderBitacora();
}

function renderBitacora() {
  const tabla = $("tablaBitacora");
  if (!tabla) return;

  const bitacora = obtenerBitacora();

  if (bitacora.length === 0) {
    tabla.innerHTML = `
      <tr>
        <td class="empty-state" colspan="3">No hay acciones registradas.</td>
      </tr>
    `;
    return;
  }

  tabla.innerHTML = bitacora
    .slice(0, 25)
    .map((item) => `
      <tr>
        <td>${formatoFechaHora(item.fecha)}</td>
        <td>${item.usuario}</td>
        <td>${item.accion}</td>
      </tr>
    `)
    .join("");
}

// -----------------------------------------------------------------------------
// Lectura de formulario y motor financiero
// -----------------------------------------------------------------------------

function leerDatosEmpresa() {
  return {
    empresa: $("empresa").value.trim() || "Sin nombre",
    rut: $("rut").value.trim() || "Sin RUT",
    rubro: $("rubro").value,
    analista: $("analista").value.trim() || "Sin asignar",
    ventas: obtenerDinero("ventas"),
    costos: obtenerDinero("costos"),
    deuda: obtenerDinero("deuda"),
    patrimonio: obtenerDinero("patrimonio"),
    flujo: obtenerDinero("flujo"),
    monto: obtenerDinero("monto"),
    plazo: obtenerNumero("plazo"),
    tasa: obtenerNumero("tasa")
  };
}

function calcularCuota(monto, tasaMensual, plazo) {
  const tasa = tasaMensual / 100;

  if (monto <= 0 || plazo <= 0) return 0;
  if (tasa === 0) return monto / plazo;

  return (monto * tasa * Math.pow(1 + tasa, plazo)) / (Math.pow(1 + tasa, plazo) - 1);
}

function calcularIndicadores(datos) {
  const utilidad = datos.ventas - datos.costos;
  const margen = datos.ventas > 0 ? (utilidad / datos.ventas) * 100 : 0;
  const endeudamiento = datos.patrimonio > 0 ? (datos.deuda / datos.patrimonio) * 100 : 0;
  const cuota = calcularCuota(datos.monto, datos.tasa, datos.plazo);
  const capacidadPago = cuota > 0 ? (datos.flujo / cuota) * 100 : 0;

  return { utilidad, margen, endeudamiento, cuota, capacidadPago };
}

function calcularScore(indicadores) {
  let score = 0;

  if (indicadores.margen >= 25) score += 30;
  else if (indicadores.margen >= 15) score += 20;
  else if (indicadores.margen >= 5) score += 10;

  if (indicadores.endeudamiento <= 50) score += 25;
  else if (indicadores.endeudamiento <= 100) score += 15;
  else if (indicadores.endeudamiento <= 150) score += 5;

  if (indicadores.capacidadPago >= 200) score += 35;
  else if (indicadores.capacidadPago >= 130) score += 25;
  else if (indicadores.capacidadPago >= 100) score += 10;

  if (indicadores.utilidad > 0) score += 10;

  return score;
}

function obtenerDecision(score) {
  if (score >= 75) {
    return {
      estado: "Aprobado",
      riesgo: "Riesgo bajo",
      texto: "APROBADO: la empresa presenta buena capacidad financiera."
    };
  }

  if (score >= 50) {
    return {
      estado: "Revisar",
      riesgo: "Riesgo medio",
      texto: "REVISAR: la empresa requiere análisis adicional."
    };
  }

  return {
    estado: "Rechazado",
    riesgo: "Riesgo alto",
    texto: "RECHAZADO: la empresa presenta alto riesgo financiero."
  };
}

function obtenerRecomendacion(indicadores, decisionData) {
  if (
    decisionData.estado === "Aprobado" &&
    indicadores.capacidadPago >= 180 &&
    indicadores.endeudamiento <= 70
  ) {
    return "Empresa con buena capacidad de pago y bajo endeudamiento.";
  }

  if (indicadores.margen < 8 && indicadores.endeudamiento > 120) {
    return "Alto riesgo por bajo margen y alta deuda.";
  }

  if (indicadores.capacidadPago < 130 && decisionData.estado !== "Rechazado") {
    return "Requiere revisión por flujo ajustado.";
  }

  if (decisionData.estado === "Aprobado") {
    return "Perfil financiero consistente, sujeto a validación documental y comportamiento de pago.";
  }

  if (decisionData.estado === "Revisar") {
    return "Requiere análisis complementario de flujo, garantías y concentración de ingresos.";
  }

  return "Alto riesgo por debilidad financiera y baja holgura de pago.";
}

// -----------------------------------------------------------------------------
// Modelo de evaluación y compatibilidad con registros históricos
// -----------------------------------------------------------------------------

function claseEstado(estado) {
  return String(estado || "").toLowerCase();
}

function claseRiesgo(riesgo) {
  if (riesgo === "Riesgo bajo") return "bajo";
  if (riesgo === "Riesgo medio") return "medio";
  return "alto";
}

function crearEvaluacion(datos, indicadores, score, decisionData) {
  return {
    id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    empresa: datos.empresa,
    rut: datos.rut,
    rubro: datos.rubro,
    analista: datos.analista,
    ventas: datos.ventas,
    costos: datos.costos,
    deuda: datos.deuda,
    patrimonio: datos.patrimonio,
    flujo: datos.flujo,
    monto: datos.monto,
    plazo: datos.plazo,
    tasa: datos.tasa,
    utilidad: indicadores.utilidad,
    margen: indicadores.margen,
    endeudamiento: indicadores.endeudamiento,
    cuota: indicadores.cuota,
    capacidadPago: indicadores.capacidadPago,
    score,
    estado: decisionData.estado,
    riesgo: decisionData.riesgo,
    estadoRevision: "Pendiente",
    recomendacion: obtenerRecomendacion(indicadores, decisionData),
    fecha: new Date().toISOString()
  };
}

function normalizarEvaluacion(item) {
  if (!item) return null;

  const margen = Number(item.margen || 0);
  const endeudamiento = Number(item.endeudamiento || 0);
  const cuota = Number(item.cuota || 0);
  const capacidadPago = Number(item.capacidadPago || item.capacidad || 0);
  const utilidad = Number(item.utilidad || 0);
  const score = Number(item.score || 0);
  const decisionData = obtenerDecision(score);
  const indicadores = { margen, endeudamiento, cuota, capacidadPago, utilidad };

  return {
    id: item.id || `${normalizarRut(item.rut)}-${item.empresa || "sin-nombre"}-${item.score || 0}-${item.monto || 0}`,
    empresa: item.empresa || "Sin nombre",
    rut: item.rut || "Sin RUT",
    rubro: item.rubro || "Sin rubro",
    analista: item.analista || "Sin asignar",
    ventas: Number(item.ventas || 0),
    costos: Number(item.costos || 0),
    deuda: Number(item.deuda || 0),
    patrimonio: Number(item.patrimonio || 0),
    flujo: Number(item.flujo || 0),
    monto: Number(item.monto || 0),
    plazo: Number(item.plazo || 0),
    tasa: Number(item.tasa || 0),
    utilidad,
    margen,
    endeudamiento,
    cuota,
    capacidadPago,
    score,
    estado: item.estado || decisionData.estado,
    riesgo: item.riesgo || decisionData.riesgo,
    estadoRevision: item.estadoRevision || "Pendiente",
    recomendacion: item.recomendacion || obtenerRecomendacion(indicadores, decisionData),
    fecha: item.fecha || null
  };
}

async function obtenerCarteraOrdenada() {
  const historial = await obtenerHistorial();

  return historial
    .map(normalizarEvaluacion)
    .filter(Boolean)
    .sort((a, b) => b.score - a.score);
}

function renderResultado(indicadores, score, decisionData) {
  $("utilidad").textContent = formatoCLP(indicadores.utilidad);
  $("margen").textContent = `${indicadores.margen.toFixed(1)}%`;
  $("endeudamiento").textContent = `${indicadores.endeudamiento.toFixed(1)}%`;
  $("cuota").textContent = formatoCLP(indicadores.cuota);
  $("capacidad").textContent = `${indicadores.capacidadPago.toFixed(1)}%`;
  $("score").textContent = score;
  $("estadoScore").textContent = decisionData.riesgo;

  const decision = $("decision");
  decision.className = `decision ${claseEstado(decisionData.estado)}`;
  decision.textContent = decisionData.texto;
}

// -----------------------------------------------------------------------------
// Acciones principales de evaluación y gestión de cartera
// -----------------------------------------------------------------------------

function calcular() {
  if (!requerirPermiso("evaluate", "Solo el rol Analista puede evaluar empresas.")) return;

  const datos = leerDatosEmpresa();
  const indicadores = calcularIndicadores(datos);
  const score = calcularScore(indicadores);
  const decisionData = obtenerDecision(score);

  renderResultado(indicadores, score, decisionData);
  ultimaEvaluacion = crearEvaluacion(datos, indicadores, score, decisionData);
  registrarAccion(`Evaluó empresa ${ultimaEvaluacion.empresa} (${ultimaEvaluacion.rut})`);
}

async function guardarEvaluacion() {
  if (!requerirPermiso("save", "Solo el rol Analista puede guardar evaluaciones.")) return;

  if (!ultimaEvaluacion) {
    alert("Primero debes evaluar una empresa.");
    return;
  }

  await dataService.guardarEvaluacion(ultimaEvaluacion);

  await renderDashboard();
  registrarAccion(`Guardó evaluación de ${ultimaEvaluacion.empresa} con score ${ultimaEvaluacion.score}`);
  alert("Evaluación guardada correctamente.");
}

async function eliminarEvaluacion(id) {
  if (!requerirPermiso("clearPortfolio", "Solo el rol Gerente puede eliminar registros de cartera.")) return;

  const historial = await obtenerHistorial();
  const item = normalizarEvaluacion(historial.find((evaluacion) => String(evaluacion.id) === String(id)));
  await dataService.eliminarEvaluacion(id);
  await renderDashboard();
  registrarAccion(`Eliminó evaluación individual${item ? ` de ${item.empresa}` : ""}`);
}

async function limpiarCartera() {
  if (!requerirPermiso("clearPortfolio", "Solo el rol Gerente puede limpiar la cartera.")) return;

  const historial = await obtenerHistorial();

  if (historial.length === 0) {
    alert("No hay evaluaciones guardadas para limpiar.");
    return;
  }

  const confirmar = confirm("¿Seguro que deseas borrar toda la cartera evaluada? Esta acción no se puede deshacer.");

  if (!confirmar) return;

  await dataService.limpiarEvaluaciones();
  ultimaEvaluacion = null;
  evaluacionModalActual = null;
  cerrarAnalisis();
  await renderDashboard();
  registrarAccion("Limpió toda la cartera evaluada");
}

function filtrarHistorial(historial) {
  const filtroRut = normalizarRut($("buscadorRut").value);
  const filtroEstado = $("filtroEstado").value;
  const filtroRubro = $("filtroRubro").value;

  return historial.filter((item) => {
    const coincideRut = !filtroRut || normalizarRut(item.rut).includes(filtroRut);
    const coincideEstado = !filtroEstado || item.estado === filtroEstado;
    const coincideRubro = !filtroRubro || item.rubro === filtroRubro;

    return coincideRut && coincideEstado && coincideRubro;
  });
}

function obtenerIndiceOriginal(itemNormalizado) {
  return itemNormalizado.id;
}

function renderEstadoRevision(item, indexReal) {
  const opciones = ESTADOS_REVISION.map((estado) => `
    <option value="${estado}" ${item.estadoRevision === estado ? "selected" : ""}>${estado}</option>
  `).join("");
  const disabled = tienePermiso("changeReview") ? "" : "disabled";

  return `
    <select class="review-select" onchange="actualizarEstadoRevision(${indexReal}, this.value)" ${disabled}>
      ${opciones}
    </select>
  `;
}

async function actualizarEstadoRevision(id, estadoRevision) {
  if (!requerirPermiso("changeReview", "Tu rol no puede cambiar el estado de revisión.")) return;

  const historial = await obtenerHistorial();
  const item = normalizarEvaluacion(historial.find((evaluacion) => String(evaluacion.id) === String(id)));

  if (!item) return;

  await dataService.actualizarEstadoEvaluacion(id, { estadoRevision });
  await renderDashboard();
  registrarAccion(`Cambió revisión de ${item.empresa} a ${estadoRevision}`);
}

async function renderHistorial() {
  const cartera = await obtenerCarteraOrdenada();
  const carteraFiltrada = filtrarHistorial(cartera);
  const tabla = $("tablaHistorial");

  if (carteraFiltrada.length === 0) {
    tabla.innerHTML = `
      <tr>
        <td class="empty-state" colspan="12">No hay evaluaciones para mostrar.</td>
      </tr>
    `;
    return;
  }

  tabla.innerHTML = carteraFiltrada
    .map((item) => {
      const indexReal = obtenerIndiceOriginal(item);
      const idSeguro = JSON.stringify(indexReal);
      const ranking = cartera.findIndex((registro) => registro.id === item.id) + 1;
      const riesgoClase = claseRiesgo(item.riesgo);

      return `
        <tr>
          <td><strong class="rank">#${ranking}</strong></td>
          <td>${item.empresa}</td>
          <td>${item.rut}</td>
          <td>${item.rubro}</td>
          <td>${item.analista}</td>
          <td>${formatoCLP(item.monto)}</td>
          <td><strong>${item.score}</strong></td>
          <td>${formatoFecha(item.fecha)}</td>
          <td><span class="traffic-light ${riesgoClase}"></span>${item.riesgo}</td>
          <td>${renderEstadoRevision(item, idSeguro)}</td>
          <td><span class="badge ${claseEstado(item.estado)}">${item.estado}</span></td>
          <td>
            <div class="row-actions">
              <button class="btn-view" onclick="verAnalisis(${indexReal})">Ver análisis</button>
              <button class="btn-delete" onclick="eliminarEvaluacion(${idSeguro})" ${tienePermiso("clearPortfolio") ? "" : "disabled"}>Eliminar</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");
}

// -----------------------------------------------------------------------------
// Exportación de cartera CSV
// -----------------------------------------------------------------------------

function limpiarCSV(valor) {
  return `"${String(valor ?? "").replace(/"/g, '""')}"`;
}

async function exportarCarteraCSV() {
  if (!requerirPermiso("exportCsv", "Solo el rol Gerente puede exportar la cartera CSV.")) return;

  const cartera = await obtenerCarteraOrdenada();

  if (cartera.length === 0) {
    alert("No hay evaluaciones guardadas para exportar.");
    return;
  }

  const encabezados = [
    "Ranking",
    "Empresa",
    "RUT",
    "Rubro",
    "Analista",
    "Fecha evaluacion",
    "Ventas",
    "Costos",
    "Utilidad",
    "Deuda",
    "Patrimonio",
    "Endeudamiento",
    "Flujo caja",
    "Cuota estimada",
    "Capacidad pago",
    "Monto solicitado",
    "Score",
    "Riesgo",
    "Estado revision",
    "Estado",
    "Recomendacion"
  ];

  const filas = cartera.map((item, index) => [
    index + 1,
    item.empresa,
    item.rut,
    item.rubro,
    item.analista,
    formatoFecha(item.fecha),
    item.ventas,
    item.costos,
    item.utilidad,
    item.deuda,
    item.patrimonio,
    `${item.endeudamiento.toFixed(1)}%`,
    item.flujo,
    item.cuota,
    `${item.capacidadPago.toFixed(1)}%`,
    item.monto,
    item.score,
    item.riesgo,
    item.estadoRevision,
    item.estado,
    item.recomendacion
  ]);

  const contenido = [encabezados, ...filas]
    .map((fila) => fila.map(limpiarCSV).join(";"))
    .join("\n");
  const blob = new Blob([`\uFEFF${contenido}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = `cartera-evaluaciones-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  registrarAccion("Exportó cartera completa en CSV");
}

// -----------------------------------------------------------------------------
// KPIs y gráficos Chart.js
// -----------------------------------------------------------------------------

function renderKPIs(historial) {
  const total = historial.length;
  const montoTotal = historial.reduce((acum, item) => acum + Number(item.monto || 0), 0);
  const scorePromedio = total
    ? historial.reduce((acum, item) => acum + Number(item.score || 0), 0) / total
    : 0;
  const aprobados = historial.filter((item) => item.estado === "Aprobado").length;
  const altoRiesgo = historial.filter((item) => item.estado === "Rechazado").length;
  const tasaAprobacion = total ? (aprobados / total) * 100 : 0;

  $("kpiTotal").textContent = total;
  $("kpiMonto").textContent = formatoCLP(montoTotal);
  $("kpiScore").textContent = scorePromedio.toFixed(1);
  $("kpiAprobacion").textContent = `${tasaAprobacion.toFixed(0)}%`;
  $("kpiAltoRiesgo").textContent = altoRiesgo;
}

// -----------------------------------------------------------------------------
// KPIs y gráficos Chart.js
// -----------------------------------------------------------------------------

function contarEstados(historial) {
  return ESTADOS.map((estado) => historial.filter((item) => item.estado === estado).length);
}

function agruparPorRubro(historial) {
  const rubros = [...new Set([...RUBROS, ...historial.map((item) => item.rubro)])].filter(Boolean);

  return rubros.map((rubro) => {
    const registros = historial.filter((item) => item.rubro === rubro);
    const monto = registros.reduce((acum, item) => acum + Number(item.monto || 0), 0);
    const score = registros.length
      ? registros.reduce((acum, item) => acum + Number(item.score || 0), 0) / registros.length
      : 0;

    return { rubro, monto, score, total: registros.length };
  });
}

function crearOActualizarGrafico(instancia, canvasId, config) {
  const canvas = $(canvasId);

  if (!canvas || typeof Chart === "undefined") return instancia;

  if (instancia) {
    instancia.data = config.data;
    instancia.options = config.options;
    instancia.update();
    return instancia;
  }

  return new Chart(canvas, config);
}

function renderGrafico(historial) {
  graficoEstado = renderGraficoEstado(historial);
  graficoRiesgo = graficoEstado;
  graficoMontoRubro = renderGraficoMontoRubro(historial);
  graficoScoreRubro = renderGraficoScoreRubro(historial);
}

function renderGraficoEstado(historial) {
  return crearOActualizarGrafico(graficoEstado, "graficoEstado", {
    type: "doughnut",
    data: {
      labels: ESTADOS,
      datasets: [
        {
          data: contarEstados(historial),
          backgroundColor: ["#17633a", "#b88722", "#a12828"],
          borderColor: "#ffffff",
          borderWidth: 3,
          hoverOffset: 8
        }
      ]
    },
    options: {
      cutout: "64%",
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: "bottom",
          labels: {
            boxWidth: 12,
            color: "#172033",
            font: { size: 12, weight: "bold" }
          }
        }
      }
    }
  });
}

function renderGraficoMontoRubro(historial) {
  const datos = agruparPorRubro(historial);

  return crearOActualizarGrafico(graficoMontoRubro, "graficoMontoRubro", {
    type: "bar",
    data: {
      labels: datos.map((item) => item.rubro),
      datasets: [
        {
          label: "Monto solicitado",
          data: datos.map((item) => item.monto),
          backgroundColor: "#0f3a63",
          borderRadius: 6
        }
      ]
    },
    options: {
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (context) => formatoCLP(context.raw)
          }
        }
      },
      scales: {
        y: {
          ticks: {
            callback: (value) => formatoCLP(value)
          }
        }
      }
    }
  });
}

function renderGraficoScoreRubro(historial) {
  const datos = agruparPorRubro(historial);

  return crearOActualizarGrafico(graficoScoreRubro, "graficoScoreRubro", {
    type: "bar",
    data: {
      labels: datos.map((item) => item.rubro),
      datasets: [
        {
          label: "Score promedio",
          data: datos.map((item) => Number(item.score.toFixed(1))),
          backgroundColor: "#b88722",
          borderRadius: 6
        }
      ]
    },
    options: {
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false }
      },
      scales: {
        y: {
          min: 0,
          max: 100
        }
      }
    }
  });
}

async function renderDashboard() {
  try {
    const historial = await obtenerCarteraOrdenada();
    renderKPIs(historial);
    await renderHistorial();
    renderGrafico(historial);
  } catch (error) {
    console.warn(error.message);
    renderKPIs([]);
    renderGrafico([]);
  }
}

function crearItemModal(label, value) {
  return `
    <div class="modal-item">
      <span>${label}</span>
      <strong>${value}</strong>
    </div>
  `;
}

function crearFilaInforme(label, value) {
  return `
    <tr>
      <th>${label}</th>
      <td>${value}</td>
    </tr>
  `;
}

function crearHTMLInformePDF(item) {
  const filas = [
    crearFilaInforme("Empresa", item.empresa),
    crearFilaInforme("RUT", item.rut),
    crearFilaInforme("Rubro", item.rubro),
    crearFilaInforme("Analista responsable", item.analista),
    crearFilaInforme("Fecha de evaluación", formatoFecha(item.fecha)),
    crearFilaInforme("Ventas", formatoCLP(item.ventas)),
    crearFilaInforme("Costos", formatoCLP(item.costos)),
    crearFilaInforme("Utilidad", formatoCLP(item.utilidad)),
    crearFilaInforme("Deuda", formatoCLP(item.deuda)),
    crearFilaInforme("Patrimonio", formatoCLP(item.patrimonio)),
    crearFilaInforme("Endeudamiento", `${item.endeudamiento.toFixed(1)}%`),
    crearFilaInforme("Flujo de caja", formatoCLP(item.flujo)),
    crearFilaInforme("Cuota estimada", formatoCLP(item.cuota)),
    crearFilaInforme("Capacidad de pago", `${item.capacidadPago.toFixed(1)}%`),
    crearFilaInforme("Score financiero", item.score),
    crearFilaInforme("Estado de revisión", item.estadoRevision),
    crearFilaInforme("Estado final", item.estado),
    crearFilaInforme("Recomendación automática", item.recomendacion)
  ].join("");

  return `
    <!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8">
      <title>Informe financiero - ${item.empresa}</title>
      <style>
        body { margin: 0; padding: 34px; color: #172033; font-family: Arial, Helvetica, sans-serif; }
        .header { border-bottom: 4px solid #b88722; margin-bottom: 24px; padding-bottom: 18px; }
        .eyebrow { color: #0f3a63; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
        h1 { margin: 6px 0; font-size: 26px; }
        p { margin: 0; }
        .summary { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin: 22px 0; }
        .summary div { border: 1px solid #d9e0ea; border-left: 4px solid #0f3a63; padding: 12px; }
        .summary span { display: block; color: #637083; font-size: 11px; font-weight: 700; text-transform: uppercase; }
        .summary strong { display: block; margin-top: 5px; font-size: 22px; }
        table { width: 100%; border-collapse: collapse; margin-top: 18px; }
        th, td { border: 1px solid #d9e0ea; padding: 10px 12px; text-align: left; vertical-align: top; }
        th { width: 34%; background: #f1f4f8; color: #344256; }
        .recommendation { margin-top: 20px; border-left: 4px solid #b88722; background: #fffaf0; padding: 14px; font-weight: 700; }
        @media print { body { padding: 18px; } }
      </style>
    </head>
    <body>
      <section class="header">
        <div class="eyebrow">Banca Empresas · Riesgo Crediticio</div>
        <h1>Informe de Evaluación Financiera</h1>
        <p>${item.empresa} · ${item.rut}</p>
      </section>
      <section class="summary">
        <div><span>Score financiero</span><strong>${item.score}</strong></div>
        <div><span>Riesgo</span><strong>${item.riesgo}</strong></div>
        <div><span>Estado final</span><strong>${item.estado}</strong></div>
      </section>
      <table><tbody>${filas}</tbody></table>
      <section class="recommendation">${item.recomendacion}</section>
      <script>window.onload = () => window.print();</script>
    </body>
    </html>
  `;
}

function exportarInformePDF() {
  if (!requerirPermiso("exportPdf", "Solo el rol Supervisor puede exportar informes PDF.")) return;

  if (!evaluacionModalActual) {
    alert("Primero debes abrir un análisis financiero.");
    return;
  }

  const ventana = window.open("", "_blank");

  if (!ventana) {
    alert("El navegador bloqueó la ventana de exportación. Permite ventanas emergentes para generar el PDF.");
    return;
  }

  ventana.document.open();
  ventana.document.write(crearHTMLInformePDF(evaluacionModalActual));
  ventana.document.close();
  registrarAccion(`Exportó informe PDF de ${evaluacionModalActual.empresa}`);
}

async function verAnalisis(id) {
  if (!requerirPermiso("viewAnalysis", "Solo el rol Supervisor puede ver el análisis financiero.")) return;

  const historial = await obtenerHistorial();
  const item = normalizarEvaluacion(historial.find((evaluacion) => String(evaluacion.id) === String(id)));

  if (!item) return;

  evaluacionModalActual = item;
  $("modalTitulo").textContent = item.empresa;
  $("modalContenido").innerHTML = `
    <div class="modal-summary ${claseEstado(item.estado)}">
      <div>
        <span>Score</span>
        <strong>${item.score}</strong>
      </div>
      <div>
        <span>Riesgo</span>
        <strong>${item.riesgo}</strong>
      </div>
      <div>
        <span>Estado</span>
        <strong>${item.estado}</strong>
      </div>
    </div>

    <div class="modal-section">
      <h3>Identificación</h3>
      <div class="modal-grid">
        ${crearItemModal("Empresa", item.empresa)}
        ${crearItemModal("RUT", item.rut)}
        ${crearItemModal("Rubro", item.rubro)}
        ${crearItemModal("Analista", item.analista)}
        ${crearItemModal("Estado revisión", item.estadoRevision)}
        ${crearItemModal("Fecha evaluación", formatoFecha(item.fecha))}
      </div>
    </div>

    <div class="modal-section">
      <h3>Resultados financieros</h3>
      <div class="modal-grid">
        ${crearItemModal("Ventas", formatoCLP(item.ventas))}
        ${crearItemModal("Costos", formatoCLP(item.costos))}
        ${crearItemModal("Utilidad", formatoCLP(item.utilidad))}
        ${crearItemModal("Margen", `${item.margen.toFixed(1)}%`)}
        ${crearItemModal("Deuda", formatoCLP(item.deuda))}
        ${crearItemModal("Patrimonio", formatoCLP(item.patrimonio))}
        ${crearItemModal("Endeudamiento", `${item.endeudamiento.toFixed(1)}%`)}
        ${crearItemModal("Flujo de caja", formatoCLP(item.flujo))}
        ${crearItemModal("Cuota estimada", formatoCLP(item.cuota))}
        ${crearItemModal("Capacidad de pago", `${item.capacidadPago.toFixed(1)}%`)}
      </div>
    </div>

    <div class="recommendation-box">
      <span>Recomendación final</span>
      <p>${item.recomendacion}</p>
    </div>
  `;

  $("modalAnalisis").classList.add("is-open");
  $("modalAnalisis").setAttribute("aria-hidden", "false");
  registrarAccion(`Consultó análisis financiero de ${item.empresa}`);
}

function cerrarAnalisis() {
  $("modalAnalisis").classList.remove("is-open");
  $("modalAnalisis").setAttribute("aria-hidden", "true");
}

function formatearPeso(input) {
  const valor = input.value.replace(/\D/g, "");

  if (!valor) {
    input.value = "";
    return;
  }

  input.value = `$${parseInt(valor, 10).toLocaleString("es-CL")}`;
}

function iniciarEventos() {
  idsDinero.forEach((id) => {
    $(id).addEventListener("input", (event) => {
      formatearPeso(event.target);
    });
  });

  ["buscadorRut", "filtroEstado", "filtroRubro"].forEach((id) => {
    $(id).addEventListener("input", renderHistorial);
    $(id).addEventListener("change", renderHistorial);
  });

  $("modalAnalisis").addEventListener("click", (event) => {
    if (event.target.id === "modalAnalisis") cerrarAnalisis();
  });

  window.addEventListener("unhandledrejection", (event) => {
    const mensaje = event.reason?.message || "Ocurrió un error al conectar con el backend.";
    alert(mensaje);
  });
}

iniciarEventos();
renderDashboard();
aplicarSesion();

window.calcular = calcular;
window.guardarEvaluacion = guardarEvaluacion;
window.eliminarEvaluacion = eliminarEvaluacion;
window.verAnalisis = verAnalisis;
window.cerrarAnalisis = cerrarAnalisis;
window.exportarInformePDF = exportarInformePDF;
window.exportarCarteraCSV = exportarCarteraCSV;
window.limpiarCartera = limpiarCartera;
window.iniciarSesion = iniciarSesion;
window.cerrarSesion = cerrarSesion;
window.actualizarEstadoRevision = actualizarEstadoRevision;

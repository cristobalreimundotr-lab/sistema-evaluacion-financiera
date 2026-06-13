/**
 * dataService.js
 * -----------------------------------------------------------------------------
 * Capa de acceso a datos del frontend.
 *
 * Las evaluaciones ahora se leen y escriben contra una API Express + SQLite.
 * La UI no conoce detalles de base de datos: si luego se migra a MySQL, PHP o
 * Node.js con otra estructura, se ajusta este archivo y se conserva script.js.
 *
 * La sesión visual y la bitácora siguen en localStorage porque son controles de
 * demostración del cliente y no forman parte de la tabla evaluaciones solicitada.
 */

const dataService = (() => {
  const API_ORIGIN = window.location.port === "3000" ? "" : "http://localhost:3000";
  const API_BASE = `${API_ORIGIN}/api/evaluaciones`;
  const LEGACY_STORAGE_KEY = "historialEmpresas";
  const AUDIT_KEY = "bitacoraCambios";
  const SESSION_KEY = "sesionRiesgo";
  const AUDIT_LIMIT = 120;
  let legacyMigrado = false;

  async function requestJSON(url, options = {}) {
    let response;

    try {
      response = await fetch(url, {
        headers: {
          "Content-Type": "application/json",
          ...(options.headers || {})
        },
        ...options
      });
    } catch (error) {
      throw new Error("No se pudo conectar con la API. Inicia el backend con npm start en la carpeta backend.");
    }

    if (!response.ok) {
      const detalle = await response.json().catch(() => ({}));
      throw new Error(detalle.error || `Error HTTP ${response.status}`);
    }

    if (response.status === 204) return null;
    return response.json();
  }

  function leerJSONLocal(clave, fallback) {
    try {
      return JSON.parse(localStorage.getItem(clave)) || fallback;
    } catch (error) {
      console.warn(`No fue posible leer ${clave} desde localStorage.`, error);
      return fallback;
    }
  }

  function guardarJSONLocal(clave, valor) {
    localStorage.setItem(clave, JSON.stringify(valor));
  }

  async function migrarEvaluacionesLegacySiCorresponde(evaluacionesApi) {
    if (legacyMigrado || evaluacionesApi.length > 0) return evaluacionesApi;

    const legacy = leerJSONLocal(LEGACY_STORAGE_KEY, []);
    if (!legacy.length) return evaluacionesApi;

    legacyMigrado = true;
    const migradas = [];

    for (const evaluacion of legacy) {
      migradas.push(await guardarEvaluacion(evaluacion));
    }

    localStorage.removeItem(LEGACY_STORAGE_KEY);
    return migradas;
  }

  /**
   * GET /api/evaluaciones
   */
  async function obtenerEvaluaciones() {
    const evaluaciones = await requestJSON(API_BASE);
    return migrarEvaluacionesLegacySiCorresponde(evaluaciones);
  }

  /**
   * POST /api/evaluaciones
   */
  async function guardarEvaluacion(evaluacion) {
    return requestJSON(API_BASE, {
      method: "POST",
      body: JSON.stringify(evaluacion)
    });
  }

  /**
   * DELETE /api/evaluaciones/:id
   */
  async function eliminarEvaluacion(id) {
    return requestJSON(`${API_BASE}/${id}`, { method: "DELETE" });
  }

  /**
   * DELETE /api/evaluaciones
   */
  async function limpiarEvaluaciones() {
    return requestJSON(API_BASE, { method: "DELETE" });
  }

  /**
   * PUT /api/evaluaciones/:id/estado
   */
  async function actualizarEstadoEvaluacion(id, cambios) {
    return requestJSON(`${API_BASE}/${id}/estado`, {
      method: "PUT",
      body: JSON.stringify(cambios)
    });
  }

  function obtenerBitacora() {
    return leerJSONLocal(AUDIT_KEY, []);
  }

  function guardarBitacora(bitacora) {
    guardarJSONLocal(AUDIT_KEY, bitacora.slice(0, AUDIT_LIMIT));
  }

  function obtenerSesion() {
    return leerJSONLocal(SESSION_KEY, null);
  }

  function guardarSesion(sesion) {
    guardarJSONLocal(SESSION_KEY, sesion);
  }

  function limpiarSesion() {
    localStorage.removeItem(SESSION_KEY);
  }

  return {
    obtenerEvaluaciones,
    guardarEvaluacion,
    eliminarEvaluacion,
    limpiarEvaluaciones,
    actualizarEstadoEvaluacion,
    obtenerBitacora,
    guardarBitacora,
    obtenerSesion,
    guardarSesion,
    limpiarSesion
  };
})();

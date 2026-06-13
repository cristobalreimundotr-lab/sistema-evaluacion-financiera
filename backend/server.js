/**
 * backend/server.js
 * -----------------------------------------------------------------------------
 * API mínima para persistir evaluaciones financieras en SQLite.
 *
 * La API está separada del frontend para facilitar una futura migración a una
 * arquitectura con MySQL, PostgreSQL, PHP, Node.js modular o servicios externos.
 */

const express = require("express");
const path = require("path");
const sqlite3 = require("sqlite3").verbose();

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, "database.sqlite");
const FRONTEND_PATH = path.join(__dirname, "..", "frontend");

const db = new sqlite3.Database(DB_PATH);

app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
  res.header("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }

  next();
});

app.use(express.json({ limit: "1mb" }));
app.use(express.static(FRONTEND_PATH));

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS evaluaciones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      empresa TEXT NOT NULL,
      rut TEXT NOT NULL,
      rubro TEXT NOT NULL,
      ventas REAL DEFAULT 0,
      costos REAL DEFAULT 0,
      utilidad REAL DEFAULT 0,
      deuda REAL DEFAULT 0,
      patrimonio REAL DEFAULT 0,
      endeudamiento REAL DEFAULT 0,
      flujo REAL DEFAULT 0,
      monto REAL DEFAULT 0,
      cuota REAL DEFAULT 0,
      capacidadPago REAL DEFAULT 0,
      score REAL DEFAULT 0,
      estado TEXT NOT NULL,
      recomendacion TEXT,
      analista TEXT,
      fecha TEXT NOT NULL,
      riesgo TEXT,
      margen REAL DEFAULT 0,
      plazo REAL DEFAULT 0,
      tasa REAL DEFAULT 0,
      estadoRevision TEXT DEFAULT 'Pendiente'
    )
  `);
});

function ejecutar(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function callback(error) {
      if (error) {
        reject(error);
        return;
      }

      resolve({ id: this.lastID, changes: this.changes });
    });
  });
}

function consultar(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (error, rows) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(rows);
    });
  });
}

function obtener(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (error, row) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(row);
    });
  });
}

function normalizarNumero(valor) {
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : 0;
}

function mapearEvaluacion(body) {
  return {
    empresa: body.empresa || "Sin nombre",
    rut: body.rut || "Sin RUT",
    rubro: body.rubro || "Sin rubro",
    ventas: normalizarNumero(body.ventas),
    costos: normalizarNumero(body.costos),
    utilidad: normalizarNumero(body.utilidad),
    deuda: normalizarNumero(body.deuda),
    patrimonio: normalizarNumero(body.patrimonio),
    endeudamiento: normalizarNumero(body.endeudamiento),
    flujo: normalizarNumero(body.flujo),
    monto: normalizarNumero(body.monto),
    cuota: normalizarNumero(body.cuota),
    capacidadPago: normalizarNumero(body.capacidadPago),
    score: normalizarNumero(body.score),
    estado: body.estado || "Revisar",
    recomendacion: body.recomendacion || "",
    analista: body.analista || "Sin asignar",
    fecha: body.fecha || new Date().toISOString(),
    riesgo: body.riesgo || "",
    margen: normalizarNumero(body.margen),
    plazo: normalizarNumero(body.plazo),
    tasa: normalizarNumero(body.tasa),
    estadoRevision: body.estadoRevision || "Pendiente"
  };
}

app.get("/api/evaluaciones", async (req, res) => {
  try {
    const evaluaciones = await consultar("SELECT * FROM evaluaciones ORDER BY score DESC, fecha DESC");
    res.json(evaluaciones);
  } catch (error) {
    res.status(500).json({ error: "No fue posible obtener evaluaciones." });
  }
});

app.post("/api/evaluaciones", async (req, res) => {
  const evaluacion = mapearEvaluacion(req.body);

  try {
    const resultado = await ejecutar(
      `
        INSERT INTO evaluaciones (
          empresa, rut, rubro, ventas, costos, utilidad, deuda, patrimonio,
          endeudamiento, flujo, monto, cuota, capacidadPago, score, estado,
          recomendacion, analista, fecha, riesgo, margen, plazo, tasa, estadoRevision
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        evaluacion.empresa,
        evaluacion.rut,
        evaluacion.rubro,
        evaluacion.ventas,
        evaluacion.costos,
        evaluacion.utilidad,
        evaluacion.deuda,
        evaluacion.patrimonio,
        evaluacion.endeudamiento,
        evaluacion.flujo,
        evaluacion.monto,
        evaluacion.cuota,
        evaluacion.capacidadPago,
        evaluacion.score,
        evaluacion.estado,
        evaluacion.recomendacion,
        evaluacion.analista,
        evaluacion.fecha,
        evaluacion.riesgo,
        evaluacion.margen,
        evaluacion.plazo,
        evaluacion.tasa,
        evaluacion.estadoRevision
      ]
    );

    const creada = await obtener("SELECT * FROM evaluaciones WHERE id = ?", [resultado.id]);
    res.status(201).json(creada);
  } catch (error) {
    res.status(500).json({ error: "No fue posible guardar la evaluación." });
  }
});

app.delete("/api/evaluaciones/:id", async (req, res) => {
  try {
    const resultado = await ejecutar("DELETE FROM evaluaciones WHERE id = ?", [req.params.id]);

    if (resultado.changes === 0) {
      res.status(404).json({ error: "Evaluación no encontrada." });
      return;
    }

    res.status(204).end();
  } catch (error) {
    res.status(500).json({ error: "No fue posible eliminar la evaluación." });
  }
});

app.put("/api/evaluaciones/:id/estado", async (req, res) => {
  const estadoRevision = req.body.estadoRevision || req.body.estado;

  if (!estadoRevision) {
    res.status(400).json({ error: "Debes enviar estadoRevision o estado." });
    return;
  }

  try {
    const resultado = await ejecutar(
      "UPDATE evaluaciones SET estadoRevision = ? WHERE id = ?",
      [estadoRevision, req.params.id]
    );

    if (resultado.changes === 0) {
      res.status(404).json({ error: "Evaluación no encontrada." });
      return;
    }

    const actualizada = await obtener("SELECT * FROM evaluaciones WHERE id = ?", [req.params.id]);
    res.json(actualizada);
  } catch (error) {
    res.status(500).json({ error: "No fue posible actualizar el estado." });
  }
});

app.delete("/api/evaluaciones", async (req, res) => {
  try {
    await ejecutar("DELETE FROM evaluaciones");
    res.status(204).end();
  } catch (error) {
    res.status(500).json({ error: "No fue posible limpiar evaluaciones." });
  }
});

app.get("*", (req, res) => {
  res.sendFile(path.join(FRONTEND_PATH, "index.html"));
});

app.listen(PORT, () => {
  console.log(`Servidor disponible en http://localhost:${PORT}`);
});

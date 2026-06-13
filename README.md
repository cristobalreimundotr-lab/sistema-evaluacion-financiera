# Sistema de Evaluación Financiera Empresarial

Aplicación tipo banca empresas / riesgo crediticio con frontend en HTML, CSS y JavaScript puro, más backend simple en Node.js + Express + SQLite.

## Estructura

```text
frontend/
  index.html
  styles.css
  script.js
  dataService.js

backend/
  server.js
  package.json
  database.sqlite
```

## Instalar dependencias

```bash
cd backend
npm install
```

## Iniciar servidor

```bash
npm start
```

El servidor crea la tabla `evaluaciones` automáticamente si no existe.

## Abrir en navegador

Abre:

```text
http://localhost:3000
```

El backend sirve el contenido de `frontend/` y expone la API en `/api/evaluaciones`.

## Endpoints API

- `GET /api/evaluaciones`
- `POST /api/evaluaciones`
- `DELETE /api/evaluaciones/:id`
- `PUT /api/evaluaciones/:id/estado`
- `DELETE /api/evaluaciones`

## Nota de arquitectura

`frontend/dataService.js` es la capa preparada para backend. Si más adelante se migra a MySQL, PHP o una API Node.js más robusta, la UI puede mantenerse y solo cambiar la implementación de esta capa o del backend.

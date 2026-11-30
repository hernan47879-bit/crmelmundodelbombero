# elmundodelbombero — CRM & Gestión Comercial

Sistema integral de gestión comercial, presupuestos, notas de pedido, control de pedidos, importación desde Excel / CRM Go Macri 2023.03.00 y base de datos en **PostgreSQL** listo para publicar en **GitHub + Railway**.

## Archivos del proyecto

- `server.js`: Servidor Express + PostgreSQL (`crm_state` y `crm_settings`) con endpoints `/api/state`, `/api/verify-master-password`, `/api/change-master-password` y `/health`.
- `public/index.html`: Aplicación web completa de **elmundodelbombero**.
- `package.json`: Dependencias (`express`, `pg`) y script `npm start`.
- `railway.json`: Configuración de despliegue y healthcheck (`/health`) para Railway.
- `.env.example`: Variables de entorno de ejemplo.

## Cómo subir a GitHub

```bash
git init
git add .
git commit -m "Inicializar elmundodelbombero CRM para Railway + Postgres"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/elmundodelbombero-crm.git
git push -u origin main
```

## Cómo publicar en Railway con PostgreSQL

1. En [Railway](https://railway.app/), creá un nuevo proyecto (**New Project** → **Deploy from GitHub repo**) y seleccioná tu repositorio.
2. En el mismo proyecto, hacé clic en **+ New** → **Database** → **Add PostgreSQL**.
3. En el servicio de la app web, abrí **Variables** y verificá que esté vinculada `DATABASE_URL` (podés usar **Add Reference** → `Postgres` → `DATABASE_URL`).
4. *(Opcional)* Agregá la variable `MASTER_PASSWORD` (por defecto es `bombero1234`).
5. Generá un dominio público en **Settings** → **Networking** → **Generate Domain**.
6. Al abrir el dominio, el servidor creará automáticamente las tablas en PostgreSQL y mostrará **`☁️ Base de Datos Activa`** en la barra inferior.

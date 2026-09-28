# Guía de Despliegue en Plesk — NetAdmin Pro (Node.js + Script WhatsApp)

Esta guía detalla los pasos para configurar tu sistema en Plesk usando **Node.js** y la librería `whatsapp-web.js`.

## 0. Qué subir y qué NO subir al servidor

La raíz del proyecto tiene un `.gitignore` con todo lo que no debe llegar a Plesk.

| Archivo / carpeta | ¿Subir? | Por qué |
|---|---|---|
| `backend/node_modules/` | **No** | Plesk los instala con el botón **"Instalación de NPM"** |
| `backend/.env` | **No** | Contiene `DB_PASS` y `JWT_SECRET`; se crea uno por servidor (paso 2) |
| `backend/.wwebjs_auth/` | **No** | Sesión de WhatsApp: se vincula con el QR en el servidor (paso 3) |
| `backend/.wwebjs_cache/` | **No** | Caché temporal de `whatsapp-web.js` |
| `.freebuff/`, `.preview-server.js` | **No** | Herramientas de vista previa local, no son parte de la aplicación |
| `*.log`, `tmp/`, `backup/`, `*.bak` | **No** | Logs y temporales |
| `frontend/`, `backend/src/`, `backend/app.js`, `backend/package*.json`, `database/schema.sql`, `plesk-deploy.md` | **Sí** | Código y esquema de la aplicación |

### Si el repositorio ya tenía esos archivos registrados

El `.gitignore` solo afecta a los archivos nuevos. Si `node_modules`, `.wwebjs_auth`, `.wwebjs_cache` o `.env` **ya estaban** dentro de Git, hay que sacarlos del índice (esto **no** borra los archivos del disco):

```bash
cd /ruta/al/proyecto
git rm -r --cached backend/node_modules backend/.wwebjs_auth backend/.wwebjs_cache backend/.env
git commit -m "Dejar de versionar dependencias, sesion de WhatsApp y variables de entorno"
```

> **Importante antes de hacer `git pull` en Plesk**: guarda una copia del `.env` que ya existe en el servidor (y de `backend/.wwebjs_auth` si la subiste a mano). Como esos archivos dejan de estar en el repositorio, el `pull` los eliminaría del servidor. Después del `pull`, vuelve a colocar el `.env` y reinicia la app.

## 1. Preparar la Base de Datos en Plesk
1.  En Plesk, ve a **Bases de Datos** > **Añadir base de datos**.
2.  Nombre: `netadmin_db`.
3.  Crea un usuario y contraseña (ej. usuario: `netadmin`).
4.  Usa **phpMyAdmin** para importar el archivo `database/schema.sql`.

## 2. Configurar Node.js en Plesk
1.  Sube la carpeta `backend/` al directorio principal de tu servidor (al mismo nivel que `httpdocs`).
2.  En Plesk, ve a **Sitios web y dominios** > **Hosting y DNS** > **Node.js**.
3.  Configura la aplicación:
    *   **Versión de Node.js:** Selecciona la más reciente disponible (ej. 21.x).
    *   **Administrador de paquetes:** `npm`.
    *   **Raíz de la aplicación:** `/backend`.
    *   **Raíz del documento:** `/httpdocs`.
    *   **Archivo de inicio de la aplicación:** `app.js`.
4.  Crea un archivo `.env` dentro de la carpeta `backend/` en el servidor con tus credenciales:
    ```env
    DB_HOST=localhost
    DB_NAME=netadmin_db
    DB_USER=netadmin
    DB_PASS=tu_contraseña_aqui
    PORT=3000
    # Recomendado: ruta manual del binario instalado en el sistema
    CHROME_PATH=/usr/bin/chromium-browser
    # Opcional (recomendado en Plesk): carpeta fija para la sesion WhatsApp
    WHATSAPP_AUTH_PATH=/var/www/vhosts/tu-dominio.com/httpdocs/.wwebjs_auth
    ```
5.  Haz clic en el botón **"Instalación de NPM"** para descargar las librerías.
6.  Haz clic en **"Reiniciar app"**.

## 3. Vincular WhatsApp (Escaneo de QR)
1.  Ve a la pestaña **WhatsApp** dentro de tu sistema web.
2.  Pulsa **Generar QR**.
3.  El QR aparecerá en la misma pantalla como imagen.
4.  Escanéalo con tu teléfono desde la app de WhatsApp (Dispositivos vinculados).
5.  Cuando el estado cambie a **Conectado**, la vinculación quedó correcta.
6.  La sesión se guardará automáticamente en una carpeta llamada `.wwebjs_auth` para que no tengas que escanearlo de nuevo.

> Si el estado queda en error, revisa que el servidor tenga Chrome/Chromium instalado o define `CHROME_PATH` en el `.env` con la ruta real del binario.

### Instalar Chromium en el servidor (recomendado)

Ubuntu/Debian:

```bash
sudo apt-get update
sudo apt-get install -y chromium-browser
```

Si tu distro usa el paquete `chromium` en lugar de `chromium-browser`:

```bash
sudo apt-get update
sudo apt-get install -y chromium
```

### Generar sesion fuera de Plesk y copiar .wwebjs_auth

Si prefieres no escanear QR en Plesk, puedes generar la sesion en otra maquina y luego subir la carpeta de autenticacion.

1. En tu maquina de preparacion (local o VPS):
    - Usa el mismo codigo del backend.
    - Configura el mismo valor de `WHATSAPP_SESSION_ID` que tendras en Plesk.
    - Ejecuta:

    ```bash
    cd backend
    npm install
    npm run wa:link
    ```

2. Escanea el QR en esa maquina y espera estado `authenticated` o `ready`.
3. Deten el proceso Node (Ctrl + C).
4. Copia la carpeta completa `backend/.wwebjs_auth` al servidor Plesk dentro de `backend/.wwebjs_auth`.
5. En Plesk, verifica `.env` con el mismo `WHATSAPP_SESSION_ID`, reinicia la app y prueba estado.

Nota:
- Si defines `WHATSAPP_AUTH_PATH`, el sistema usara siempre esa carpeta aunque el App root sea `/backend`.
- Esto permite guardar la sesion en `httpdocs/.wwebjs_auth` sin mover carpetas.

Importante:
- No se puede crear `.wwebjs_auth` manualmente a mano (no es un JSON simple).
- Debes copiar la carpeta completa, no archivos sueltos.
- No uses la misma sesion en dos servidores a la vez.
- Si la sesion falla, borra `.wwebjs_auth` en Plesk y vuelve a vincular.

### Rutas comunes de Chrome/Chromium en Linux
- `/usr/bin/google-chrome-stable`
- `/usr/bin/google-chrome`
- `/usr/bin/chromium`
- `/usr/bin/chromium-browser`
- `/snap/bin/chromium`

## 4. Automatización Diaria (Cron Job)
Para que los mensajes se envíen solos cada mañana:
1.  En Plesk, ve a **Tareas programadas**.
2.  Haz clic en **Añadir tarea**.
3.  **Tipo de tarea:** Ejecutar un comando.
4.  **Comando:** `/usr/bin/node /var/www/vhosts/tu-dominio.com/backend/src/services/cron.js`
    *(Asegúrate de ajustar la ruta `/var/www/vhosts/tu-dominio.com/` a la ruta real de tu servidor)*.
5.  **Programación:** Selecciona "Diariamente" y elige una hora (ej. 09:00 AM).
6.  **Guardar**.

### Comandos npm útiles en Plesk (cuando no aparece `node`)
- Ejecutar recordatorios manualmente (cron):
    ```bash
    npm run wa:cron
    ```

---
¡Listo! Tu sistema ahora es 100% independiente y automatizado usando el script de Node.js.

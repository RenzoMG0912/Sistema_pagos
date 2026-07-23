# Guía de Despliegue en Plesk — NetAdmin Pro (Node.js + Script WhatsApp)

Esta guía detalla los pasos para configurar tu sistema en Plesk usando **Node.js** y la librería `whatsapp-web.js`.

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

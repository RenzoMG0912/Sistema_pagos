const whatsappService = require('./whatsapp.service');
require('dotenv').config();

// Este script es el que se ejecutará en Plesk como "Tarea Programada"
// Ejemplo de comando en Plesk: node /ruta/al/proyecto/backend/src/services/cron.js

async function run() {
    console.log('--- INICIANDO CRON JOB DE WHATSAPP (NODE.JS) ---');
    
    // 1. Inicializar el cliente (esperar a que se conecte)
    await whatsappService.initialize();
    
    // 2. Esperar 30 segundos para que la sesión se cargue correctamente
    await new Promise(resolve => setTimeout(resolve, 30000));
    
    // 3. Ejecutar la tarea de recordatorios
    await whatsappService.runDailyReminders();
    
    // 4. Esperar a que termine y cerrar el proceso
    console.log('--- CRON JOB FINALIZADO ---');
    process.exit(0);
}

run();

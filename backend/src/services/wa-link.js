const whatsappService = require('./whatsapp.service');
require('dotenv').config();

async function run() {
    console.log('--- INICIANDO MODO VINCULACION WHATSAPP ---');
    console.log('Este modo mantiene el proceso activo para vincular o verificar estado.');

    try {
        await whatsappService.initialize();
    } catch (error) {
        console.error('No se pudo inicializar WhatsApp:', error.message);
    }

    setInterval(() => {
        const current = whatsappService.getStatus();
        console.log(`[WA STATUS] ${current.status} | hasQr=${current.hasQr}`);
        if (current.lastError) {
            console.log(`[WA ERROR] ${current.lastError}`);
        }
    }, 15000);
}

run();

const db = require('../config/db');

const DEFAULT_REMINDER_MESSAGE = `Buen dia {client_name}

Andina le recuerda que el pago de su servicio de {plan_name} de {address} ya está próximo a vencer por el monto de S/ {monthly_amount} que corresponde a la mensualidad desde {cycle_start} hasta {cycle_end}.

📅 Fecha límite de pago: {due_date}
⛔ Fecha de corte por falta de pago: {cutoff_date}

Para evitar la SUSPENSIÓN DEL SERVICIO, realiza tu pago antes de la fecha límite.

Puedes pagar en nuestra Oficina o YAPE 914 698 495 a nombre de PeruMax SAC y enviarnos una foto del pago por este medio.

📲 Si ya realizaste el pago, por favor ignora este mensaje.

Para cualquier consulta sobre sus Pagos puede llamar o escribir al Area de Cobranzas 914 698 495.

¡Gracias por confiar en nosotros!`;
const DEFAULT_PDF_MESSAGE = 'Hola {client_name}, adjuntamos tu boleta {receipt_number}. Fecha: {payment_date}. Monto pagado: S/ {amount}. Metodo: {method}. Gracias por tu preferencia. UltraNet.';
const LEGACY_REMINDER_MESSAGE = 'Hola {client_name}, te recordamos tu pago del plan {plan_name}. Monto pendiente: S/ {monthly_amount}. Fecha de vencimiento: {due_date}. Gracias. UltraNet.';

let schemaReadyPromise = null;

async function ensureSchema() {
    if (!schemaReadyPromise) {
        schemaReadyPromise = (async () => {
            await db.query(`
                CREATE TABLE IF NOT EXISTS message_templates (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    reminder_message TEXT NOT NULL,
                    pdf_message TEXT NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                )
            `);

            const [rows] = await db.query('SELECT id FROM message_templates LIMIT 1');
            if (!rows.length) {
                await db.query(
                    'INSERT INTO message_templates (reminder_message, pdf_message) VALUES (?, ?)',
                    [DEFAULT_REMINDER_MESSAGE, DEFAULT_PDF_MESSAGE]
                );
            } else {
                await db.query(
                    'UPDATE message_templates SET reminder_message = ? WHERE reminder_message = ?',
                    [DEFAULT_REMINDER_MESSAGE, LEGACY_REMINDER_MESSAGE]
                );
            }
        })().catch((error) => {
            schemaReadyPromise = null;
            throw error;
        });
    }

    return schemaReadyPromise;
}

class MessageTemplateModel {
    static async getTemplates() {
        await ensureSchema();
        const [rows] = await db.query('SELECT id, reminder_message, pdf_message, updated_at FROM message_templates ORDER BY id ASC LIMIT 1');

        if (!rows.length) {
            return {
                reminder_message: DEFAULT_REMINDER_MESSAGE,
                pdf_message: DEFAULT_PDF_MESSAGE,
                updated_at: null
            };
        }

        return rows[0];
    }

    static async updateTemplates(payload = {}) {
        await ensureSchema();
        const current = await this.getTemplates();
        const reminderMessage = String(payload.reminder_message ?? current.reminder_message ?? DEFAULT_REMINDER_MESSAGE).trim();
        const pdfMessage = String(payload.pdf_message ?? current.pdf_message ?? DEFAULT_PDF_MESSAGE).trim();

        if (!reminderMessage) {
            throw new Error('El mensaje de recordatorio no puede estar vacío.');
        }

        if (!pdfMessage) {
            throw new Error('El mensaje que acompaña el PDF no puede estar vacío.');
        }

        await db.query(
            'UPDATE message_templates SET reminder_message = ?, pdf_message = ? WHERE id = ?',
            [reminderMessage, pdfMessage, current.id]
        );

        return this.getTemplates();
    }

    static getDefaults() {
        return {
            reminder_message: DEFAULT_REMINDER_MESSAGE,
            pdf_message: DEFAULT_PDF_MESSAGE
        };
    }
}

module.exports = MessageTemplateModel;

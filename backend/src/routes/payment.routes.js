const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { normalizeToYmd, toCompactYmd, calculateBillingCycle } = require('../utils/date.util');

let paymentDateTypeChecked = false;

async function ensurePaymentDateIsDateTime() {
    if (paymentDateTypeChecked) return;

    const [columns] = await db.query("SHOW COLUMNS FROM payments LIKE 'payment_date'");
    if (!columns.length) return;

    const type = String(columns[0].Type || '').toLowerCase();
    if (type.startsWith('date') && !type.startsWith('datetime')) {
        try {
            await db.query('ALTER TABLE payments MODIFY payment_date DATETIME NOT NULL');
        } catch (migrationError) {
            console.warn('No se pudo migrar payments.payment_date a DATETIME:', migrationError.message);
        }
    }

    paymentDateTypeChecked = true;
}

router.get('/', async (req, res) => {
    try {
        await ensurePaymentDateIsDateTime();
        
        const {
            page = 1,
            limit = 20,
            search = '',
            clientId = '',
            dateFrom = '',
            dateTo = ''
        } = req.query;

        const pageNum = parseInt(page);
        const limitNum = Math.min(parseInt(limit), 100);
        const offset = (pageNum - 1) * limitNum;

        let whereClause = '';
        const params = [];
        const conditions = [];

        if (search) {
            conditions.push(`(
                LOWER(c.name) LIKE ? OR 
                LOWER(p.receipt_number) LIKE ? OR
                LOWER(p.method) LIKE ?
            )`);
            const searchTerm = `%${search.toLowerCase()}%`;
            params.push(searchTerm, searchTerm, searchTerm);
        }

        if (clientId) {
            conditions.push(`p.client_id = ?`);
            params.push(clientId);
        }

        if (dateFrom) {
            conditions.push(`DATE(p.payment_date) >= ?`);
            params.push(dateFrom);
        }

        if (dateTo) {
            conditions.push(`DATE(p.payment_date) <= ?`);
            params.push(dateTo);
        }

        if (conditions.length > 0) {
            whereClause = 'WHERE ' + conditions.join(' AND ');
        }

        // Get total count
        const [countRows] = await db.query(
            `SELECT COUNT(*) as total FROM payments p JOIN clients c ON p.client_id = c.id ${whereClause}`,
            params
        );
        const total = countRows[0].total;
        const totalPages = Math.ceil(total / limitNum);

        // Get paginated data
        const [rows] = await db.query(`
            SELECT
                p.id,
                p.client_id,
                p.amount,
                DATE_FORMAT(p.payment_date, '%Y-%m-%d %H:%i:%s') AS payment_date,
                p.method,
                p.receipt_number,
                p.observations,
                p.created_at,
                c.name as client_name
            FROM payments p 
            JOIN clients c ON p.client_id = c.id
            ${whereClause}
            ORDER BY p.payment_date DESC
            LIMIT ? OFFSET ?
        `, [...params, limitNum, offset]);

        res.json({
            data: rows,
            total,
            page: pageNum,
            limit: limitNum,
            totalPages
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.post('/', async (req, res) => {
    const { client_id, amount, payment_date, method, observations } = req.body;
    try {
        await ensurePaymentDateIsDateTime();
        // Obtener datos del cliente
        const [clients] = await db.query(
            `SELECT payment_day,
                    DATE_FORMAT(due_date, '%Y-%m-%d') AS due_date,
                    DATE_FORMAT(installation_date, '%Y-%m-%d') AS installation_date
             FROM clients
             WHERE id = ?`,
            [client_id]
        );
        if (!clients.length) return res.status(404).json({ message: 'Client not found' });
        
        const client = clients[0];

        // Validar y normalizar DATETIME recibido sin conversiones de zona horaria
        const rawPaymentDate = String(payment_date || '').trim();
        const normalizedPaymentDate = rawPaymentDate.replace('T', ' ').slice(0, 19);
        const paymentMatch = normalizedPaymentDate.match(/^(\d{4})-(\d{2})-(\d{2})\s(\d{2}):(\d{2})(?::(\d{2}))?$/);

        if (!paymentMatch) {
            return res.status(400).json({ message: 'Fecha de pago inválida. Usa formato YYYY-MM-DD HH:MM.' });
        }

        const paymentDateYmd = `${paymentMatch[1]}-${paymentMatch[2]}-${paymentMatch[3]}`;
        const installationDateYmd = normalizeToYmd(client.installation_date, false) || paymentDateYmd;
        const cycle = calculateBillingCycle(paymentDateYmd, installationDateYmd);

        if (!cycle) {
            return res.status(400).json({ message: 'No se pudo calcular el ciclo de facturación.' });
        }

        const cycleStartDateTime = `${cycle.startDate} 00:00:00`;
        const cycleEndDateTime = `${cycle.endDate} 00:00:00`;

        const [existingPayments] = await db.query(
            `SELECT payment_date FROM payments 
             WHERE client_id = ? AND payment_date >= ? AND payment_date < ?
             LIMIT 1`,
            [client_id, cycleStartDateTime, cycleEndDateTime]
        );

        if (existingPayments.length > 0) {
            return res.status(409).json({
                message: `Este cliente ya tiene un pago registrado en el ciclo ${cycle.startDate} - ${cycle.endDate}. Solo se permite un pago por ciclo.`,
                error: 'DUPLICATE_PAYMENT_IN_CYCLE'
            });
        }
        
        // Generar receipt_number con fecha de Lima
        const dateStr = toCompactYmd();
        const receipt_number = `COMP-${dateStr}-${client_id}-${Date.now() % 10000}`;
        
        // Guardar payment_date con hora exacta enviada por el frontend (sin shift de timezone)
        const [result] = await db.query(
            'INSERT INTO payments (client_id, amount, payment_date, method, receipt_number, observations) VALUES (?, ?, ?, ?, ?, ?)',
            [client_id, amount, normalizedPaymentDate, method, receipt_number, observations]
        );
        
        // Próximo vencimiento
        const nextDueDate = cycle.endDate;

        // Actualizar estado y fecha de vencimiento del cliente
        await db.query('UPDATE clients SET status = "pagado", due_date = ? WHERE id = ?', [nextDueDate, client_id]);
        
        res.status(201).json({ id: result.insertId, receipt_number, message: 'Payment registered and due date updated' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.get('/:id/receipt-pdf', async (req, res) => {
    try {
        const { id } = req.params;
        const [payments] = await db.query(`
            SELECT p.*, c.name AS client_name
            FROM payments p
            JOIN clients c ON p.client_id = c.id
            WHERE p.id = ?
        `, [id]);
        if (!payments.length) return res.status(404).json({ message: 'Pago no encontrado' });
        const payment = payments[0];

        const [clients] = await db.query(`
            SELECT c.*, pl.name AS plan_name, pl.color AS plan_color
            FROM clients c
            LEFT JOIN plans pl ON c.plan_id = pl.id
            WHERE c.id = ?
        `, [payment.client_id]);
        if (!clients.length) return res.status(404).json({ message: 'Cliente no encontrado' });
        const client = clients[0];
        const plan = { name: client.plan_name, color: client.plan_color };

        const { generateReceiptPdf } = require('../services/pdf.service');
        const pdfBuffer = await generateReceiptPdf(payment, client, plan);

        const receiptNumber = payment.receipt_number || `B-${String(payment.id).padStart(4, '0')}`;
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="boleta_${receiptNumber}.pdf"`);
        res.send(pdfBuffer);
    } catch (error) {
        console.error('Error generando PDF:', error.message);
        res.status(500).json({ error: error.message });
    }
});

router.delete('/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const [result] = await db.query('DELETE FROM payments WHERE id = ?', [id]);
        
        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Payment not found' });
        }
        
        res.json({ message: 'Payment deleted successfully' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;

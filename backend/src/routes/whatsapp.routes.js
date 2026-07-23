const express = require('express');
const router = express.Router();
const db = require('../config/db');
const whatsappService = require('../services/whatsapp.service');
const Client = require('../models/client.model');
const { getLimaDateString } = require('../utils/date.util');

function normalizePhone(phone) {
    return String(phone || '').replace(/\D/g, '');
}

async function findClientByPhone(phone) {
    const digits = normalizePhone(phone);
    if (!digits) return null;

    const variants = Array.from(new Set([
        digits,
        digits.replace(/^51/, ''),
        digits.startsWith('51') ? digits : `51${digits}`
    ].filter(Boolean)));

    const placeholders = variants.map(() => '?').join(', ');
    const [rows] = await db.query(
        `SELECT id, name, phone, status, suspended_until FROM clients WHERE REPLACE(REPLACE(REPLACE(phone, '+', ''), ' ', ''), '-', '') IN (${placeholders}) LIMIT 1`,
        variants
    );

    return rows[0] || null;
}

async function ensureClientCanReceiveMessages(phone) {
    await Client.syncClientStates().catch((error) => {
        console.error('Error sincronizando estados antes de WhatsApp:', error);
    });

    const client = await findClientByPhone(phone);
    if (!client) return null;

    if (String(client.status || '').toLowerCase() === 'suspendido') {
        const today = getLimaDateString();
        const suspendedUntil = String(client.suspended_until || '').slice(0, 10);

        if (!suspendedUntil || suspendedUntil >= today) {
            const error = new Error('El cliente está suspendido y no puede recibir recordatorios.');
            error.statusCode = 409;
            throw error;
        }
    }

    return client;
}

async function logWhatsappEvent(phone, type, status = 'enviado') {
    const client = await findClientByPhone(phone);
    if (!client) return null;

    await db.query('INSERT INTO wa_logs (client_id, type, status) VALUES (?, ?, ?)', [client.id, type, status]);
    return client;
}

router.get('/status', (req, res) => {
    res.json(whatsappService.getStatus());
});

router.get('/qr', (req, res) => {
    const qr = whatsappService.getLastQr();
    if (!qr) {
        return res.json({ available: false, qr: null, dataUrl: null });
    }
    const QRCode = require('qrcode');
    QRCode.toDataURL(qr, { margin: 1, width: 320 }, (error, url) => {
        if (error) {
            return res.status(500).json({ error: error.message });
        }
        res.json({ available: true, qr, dataUrl: url });
    });
});

router.post('/initialize', async (req, res) => {
    try {
        whatsappService.initialize().catch((error) => {
            console.error('WhatsApp initialization error:', error);
        });
        res.status(202).json({ message: 'WhatsApp initialization requested', ...whatsappService.getStatus() });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

router.post('/send', async (req, res) => {
    const { phone, message, type = 'manual' } = req.body;
    try {
        await ensureClientCanReceiveMessages(phone);
        await whatsappService.sendMessage(phone, message);
        await logWhatsappEvent(phone, type, 'enviado');
        res.json({ message: 'Message sent' });
    } catch (error) {
        res.status(error.statusCode || 500).json({ error: error.message });
    }
});

router.post('/send-document', async (req, res) => {
    const { phone, documentBase64, fileName, caption, mimeType } = req.body;

    if (!phone || !documentBase64) {
        return res.status(400).json({ error: 'phone y documentBase64 son requeridos' });
    }

    try {
        await ensureClientCanReceiveMessages(phone);
        await whatsappService.sendDocument(
            phone,
            documentBase64,
            fileName || 'boleta.pdf',
            caption || '',
            mimeType || 'application/pdf'
        );
        await logWhatsappEvent(phone, 'boleta_pdf', 'enviado');
        return res.json({ message: 'Document sent' });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ error: `Failed to send document: ${error.message}` });
    }
});

router.get('/logs', async (req, res) => {
    try {
        const limit = Math.min(Number(req.query.limit || 100), 500);
        const [rows] = await db.query(
            `SELECT wl.id, wl.client_id, wl.type, wl.sent_at, wl.status, c.name AS client_name, c.phone AS client_phone
             FROM wa_logs wl
             LEFT JOIN clients c ON c.id = wl.client_id
             ORDER BY wl.sent_at DESC, wl.id DESC
             LIMIT ?`,
            [limit]
        );

        res.json(rows);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;

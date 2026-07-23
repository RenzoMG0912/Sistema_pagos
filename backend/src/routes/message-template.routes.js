const express = require('express');
const router = express.Router();
const MessageTemplateModel = require('../models/message-template.model');

router.get('/', async (req, res) => {
    try {
        const templates = await MessageTemplateModel.getTemplates();
        return res.json({
            ...templates,
            placeholders: {
                reminder_message: ['{client_name}', '{plan_name}', '{address}', '{monthly_amount}', '{cycle_start}', '{cycle_end}', '{due_date}', '{cutoff_date}', '{days_left}'],
                pdf_message: ['{client_name}', '{receipt_number}', '{payment_date}', '{amount}', '{method}']
            }
        });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
});

router.put('/', async (req, res) => {
    try {
        const updated = await MessageTemplateModel.updateTemplates(req.body || {});
        return res.json({ message: 'Plantillas actualizadas correctamente.', templates: updated });
    } catch (error) {
        return res.status(400).json({ error: error.message });
    }
});

module.exports = router;

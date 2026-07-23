const express = require('express');
const router = express.Router();
const db = require('../config/db');

router.get('/', async (req, res) => {
    try {
        const [rows] = await db.query('SELECT * FROM plans');
        res.json(rows);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Obtener un plan específico
router.get('/:id', async (req, res) => {
    try {
        const [rows] = await db.query('SELECT * FROM plans WHERE id = ?', [req.params.id]);
        if (rows.length === 0) return res.status(404).json({ error: 'Plan no encontrado' });
        res.json(rows[0]);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Crear nuevo plan
router.post('/', async (req, res) => {
    const { name, price, features, color } = req.body;
    try {
        const [result] = await db.query(
            'INSERT INTO plans (name, price, features, color) VALUES (?, ?, ?, ?)',
            [name, price, features, color]
        );
        res.json({ id: result.insertId, message: 'Plan creado con éxito' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Actualizar plan
router.put('/:id', async (req, res) => {
    const { name, price, features, color } = req.body;
    try {
        await db.query(
            'UPDATE plans SET name = ?, price = ?, features = ?, color = ? WHERE id = ?',
            [name, price, features, color, req.params.id]
        );
        res.json({ message: 'Plan actualizado con éxito' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Eliminar plan
router.delete('/:id', async (req, res) => {
    try {
        await db.query('DELETE FROM plans WHERE id = ?', [req.params.id]);
        res.json({ message: 'Plan eliminado con éxito' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;

const Client = require('../models/client.model');

exports.getAll = async (req, res) => {
    try {
        const {
            page = 1,
            limit = 20,
            search = '',
            statusFilter = 'todos',
            planFilter = 'all',
            sortBy = 'name',
            sortOrder = 'ASC'
        } = req.query;

        const result = await Client.getAll({
            page: parseInt(page),
            limit: Math.min(parseInt(limit), 100),
            search,
            statusFilter,
            planFilter,
            sortBy,
            sortOrder
        });
        
        res.json(result);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.getById = async (req, res) => {
    try {
        const client = await Client.getById(req.params.id);
        if (!client) return res.status(404).json({ message: 'Client not found' });
        res.json(client);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.create = async (req, res) => {
    try {
        const id = await Client.create(req.body);
        res.status(201).json({ id, message: 'Client created' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.update = async (req, res) => {
    try {
        await Client.update(req.params.id, req.body);
        res.json({ message: 'Client updated' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.delete = async (req, res) => {
    try {
        await Client.delete(req.params.id);
        res.json({ message: 'Client deleted' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

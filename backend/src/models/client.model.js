const db = require('../config/db');
const { getLimaDateString, calculateNextDueDateYmd, addMonthsToYmd } = require('../utils/date.util');

let suspensionSchemaReadyPromise = null;

async function ensureSuspensionSchema() {
    if (!suspensionSchemaReadyPromise) {
        suspensionSchemaReadyPromise = (async () => {
            await db.query("ALTER TABLE clients MODIFY status ENUM('pagado', 'pendiente', 'vencido', 'activo', 'suspendido') DEFAULT 'activo'");

                        const [columns] = await db.query(
                                `SELECT COLUMN_NAME
                                 FROM information_schema.COLUMNS
                                 WHERE TABLE_SCHEMA = DATABASE()
                                     AND TABLE_NAME = 'clients'
                                     AND COLUMN_NAME IN ('suspended_until', 'suspended_at', 'suspension_reason', 'suspension_period')`
                        );

                        const existingColumns = new Set(columns.map((row) => row.COLUMN_NAME));

            if (!existingColumns.has('suspended_until')) {
                await db.query('ALTER TABLE clients ADD COLUMN suspended_until DATE NULL AFTER due_date');
            }

            if (!existingColumns.has('suspended_at')) {
                await db.query('ALTER TABLE clients ADD COLUMN suspended_at DATETIME NULL AFTER suspended_until');
            }

            if (!existingColumns.has('suspension_reason')) {
                await db.query('ALTER TABLE clients ADD COLUMN suspension_reason TEXT NULL AFTER suspended_at');
            }

            if (!existingColumns.has('suspension_period')) {
                await db.query('ALTER TABLE clients ADD COLUMN suspension_period VARCHAR(20) NULL AFTER suspension_reason');
            }
        })().catch((error) => {
            suspensionSchemaReadyPromise = null;
            throw error;
        });
    }

    return suspensionSchemaReadyPromise;
}

function normalizeSuspensionState(clientData) {
    const status = String(clientData.status || 'activo').toLowerCase();
    const suspensionPeriod = String(clientData.suspension_period || clientData.suspension_months || '').trim().toLowerCase();
    const suspensionReason = String(clientData.suspension_reason || '').trim();

    if (status !== 'suspendido') {
        return {
            status,
            suspensionPeriod: null,
            suspendedUntil: null,
            suspendedAt: null,
            suspensionReason: null
        };
    }

    const today = getLimaDateString();
    const todayDay = Number(today.slice(-2));
    let suspendedUntil = null;

    if (suspensionPeriod && suspensionPeriod !== 'manual' && suspensionPeriod !== 'indefinido' && suspensionPeriod !== 'hasta_reactivar') {
        const months = Number(suspensionPeriod);
        if (Number.isFinite(months) && months > 0) {
            suspendedUntil = addMonthsToYmd(today, months, todayDay);
        }
    }

    return {
        status: 'suspendido',
        suspensionPeriod: suspensionPeriod || 'manual',
        suspendedUntil,
        suspendedAt: today,
        suspensionReason: suspensionReason || null
    };
}

class ClientModel {
    static calculateNextDueDate(paymentDay, baseDate = new Date()) {
        return calculateNextDueDateYmd(paymentDay, baseDate);
    }

    static async syncClientStates() {
        await ensureSuspensionSchema();

        const now = getLimaDateString();

        const [expiredSuspensions] = await db.query(
            `SELECT id, payment_day
             FROM clients
             WHERE status = 'suspendido'
               AND suspended_until IS NOT NULL
               AND suspended_until <= ?`,
            [now]
        );

        for (const client of expiredSuspensions) {
            const dueDate = this.calculateNextDueDate(client.payment_day, new Date());
            await db.query(
                `UPDATE clients
                 SET status = 'activo',
                     due_date = ?,
                     suspended_until = NULL,
                     suspended_at = NULL,
                     suspension_reason = NULL
                 WHERE id = ?`,
                [dueDate, client.id]
            );
        }
    }

    static async getTotalCount(filters = {}) {
        const { search = '', statusFilter = 'todos', planFilter = 'all' } = filters;
        
        let whereClause = '';
        const params = [];
        const conditions = [];

        if (search) {
            conditions.push(`(
                LOWER(c.name) LIKE ? OR 
                LOWER(c.dni) LIKE ? OR 
                LOWER(c.phone) LIKE ? OR 
                LOWER(c.address) LIKE ? OR
                LOWER(c.status) LIKE ?
            )`);
            const searchTerm = `%${search.toLowerCase()}%`;
            params.push(searchTerm, searchTerm, searchTerm, searchTerm, searchTerm);
        }

        if (statusFilter !== 'todos') {
            if (statusFilter === 'activo') {
                conditions.push(`(c.status != 'suspendido' AND c.status != 'pagado' AND c.status != 'vencido')`);
            } else if (statusFilter === 'suspendido') {
                conditions.push(`c.status = 'suspendido'`);
            }
        }

        if (planFilter !== 'all') {
            conditions.push(`c.plan_id = ?`);
            params.push(planFilter);
        }

        if (conditions.length > 0) {
            whereClause = 'WHERE ' + conditions.join(' AND ');
        }

        const [rows] = await db.query(
            `SELECT COUNT(*) as total FROM clients c ${whereClause}`,
            params
        );
        return rows[0].total;
    }

    static async getAll(options = {}) {
        const { 
            page = 1, 
            limit = 20, 
            search = '', 
            statusFilter = 'todos', 
            planFilter = 'all',
            sortBy = 'name',
            sortOrder = 'ASC'
        } = options;

        const offset = (page - 1) * limit;

        try {
            await this.syncClientStates();
            const now = getLimaDateString();
            await db.query(`
                UPDATE clients 
                SET status = 'vencido' 
                WHERE due_date < ? AND status NOT IN ('vencido', 'suspendido', 'pagado')
            `, [now]);
        } catch (e) {
            console.error('Error actualizando estados:', e);
        }

        let whereClause = '';
        const params = [];
        const conditions = [];

        if (search) {
            conditions.push(`(
                LOWER(c.name) LIKE ? OR 
                LOWER(c.dni) LIKE ? OR 
                LOWER(c.phone) LIKE ? OR 
                LOWER(c.address) LIKE ? OR
                LOWER(c.status) LIKE ?
            )`);
            const searchTerm = `%${search.toLowerCase()}%`;
            params.push(searchTerm, searchTerm, searchTerm, searchTerm, searchTerm);
        }

        if (statusFilter !== 'todos') {
            if (statusFilter === 'activo') {
                conditions.push(`(c.status != 'suspendido' AND c.status != 'pagado' AND c.status != 'vencido')`);
            } else if (statusFilter === 'suspendido') {
                conditions.push(`c.status = 'suspendido'`);
            }
        }

        if (planFilter !== 'all') {
            conditions.push(`c.plan_id = ?`);
            params.push(planFilter);
        }

        if (conditions.length > 0) {
            whereClause = 'WHERE ' + conditions.join(' AND ');
        }

        const validSortColumns = ['name', 'dni', 'phone', 'address', 'status', 'due_date', 'payment_day', 'monthly_amount', 'plan_name', 'created_at'];
        const validSortOrders = ['ASC', 'DESC'];
        const safeSortBy = validSortColumns.includes(sortBy) ? sortBy : 'name';
        const safeSortOrder = validSortOrders.includes(sortOrder.toUpperCase()) ? sortOrder.toUpperCase() : 'ASC';

        const [rows] = await db.query(`
            SELECT c.*, p.name as plan_name, p.color as plan_color,
            DATE_FORMAT(c.due_date, '%Y-%m-%d') as due_date,
            DATE_FORMAT(c.installation_date, '%Y-%m-%d') as installation_date,
            DATE_FORMAT(c.suspended_until, '%Y-%m-%d') as suspended_until,
            DATE_FORMAT((SELECT MAX(payment_date) FROM payments WHERE client_id = c.id), '%Y-%m-%d %H:%i:%s') as last_payment_date
            FROM clients c 
            LEFT JOIN plans p ON c.plan_id = p.id
            ${whereClause}
            ORDER BY c.${safeSortBy} ${safeSortOrder}
            LIMIT ? OFFSET ?
        `, [...params, limit, offset]);

        const total = await this.getTotalCount({ search, statusFilter, planFilter });
        const totalPages = Math.ceil(total / limit);

        return {
            data: rows,
            total,
            page,
            limit,
            totalPages
        };
    }

    static async getById(id) {
        await this.syncClientStates().catch((error) => {
            console.error('Error sincronizando estados antes de getById:', error);
        });
        const [rows] = await db.query(
            `SELECT c.*,
                    DATE_FORMAT(c.due_date, '%Y-%m-%d') as due_date,
                    DATE_FORMAT(c.installation_date, '%Y-%m-%d') as installation_date,
                    DATE_FORMAT(c.suspended_until, '%Y-%m-%d') as suspended_until
             FROM clients c
             WHERE c.id = ?`,
            [id]
        );
        return rows[0];
    }

    static async create(clientData) {
        await ensureSuspensionSchema();

        const { 
            name, dni, phone, plan_id, monthly_amount, payment_day,
            address = '', status = 'activo', installation_date = null,
            installation_type = 'FTTH', wifi_name = '', wifi_pass = '',
            network_user = '', network_pass = ''
        } = clientData;

        const suspension = normalizeSuspensionState(clientData);

        // Calcular próxima fecha de vencimiento basada en el día de pago
        const dueDate = this.calculateNextDueDate(payment_day);

        const [result] = await db.query(
            'INSERT INTO clients (name, dni, address, phone, plan_id, monthly_amount, payment_day, due_date, installation_date, installation_type, wifi_name, wifi_pass, network_user, network_pass, status, suspended_until, suspended_at, suspension_reason, suspension_period) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [name, dni, address, phone, plan_id, monthly_amount, payment_day, dueDate, installation_date || null, installation_type, wifi_name, wifi_pass, network_user, network_pass, suspension.status || status, suspension.suspendedUntil, suspension.suspendedAt, suspension.suspensionReason, suspension.suspensionPeriod]
        );
        return result.insertId;
    }

    static async update(id, clientData) {
        await ensureSuspensionSchema();

        const { 
            name, dni, address, phone, plan_id, monthly_amount, payment_day, 
            installation_date, installation_type, wifi_name, wifi_pass, 
            network_user, network_pass, status 
        } = clientData;
        const suspension = normalizeSuspensionState(clientData);
        
        // Recalcular due_date si el payment_day ha cambiado
        const dueDate = this.calculateNextDueDate(payment_day);

        await db.query(
            'UPDATE clients SET name = ?, dni = ?, address = ?, phone = ?, plan_id = ?, monthly_amount = ?, payment_day = ?, due_date = ?, installation_date = ?, installation_type = ?, wifi_name = ?, wifi_pass = ?, network_user = ?, network_pass = ?, status = ?, suspended_until = ?, suspended_at = ?, suspension_reason = ?, suspension_period = ? WHERE id = ?',
            [name, dni, address, phone, plan_id, monthly_amount, payment_day, dueDate, installation_date || null, installation_type, wifi_name, wifi_pass, network_user, network_pass, suspension.status || status, suspension.suspendedUntil, suspension.suspendedAt, suspension.suspensionReason, suspension.suspensionPeriod, id]
        );
    }

    static async delete(id) {
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();

            // Evita errores de FK eliminando datos dependientes primero.
            await connection.query('DELETE FROM wa_logs WHERE client_id = ?', [id]);
            await connection.query('DELETE FROM payments WHERE client_id = ?', [id]);
            await connection.query('DELETE FROM clients WHERE id = ?', [id]);

            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
    }
}

module.exports = ClientModel;

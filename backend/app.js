require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./src/config/db');
const { authenticateToken } = require('./src/middleware/auth.middleware');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '8h';

// Middleware
app.use(cors());
app.use(bodyParser.json({ limit: process.env.BODY_LIMIT || '25mb' }));
app.use(bodyParser.urlencoded({ extended: true, limit: process.env.BODY_LIMIT || '25mb' }));

// Rutas
const clientRoutes = require('./src/routes/client.routes');
const paymentRoutes = require('./src/routes/payment.routes');
const planRoutes = require('./src/routes/plan.routes');
const whatsappRoutes = require('./src/routes/whatsapp.routes');
const messageTemplateRoutes = require('./src/routes/message-template.routes');

if (!JWT_SECRET) {
    console.error('Falta configurar JWT_SECRET en variables de entorno.');
    process.exit(1);
}

console.log('DB target:', {
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    database: process.env.DB_NAME,
    nodeEnv: process.env.NODE_ENV
});

async function migrateLegacyPlaintextPasswords() {
    try {
        const [tables] = await db.query("SHOW TABLES LIKE 'users'");
        if (!tables.length) {
            return;
        }

        const [users] = await db.query('SELECT id, password FROM users');

        for (const user of users) {
            const isHashed = /^\$2[aby]\$\d{2}\$/.test(user.password || '');
            if (isHashed) continue;

            const hashedPassword = await bcrypt.hash(user.password, 10);
            await db.query('UPDATE users SET password = ? WHERE id = ?', [hashedPassword, user.id]);
        }
    } catch (error) {
        console.error('Error migrando contraseñas legadas:', error);
    }
}

async function ensureDefaultAdminUser() {
    try {
        const [tables] = await db.query("SHOW TABLES LIKE 'users'");
        if (!tables.length) {
            return;
        }

        const [rows] = await db.query('SELECT id FROM users WHERE LOWER(TRIM(username)) = LOWER(?) LIMIT 1', ['admin']);
        if (rows.length) {
            return;
        }

        const defaultPassword = await bcrypt.hash('admin', 10);
        await db.query('INSERT INTO users (username, password, role) VALUES (?, ?, ?)', ['admin', defaultPassword, 'admin']);
        console.log('Usuario admin por defecto creado en la base de datos.');
    } catch (error) {
        console.error('Error asegurando usuario admin por defecto:', error);
    }
}

// Ruta de Login
app.post('/api/login', async (req, res) => {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');

    if (!username || !password) {
        return res.status(400).json({ success: false, message: 'Usuario y contraseña requeridos' });
    }

    try {
        const [rows] = await db.query('SELECT * FROM users WHERE LOWER(TRIM(username)) = LOWER(?) LIMIT 1', [username]);
        if (!rows.length) {
            return res.status(401).json({ success: false, message: 'Credenciales inválidas' });
        }

        const user = rows[0];
        let isValid = false;

        const isHashed = /^\$2[aby]\$\d{2}\$/.test(user.password || '');
        if (isHashed) {
            isValid = await bcrypt.compare(password, user.password);
        } else {
            // Compatibilidad con registros legados en texto plano
            isValid = user.password === password;
            if (isValid) {
                const hashedPassword = await bcrypt.hash(password, 10);
                await db.query('UPDATE users SET password = ? WHERE id = ?', [hashedPassword, user.id]);
            }
        }

        if (!isValid) {
            return res.status(401).json({ success: false, message: 'Credenciales inválidas' });
        }

        const token = jwt.sign(
            { id: user.id, username: user.username, role: user.role || 'admin' },
            JWT_SECRET,
            { expiresIn: JWT_EXPIRES_IN }
        );

        return res.json({
            success: true,
            token,
            user: {
                id: user.id,
                username: user.username,
                role: user.role || 'admin',
                created_at: user.created_at
            }
        });
    } catch (error) {
        return res.status(500).json({ error: error.message });
    }
});

// Obtener perfil del usuario autenticado
app.get('/api/user/profile', authenticateToken, async (req, res) => {
    try {
        const [rows] = await db.query('SELECT id, username, role, created_at FROM users WHERE id = ?', [req.user.id]);
        if (!rows.length) {
            return res.status(404).json({ success: false, message: 'Usuario no encontrado' });
        }
        res.json({ success: true, user: rows[0] });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// Actualizar username
app.put('/api/user/username', authenticateToken, async (req, res) => {
    const newUsername = String(req.body.username || '').trim();
    if (!newUsername || newUsername.length < 3) {
        return res.status(400).json({ success: false, message: 'El usuario debe tener al menos 3 caracteres' });
    }
    try {
        // Verificar si ya existe
        const [existing] = await db.query('SELECT id FROM users WHERE LOWER(TRIM(username)) = LOWER(?) AND id != ?', [newUsername, req.user.id]);
        if (existing.length) {
            return res.status(409).json({ success: false, message: 'El usuario ya existe' });
        }
        await db.query('UPDATE users SET username = ? WHERE id = ?', [newUsername, req.user.id]);
        res.json({ success: true, message: 'Usuario actualizado correctamente', username: newUsername });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// Cambiar contraseña
app.put('/api/user/password', authenticateToken, async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword || newPassword.length < 6) {
        return res.status(400).json({ success: false, message: 'Contraseña actual y nueva (mínimo 6 caracteres) requeridas' });
    }
    try {
        const [rows] = await db.query('SELECT password FROM users WHERE id = ?', [req.user.id]);
        if (!rows.length) {
            return res.status(404).json({ success: false, message: 'Usuario no encontrado' });
        }
        const user = rows[0];
        const isHashed = /^\$2[aby]\$\d{2}\$/.test(user.password || '');
        let isValid = false;
        if (isHashed) {
            isValid = await bcrypt.compare(currentPassword, user.password);
        } else {
            isValid = user.password === currentPassword;
        }
        if (!isValid) {
            return res.status(401).json({ success: false, message: 'Contraseña actual incorrecta' });
        }
        const hashedPassword = await bcrypt.hash(newPassword, 10);
        await db.query('UPDATE users SET password = ? WHERE id = ?', [hashedPassword, req.user.id]);
        res.json({ success: true, message: 'Contraseña actualizada correctamente' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

app.get('/api/debug/db', async (req, res) => {
    try {
        const [databaseRows] = await db.query('SELECT DATABASE() AS current_database');
        const [userRows] = await db.query('SELECT COUNT(*) AS total_users FROM users');
        const [sampleUsers] = await db.query('SELECT id, username, role, created_at FROM users ORDER BY id ASC LIMIT 5');

        return res.json({
            envDatabase: process.env.DB_NAME || null,
            currentDatabase: databaseRows[0]?.current_database || null,
            totalUsers: userRows[0]?.total_users || 0,
            sampleUsers
        });
    } catch (error) {
        return res.status(500).json({
            error: error.message,
            envDatabase: process.env.DB_NAME || null
        });
    }
});

app.use('/api/clients', authenticateToken, clientRoutes);
app.use('/api/payments', authenticateToken, paymentRoutes);
app.use('/api/plans', authenticateToken, planRoutes);
app.use('/api/whatsapp', authenticateToken, whatsappRoutes);
app.use('/api/message-templates', authenticateToken, messageTemplateRoutes);

// Health check
app.get('/', (req, res) => {
    res.json({ message: 'NetAdmin Pro API is running on Node.js!' });
});

// Start Server
async function startServer() {
    await migrateLegacyPlaintextPasswords();
    await ensureDefaultAdminUser();
    app.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
    });
}

startServer();

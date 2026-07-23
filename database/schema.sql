-- Esquema de Base de Datos para NetAdmin Pro
-- Para importar en MySQL de Plesk

CREATE DATABASE IF NOT EXISTS netadmin_db;
USE netadmin_db;

-- Eliminar tablas existentes para una reinstalación limpia (respetando llaves foráneas)
SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS wa_logs;
DROP TABLE IF EXISTS message_templates;
DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS clients;
DROP TABLE IF EXISTS plans;
DROP TABLE IF EXISTS users;
SET FOREIGN_KEY_CHECKS = 1;

-- Tabla de Usuarios (para el Login)
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    role VARCHAR(20) DEFAULT 'admin',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Tabla de Planes
CREATE TABLE IF NOT EXISTS plans (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(50) NOT NULL UNIQUE,
    price DECIMAL(10,2) NOT NULL,
    features TEXT, -- JSON o texto con las características
    color VARCHAR(20)
);

-- Tabla de Clientes
CREATE TABLE IF NOT EXISTS clients (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    dni VARCHAR(20) NOT NULL UNIQUE,
    address TEXT,
    phone VARCHAR(20) NOT NULL,
    plan_id INT,
    monthly_amount DECIMAL(10,2),
    payment_day INT, -- Día del mes (1-31)
    due_date DATE,
    suspended_until DATE NULL,
    suspended_at DATETIME NULL,
    suspension_reason TEXT NULL,
    suspension_period VARCHAR(20) NULL,
    installation_date DATE,
    installation_type VARCHAR(50),
    wifi_name VARCHAR(50),
    wifi_pass VARCHAR(50),
    network_user VARCHAR(50),
    network_pass VARCHAR(50),
    status ENUM('pagado', 'pendiente', 'vencido', 'activo', 'suspendido') DEFAULT 'activo',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (plan_id) REFERENCES plans(id)
);

-- Tabla de Pagos
CREATE TABLE IF NOT EXISTS payments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    client_id INT NOT NULL,
    amount DECIMAL(10,2) NOT NULL,
    payment_date DATETIME NOT NULL,
    method VARCHAR(50) NOT NULL,
    receipt_number VARCHAR(20),
    observations TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (client_id) REFERENCES clients(id)
);

-- Tabla de Log de WhatsApp
CREATE TABLE IF NOT EXISTS wa_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    client_id INT NOT NULL,
    type VARCHAR(50) NOT NULL, -- 'pre', 'dia', 'venc'
    sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    status VARCHAR(20) DEFAULT 'enviado',
    FOREIGN KEY (client_id) REFERENCES clients(id)
);

-- Tabla de Plantillas de Mensajes
CREATE TABLE IF NOT EXISTS message_templates (
    id INT AUTO_INCREMENT PRIMARY KEY,
    reminder_message TEXT NOT NULL,
    pdf_message TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Datos iniciales de Planes
INSERT INTO plans (name, price, color, features) VALUES 
('básico', 30.00, 'var(--text3)', '10 Mbps, 1 dispositivo, Soporte estándar'),
('estándar', 50.00, 'var(--blue)', '25 Mbps, 3 dispositivos, Soporte 24h'),
('profesional', 80.00, 'var(--amber)', '50 Mbps, 6 dispositivos, IP Fija incluida'),
('empresa', 150.00, 'var(--green)', '100 Mbps, Ilimitados, SLA 99.9%');

-- Usuario administrador por defecto (password: admin)
-- Recomendado: cambiar la contraseña luego del primer acceso.
INSERT INTO users (username, password) VALUES ('admin', '$2a$10$n4lgKizfcPps9EPGz1aGd.O9FEqQX2v3cY74UPhZdiCiR7vOCngcG');

-- Plantillas iniciales de mensajes
INSERT INTO message_templates (reminder_message, pdf_message) VALUES 
('Hola {client_name}, te recordamos tu pago del plan {plan_name}. Monto pendiente: S/ {monthly_amount}. Fecha de vencimiento: {due_date}. Gracias. UltraNet.',
 'Hola {client_name}, adjuntamos tu boleta {receipt_number}. Fecha: {payment_date}. Monto pagado: S/ {amount}. Metodo: {method}. Gracias por tu preferencia. UltraNet.');

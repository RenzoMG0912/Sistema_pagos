const API_URL = 'https://ultra.teamhsec.com/api'; // Cambiar por el dominio real en Plesk

function getAuthHeaders(includeJson = true) {
    const token = sessionStorage.getItem('token');
    const headers = {};

    if (includeJson) {
        headers['Content-Type'] = 'application/json';
    }

    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    return headers;
}

async function handleResponse(res) {
    if (res.status === 401) {
        if (typeof clearSession === 'function') {
            clearSession();
        } else {
            sessionStorage.removeItem('isAuth');
            sessionStorage.removeItem('user');
            sessionStorage.removeItem('token');
        }

        if (typeof showLoginScreen === 'function') {
            showLoginScreen();
        }

        throw new Error('Sesion expirada');
    }

    const contentType = res.headers.get('content-type') || '';
    const responseText = await res.text();

    if (!responseText) {
        if (!res.ok) {
            throw new Error(`Error HTTP ${res.status}`);
        }
        return null;
    }

    if (contentType.includes('application/json')) {
        const jsonPayload = JSON.parse(responseText);
        if (!res.ok) {
            if (res.status === 403) {
                throw new Error(jsonPayload.message || jsonPayload.error || 'Acceso denegado');
            }
            throw new Error(jsonPayload.message || jsonPayload.error || `Error HTTP ${res.status}`);
        }
        return jsonPayload;
    }

    if (!res.ok) {
        if (res.status === 403) {
            throw new Error(responseText || 'Acceso denegado');
        }
        throw new Error(responseText);
    }

    return responseText;
}

const Api = {
    async get(endpoint) {
        const res = await fetch(`${API_URL}${endpoint}`, {
            headers: getAuthHeaders(false)
        });
        return await handleResponse(res);
    },
    async post(endpoint, data) {
        const res = await fetch(`${API_URL}${endpoint}`, {
            method: 'POST',
            headers: getAuthHeaders(true),
            body: JSON.stringify(data)
        });
        return await handleResponse(res);
    },
    async put(endpoint, data) {
        const res = await fetch(`${API_URL}${endpoint}`, {
            method: 'PUT',
            headers: getAuthHeaders(true),
            body: JSON.stringify(data)
        });
        return await handleResponse(res);
    },
    async delete(endpoint) {
        const res = await fetch(`${API_URL}${endpoint}`, {
            method: 'DELETE',
            headers: getAuthHeaders(false)
        });
        return await handleResponse(res);
    }
};

// Servicios específicos
const ClientService = {
    getAll: (params = {}) => {
        const query = new URLSearchParams(params).toString();
        return Api.get(`/clients${query ? '?' + query : ''}`);
    },
    // Obtiene TODOS los clientes sin paginación (para dashboard/stats)
    getAllForStats: async () => {
        const allClients = [];
        let page = 1;
        const limit = 100; // max del backend
        while (true) {
            const result = await Api.get(`/clients?page=${page}&limit=${limit}`);
            if (!result.data || result.data.length === 0) break;
            allClients.push(...result.data);
            if (page >= result.totalPages) break;
            page++;
        }
        return allClients;
    },
    getById: (id) => Api.get(`/clients/${id}`),
    create: (data) => Api.post('/clients', data),
    update: (id, data) => Api.put(`/clients/${id}`, data),
    delete: (id) => Api.delete(`/clients/${id}`)
};

const PaymentService = {
    getAll: (params = {}) => {
        const query = new URLSearchParams(params).toString();
        return Api.get(`/payments${query ? '?' + query : ''}`);
    },
    // Obtiene TODOS los pagos sin paginación (para dashboard/stats)
    getAllForStats: async () => {
        const allPayments = [];
        let page = 1;
        const limit = 100;
        while (true) {
            const result = await Api.get(`/payments?page=${page}&limit=${limit}`);
            if (!result.data || result.data.length === 0) break;
            allPayments.push(...result.data);
            if (page >= result.totalPages) break;
            page++;
        }
        return allPayments;
    }
};

const PlanService = {
    getAll: () => Api.get('/plans'),
    getAllForStats: async () => {
        const allPlans = [];
        let page = 1;
        const limit = 100;
        while (true) {
            const result = await Api.get(`/plans?page=${page}&limit=${limit}`);
            if (!result.data || result.data.length === 0) break;
            allPlans.push(...result.data);
            if (page >= result.totalPages) break;
            page++;
        }
        return allPlans;
    }
};

const WhatsAppService = {
    getStatus: () => Api.get('/whatsapp/status'),
    sendManual: (data) => Api.post('/whatsapp/send', data),
    getLogs: async (limit = 100) => {
        const token = sessionStorage.getItem('token');
        try {
            const res = await fetch(`${API_URL}/whatsapp/logs?limit=${encodeURIComponent(limit)}`, {
                headers: token ? { Authorization: `Bearer ${token}` } : {}
            });

            const contentType = res.headers.get('content-type') || '';
            const text = await res.text();

            if (!res.ok) {
                if (res.status === 401 || res.status === 403) {
                    return [];
                }
                throw new Error(text || `Error HTTP ${res.status}`);
            }

            if (!text) return [];
            if (contentType.includes('application/json')) {
                return JSON.parse(text);
            }
            return [];
        } catch (error) {
            console.warn('No se pudo cargar el historial de WhatsApp:', error);
            return [];
        }
    }
};

const MessageTemplateService = {
    get: () => Api.get('/message-templates'),
    update: (data) => Api.put('/message-templates', data)
};

const UserService = {
    getProfile: () => Api.get('/user/profile'),
    updateUsername: (username) => Api.put('/user/profile', { username }),
    changePassword: (current_password, new_password) => Api.put('/user/change-password', { current_password, new_password })
};

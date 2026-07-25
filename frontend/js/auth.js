// auth.js - Manejo de login y sesión
document.addEventListener('DOMContentLoaded', () => {
    const btnDL = document.getElementById('btnDL');
    if (btnDL) btnDL.onclick = login;

    const btnLogout = document.getElementById('btnLogout');
    if (btnLogout) btnLogout.onclick = logout;

    // Toggle Password Visibility
    const btnTogglePw = document.getElementById('btnTogglePw');
    const lp = document.getElementById('lp');
    if (btnTogglePw && lp) {
        btnTogglePw.onclick = () => {
            const isPw = lp.type === 'password';
            lp.type = isPw ? 'text' : 'password';
            btnTogglePw.innerHTML = isPw ? '<i data-lucide="eye" size="18"></i>' : '<i data-lucide="eye-off" size="18"></i>';
            lucide.createIcons();
        };
    }
});

function logout() {
    clearSession();
    showLoginScreen();
}

function clearSession() {
    sessionStorage.removeItem('isAuth');
    sessionStorage.removeItem('user');
    sessionStorage.removeItem('token');
}

function showLoginScreen() {
    const loginScreen = document.getElementById('loginScreen');
    const app = document.getElementById('app');

    if (loginScreen) {
        loginScreen.classList.remove('hidden');
    }

    if (app) {
        app.classList.add('hidden');
    }
}


async function login() {
    const lu = document.getElementById('lu').value;
    const lp = document.getElementById('lp').value;
    const loginErr = document.getElementById('loginErr');
    
    if (!lu || !lp) {
        showError('Ingrese usuario y contraseña');
        return;
    }

    try {
        const res = await fetch(`${API_URL}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: lu, password: lp })
        });

        const contentType = res.headers.get('content-type') || '';
        const payload = contentType.includes('application/json')
            ? await res.json()
            : { message: await res.text() };

        if (res.ok && payload.success) {
            sessionStorage.setItem('isAuth', 'true');
            sessionStorage.setItem('user', JSON.stringify(payload.user));
            sessionStorage.setItem('token', payload.token);
            document.getElementById('loginScreen').classList.add('hidden');
            document.getElementById('app').classList.remove('hidden');
            // Cargar datos
            if (typeof initAll === 'function') initAll();
            // Actualizar footer del sidebar con datos del usuario
            updateSidebarUser(payload.user);
        } else {
            showError(payload.message || payload.error || 'Usuario o contraseña incorrectos');
        }
    } catch (error) {
        showError(error.message || 'Error al conectar con el servidor');
    }
}

function updateSidebarUser(user) {
    if (!user) return;
    const nameEl = document.querySelector('.sf-n');
    const roleEl = document.querySelector('.sf-r');
    const avEl = document.querySelector('.sf-av');
    if (nameEl) nameEl.textContent = user.username;
    if (roleEl) roleEl.textContent = user.role || 'Administrador';
    if (avEl) avEl.textContent = user.username.charAt(0).toUpperCase();
}

function showError(msg) {
    const loginErr = document.getElementById('loginErr');
    loginErr.textContent = msg;
    loginErr.classList.add('show');
    setTimeout(() => loginErr.classList.remove('show'), 3000);
}

// Verificar sesión al cargar
if (sessionStorage.getItem('isAuth') === 'true') {
    document.getElementById('loginScreen').classList.add('hidden');
    document.getElementById('app').classList.remove('hidden');
    if (typeof initAll === 'function') {
        initAll();
    }
    // Actualizar footer del sidebar con datos de la sesión
    const user = JSON.parse(sessionStorage.getItem('user') || '{}');
    if (user.username) updateSidebarUser(user);
}
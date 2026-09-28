// Lógica de Temas (Claro / Oscuro)
const themeToggle = document.getElementById('themeToggle');
const body = document.body;
const appRoot = document.getElementById('app');
const mobileMenuBtn = document.getElementById('mobileMenuBtn');
const sidebarOverlay = document.getElementById('sbOverlay');

function closeMobileSidebar() {
    if (!appRoot) return;
    appRoot.classList.remove('sb-open');
    if (mobileMenuBtn) mobileMenuBtn.setAttribute('aria-expanded', 'false');
}

function openMobileSidebar() {
    if (!appRoot) return;
    appRoot.classList.add('sb-open');
    if (mobileMenuBtn) mobileMenuBtn.setAttribute('aria-expanded', 'true');
}

function setupMobileSidebar() {
    if (!appRoot || !mobileMenuBtn || !sidebarOverlay) return;

    mobileMenuBtn.addEventListener('click', () => {
        const isOpen = appRoot.classList.contains('sb-open');
        if (isOpen) {
            closeMobileSidebar();
            return;
        }
        openMobileSidebar();
    });

    sidebarOverlay.addEventListener('click', closeMobileSidebar);

    window.addEventListener('resize', () => {
        if (window.innerWidth > 1024) {
            closeMobileSidebar();
        }
    });
}

// Cargar tema guardado
const currentTheme = localStorage.getItem('theme') || 'dark';
if (currentTheme === 'light') {
    body.classList.add('light-mode');
    if (themeToggle) themeToggle.innerHTML = '<i data-lucide="sun" size="18"></i>';
} else {
    if (themeToggle) themeToggle.innerHTML = '<i data-lucide="moon" size="18"></i>';
}

themeToggle.addEventListener('click', () => {
    body.classList.toggle('light-mode');
    
    const isLight = body.classList.contains('light-mode');
    localStorage.setItem('theme', isLight ? 'light' : 'dark');
    
    // Actualizar icono de tema
    themeToggle.innerHTML = isLight ? '<i data-lucide="sun" size="18"></i>' : '<i data-lucide="moon" size="18"></i>';
    lucide.createIcons();
    
    // Opcional: Toast de notificación
    if (typeof toast === 'function') {
        toast('Tema cambiado', `Modo ${isLight ? 'claro' : 'oscuro'} activado`, 'i');
    }
});

// Lógica de Navegación y Páginas
window.showPage = function(pageId) {
    console.log('Ejecutando showPage para:', pageId);
    if (window.innerWidth <= 1024) closeMobileSidebar();
    
    // Actualizar menú activo
    document.querySelectorAll('.ni').forEach(i => i.classList.remove('active'));
    const sidebarItem = document.querySelector(`.ni[data-page="${pageId}"]`);
    if (sidebarItem) sidebarItem.classList.add('active');

    // Cambiar página
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    const targetPage = document.getElementById(`page-${pageId}`);
    
    if (targetPage) {
        targetPage.classList.add('active');
        
        // Formatear título (ej: registrar-pago -> Registrar Pago)
        const title = pageId.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
        const pageTitleEl = document.getElementById('pageTitle');
        if (pageTitleEl) pageTitleEl.textContent = title;
        
        console.log('Página activada:', pageId, 'Título:', title);
        
        // Cargar datos específicos de la página
        try {
            switch(pageId) {
                case 'dashboard':
                    if (typeof window.renderStats === 'function') window.renderStats();
                    if (typeof window.renderUpcomingDueDates === 'function') window.renderUpcomingDueDates();
                    if (typeof window.renderPlanDistribution === 'function') window.renderPlanDistribution();
                    if (typeof window.renderRecentPayments === 'function') window.renderRecentPayments();
                    if (typeof window.renderCalendar === 'function') window.renderCalendar();
                    break;
                case 'clientes':
                    if (typeof window.renderClients === 'function') window.renderClients('tbClFull');
                    break;
                case 'pagos':
                    if (typeof window.renderPaymentsPage === 'function') window.renderPaymentsPage();
                    break;
                case 'whatsapp':
                    if (typeof window.renderWhatsAppStatus === 'function') window.renderWhatsAppStatus();
                    break;
                case 'planes':
                    if (typeof window.renderPlans === 'function') window.renderPlans();
                    break;
                case 'mensajes':
                    if (typeof window.renderMessageTemplates === 'function') window.renderMessageTemplates();
                    break;
                case 'reportes':
                    if (typeof window.renderReports === 'function') window.renderReports();
                    if (typeof window.renderReportCalendar === 'function') window.renderReportCalendar();
                    break;
                case 'morosidad':
                    if (typeof window.renderDebtorsStats === 'function') window.renderDebtorsStats();
                    break;
                case 'notificaciones':
                    if (typeof window.renderNotifications === 'function') window.renderNotifications();
                    break;
                case 'perfil':
                    if (typeof window.renderProfile === 'function') window.renderProfile();
                    break;
            }
        } catch (err) {
            console.error('Error renderizando página:', pageId, err);
        }
    } else {
        console.warn('No se encontró la página:', `page-${pageId}`);
    }
}


// Inicialización general
document.addEventListener('DOMContentLoaded', () => {
    lucide.createIcons();
    console.log('NetAdmin Pro cargado correctamente.');
    setupMobileSidebar();

    const dashboardLinks = document.querySelectorAll('.dash-link[data-client-filter]');
    dashboardLinks.forEach((card) => {
        card.addEventListener('click', () => {
            const statusFilter = card.dataset.clientFilter || 'todos';

            // "Por vencer" son clientes que todavia tienen tiempo: se listan en un modal
            // con sus dias de pago y su estado, no en la pagina de morosos.
            if (statusFilter === 'pendiente') {
                if (typeof window.openUpcomingDueModal === 'function') {
                    window.openUpcomingDueModal();
                }
                return;
            }

            // Los servicios vencidos si viven en la pagina de morosos
            if (statusFilter === 'vencido') {
                if (typeof window.showPage === 'function') {
                    window.showPage('morosidad');
                }
                return;
            }

            const clientStatuses = new Set(['todos', 'activo', 'suspendido']);
            if (!clientStatuses.has(statusFilter)) {
                if (typeof window.showPage === 'function') {
                    window.showPage('reportes');
                }
                return;
            }

            if (typeof window.showPage === 'function') {
                window.showPage('clientes');
            }

            const clientTabs = document.getElementById('clientTabs');
            if (!clientTabs) return;

            const targetTab = clientTabs.querySelector(`.tab-btn[data-filter="${statusFilter}"]`) || clientTabs.querySelector('.tab-btn[data-filter="todos"]');
            if (!targetTab) return;

            targetTab.click();
        });
    });

    const dashboardNavCards = document.querySelectorAll('.dash-nav-card[data-nav-page]');
    dashboardNavCards.forEach((card) => {
        card.addEventListener('click', (event) => {
            // Si el clic nace de un control interno (botones, enlaces, nombres de cliente)
            // se respeta esa acción y no se navega desde la tarjeta.
            if (event.target.closest('button, a, input, select, .cl-name-link')) return;

            const targetPage = card.dataset.navPage;
            if (!targetPage || typeof window.showPage !== 'function') return;
            window.showPage(targetPage);
        });
    });

    const hasActiveSession = sessionStorage.getItem('isAuth') === 'true' && !!sessionStorage.getItem('token');
    if (hasActiveSession && typeof window.renderNotifications === 'function') {
        window.renderNotifications();
    }
});

/* BLUEPRINT-JS-START */
// 🚀 Auto-generado para typescript: 11/29/2026, 10:49:44 PM

'use strict';

console.log('✅ 10 funciones y 0 clases detectadas');

// Funciones interactivas
function demo_GoogleButton() {
    console.log('▶️ Ejecutando: GoogleButton()');
    alert('Función GoogleButton() ejecutada');
}

function demo_AuthFlow() {
    console.log('▶️ Ejecutando: AuthFlow()');
    alert('Función AuthFlow() ejecutada');
}

function demo_years() {
    console.log('▶️ Ejecutando: years()');
    alert('Función years() ejecutada');
}

function demo_show() {
    console.log('▶️ Ejecutando: show()');
    alert('Función show() ejecutada');
}

function demo_set() {
    console.log('▶️ Ejecutando: set()');
    alert('Función set() ejecutada');
}

function demo_accept() {
    console.log('▶️ Ejecutando: accept()');
    alert('Función accept() ejecutada');
}

function demo_switchView() {
    console.log('▶️ Ejecutando: switchView()');
    alert('Función switchView() ejecutada');
}

function demo_google() {
    console.log('▶️ Ejecutando: google()');
    alert('Función google() ejecutada');
}

function demo_submit() {
    console.log('▶️ Ejecutando: submit()');
    alert('Función submit() ejecutada');
}

function demo_visibleDetail() {
    console.log('▶️ Ejecutando: visibleDetail()');
    alert('Función visibleDetail() ejecutada');
}


// 🛒 Lógica de Tienda Automática con MockServer
function addToCart(product, price) {
    const item = { 
        product, 
        price, 
        date: new Date().toLocaleString() 
    };
    
    if (window.MockServer) {
        MockServer.save('orders', item);
        console.log('📦 Pedido guardado:', item);
        
        // Disparar evento para actualizar historial
        window.dispatchEvent(new CustomEvent('orderUpdated'));
    } else {
        alert('¡' + product + ' añadido al carrito!');
    }
    updateCartUI();
}

function updateCartUI() {
    const badge = document.getElementById('cart-badge');
    if (badge && window.MockServer) {
        badge.innerText = MockServer.get('orders').length;
    }
}

console.log('🛍️ Sistema de Tienda Pro con Persistencia listo.');

// 📜 Sistema de Historial de Pedidos Automático
window.StoreHistory = {
    init() {
        console.log('📜 Historial de Tienda Activado');
        this.render();
        
        // Escuchar actualizaciones de pedidos
        window.addEventListener('orderUpdated', () => this.render());
        
        // También refrescar periódicamente o si cambia localStorage
        window.addEventListener('storage', () => this.render());
    },
    
    render() {
        const historyList = document.getElementById('order-history-list');
        if (!historyList || !window.MockServer) return;
        
        const orders = MockServer.get('orders').reverse(); // Ver los más nuevos primero
        
        if (orders.length === 0) {
            historyList.innerHTML = '<p style="color: #666; font-style: italic;">No hay pedidos registrados aún.</p>';
            return;
        }
        
        let html = '<table class="history-table">';
        html += '<thead><tr><th>Fecha</th><th>Producto</th><th>Precio</th><th>Acción</th></tr></thead>';
        html += '<tbody>';
        
        orders.forEach(order => {
            html += '<tr>';
            html += '<td>' + order.date + '</td>';
            html += '<td style="font-weight: bold;">' + order.product + '</td>';
            html += '<td style="color: #10b981; font-weight: bold;">' + order.price + '</td>';
            html += '<td><button class="btn-delete-sm" onclick="MockServer.delete(\'orders\', \'' + order.id_uuid + '\'); window.dispatchEvent(new CustomEvent(\'orderUpdated\'));">🗑️</button></td>';
            html += '</tr>';
        });
        
        html += '</tbody></table>';
        historyList.innerHTML = html;
        console.log('✅ Historial renderizado:', orders.length, 'pedidos');
    }
};

document.addEventListener('DOMContentLoaded', () => StoreHistory.init());

// 🧬 Servidor Universal de Datos (Multi-Use)
window.MockServer = {
    save(collection, data) {
        const items = JSON.parse(localStorage.getItem(collection) || '[]');
        items.push({ ...data, id_uuid: Math.random().toString(36).substr(2, 9) });
        localStorage.setItem(collection, JSON.stringify(items));
        console.log('📁 Guardado en ['+collection+']:', data);
        if (window.AdminConsole) AdminConsole.refresh();
    },
    get(collection) {
        return JSON.parse(localStorage.getItem(collection) || '[]');
    },
    delete(collection, id) {
        const items = this.get(collection).filter(i => i.id_uuid !== id);
        localStorage.setItem(collection, JSON.stringify(items));
        if (window.AdminConsole) AdminConsole.refresh();
    },
    clear(collection) {
        localStorage.removeItem(collection);
        if (window.AdminConsole) AdminConsole.refresh();
    }
};

// 🛠️ Consola de Administración Visual
window.AdminConsole = {
    isOpen: false,
    init() {
        const btn = document.createElement('div');
        btn.id = 'admin-btn'; btn.innerHTML = '🛠️';
        btn.onclick = () => this.toggle();
        document.body.appendChild(btn);

        const panel = document.createElement('div');
        panel.id = 'admin-panel';
        panel.innerHTML = '<h3>🛠️ Admin Console</h3><div id="admin-content"></div><button onclick="AdminConsole.toggle()">Cerrar</button>';
        document.body.appendChild(panel);
        this.refresh();
    },
    toggle() { 
        this.isOpen = !this.isOpen;
        document.getElementById('admin-panel').style.display = this.isOpen ? 'block' : 'none';
    },
    refresh() {
        const content = document.getElementById('admin-content');
        if (!content) return;
        let html = '';
        const collections = ['orders', 'highscores', 'logs', 'users'];
        collections.forEach(c => {
            const data = MockServer.get(c);
            if (data.length > 0) {
                html += '<h4>'+c.toUpperCase()+' ('+data.length+')</h4><table>';
                data.slice(-5).forEach(i => {
                    html += '<tr><td>'+JSON.stringify(i).substr(0,40)+'...</td><td><button onclick="MockServer.delete(\''+c+'\', \''+i.id_uuid+'\')">🗑️</button></td></tr>';
                });
                html += '</table>';
            }
        });
        content.innerHTML = html || '<p>Esperando datos...</p>';
    }
};
document.addEventListener('DOMContentLoaded', () => AdminConsole.init());

/* BLUEPRINT-JS-END */
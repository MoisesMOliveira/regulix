// --- PROFISSIONAIS ---
async function carregarProfissionais() {
    const lista = document.getElementById('lista-profissionais');
    if (!lista) return;

    // Busca profissionais do backend
    let profissionais = [];
    try {
        const resp = await fetch('/api/profissionais');
        profissionais = await resp.json();
    } catch (e) {
        lista.innerHTML = '<div style="color:#fff;padding:24px;">Erro ao carregar profissionais.</div>';
        return;
    }

    // Helper: garante que `profile` é um objeto (alguns registros podem retornar string JSON)
    function getProfile(obj) {
        if (!obj) return {};
        const raw = obj.profile;
        if (!raw) return {};
        if (typeof raw === 'string') {
            try { return JSON.parse(raw); } catch (e) { return {}; }
        }
        return raw;
    }

    // Preencher filtros
    const areas = [...new Set(profissionais.map(p => {
        const prof = getProfile(p);
        return (p.profession || p.area || p.profissao || prof.profession || prof.profissao || '').toString().trim();
    }).filter(Boolean))];
    const filtroArea = document.getElementById('filtro-area');
    if (filtroArea) {
        filtroArea.innerHTML = '<option value="">Todos</option>' + areas.map(area => `<option value="${area}">${area}</option>`).join('');
    }
    // Preencher filtro de localização (cidade) a partir de profile.address.city
    const locais = [...new Set(profissionais.map(p => {
        const prof = getProfile(p);
        let city = '';
        if (prof) {
            if (prof.address) {
                city = prof.address.city || prof.address.localidade || prof.address.cidade || '';
            }
            city = city || prof.city || prof.localidade || prof.cidade || '';
        }
        city = city || p.city || p.location || '';
        return city.toString().trim();
    }).filter(Boolean))];
    const filtroLocal = document.getElementById('filtro-local');
    if (filtroLocal) {
        filtroLocal.innerHTML = '<option value="">Todos</option>' + locais.map(loc => `<option value="${loc}">${loc}</option>`).join('');
    }

    // Preencher filtro de avaliação
    const filtroAvaliacao = document.getElementById('filtro-avaliacao');
    if (filtroAvaliacao) {
        filtroAvaliacao.innerHTML = '<option value="">Todos</option>' + [5,4,3,2,1].map(v => `<option value="${v}">≥ ${v} estrela${v>1? 's':''}</option>`).join('');
    }

    // Renderizar lista
    function render(profs) {
        lista.innerHTML = profs.map(p => {
            function titleCase(s) {
                if (!s) return '';
                return String(s).toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
            }
            function capitalizeFirst(s) {
                if (!s) return '';
                const str = String(s).toLowerCase();
                return str.charAt(0).toUpperCase() + str.slice(1);
            }

            const nomeRaw = p.nome || p.name || p.fullName || '';
            const nome = titleCase(nomeRaw);
            const areaRaw = p.area || p.profession || p.profissao || '';
            const area = capitalizeFirst(areaRaw);
            const foto = p.foto || p.photo || p.profile && p.profile.foto || 'assets/avatar.png';
            const avg = (typeof p.avaliacao === 'number') ? p.avaliacao : (p.rating || 0);
            function renderStars(avg) {
                const floor = Math.floor(avg || 0);
                const frac = (avg || 0) - floor;
                let html = '';
                for (let i = 1; i <= 5; i++) {
                    let fill = 0;
                    if (i <= floor) fill = 100;
                    else if (i === floor + 1) {
                        if (frac >= 0.7) fill = 100;
                        else if (frac >= 0.3) fill = 50;
                        else fill = 0;
                    } else fill = 0;
                    html += `<span class="star" style="--fill:${fill}%" aria-hidden="true">★</span>`;
                }
                return html;
            }
            const stars = renderStars(avg || 0);
            return `
        <div class="prof-card" data-id="${p.id}">
            <div class="badge-online">
                <img class="avatar" src="${foto}" alt="${nome}">
            </div>
            <div class="meta">
                <div class="name">${nome}</div>
                <div class="area">${area}</div>
                <div class="stars">
                    <div style="display:flex;flex-direction:column;gap:4px;">
                        <div style="display:flex;align-items:center;gap:8px;">
                            <span class="stars-text">${stars}</span>
                            <button class="evaluate-btn small" data-id="${p.id}" aria-label="Avaliar">Avaliar</button>
                        </div>
                        <div class="reviews-count" style="font-size:0.78em;color:#aee7c9;">${p.reviews_count ? p.reviews_count + ' avaliação' + (p.reviews_count>1 ? 'es' : '') : '0 avaliações'}</div>
                    </div>
                </div>
            </div>
            <div class="prof-actions">
                <button class="request-btn" data-id="${p.id}">Contratar</button>
            </div>
        </div>`;
        }).join('');
    }

    // Delegation: handle contratar/avaliar clicks
    lista.addEventListener('click', function(e) {
        const btn = e.target.closest('button');
        if (!btn) return;
        const id = btn.dataset.id;
        if (btn.classList.contains('request-btn')) {
            // ação 'Contratar' — abrir modal de contratação
            openContratarModal(id);
        } else if (btn.classList.contains('evaluate-btn')) {
            // abrir modal de avaliação
            openAvaliarModal(id);
        }
    });

// Contratar modal helpers
window.openContratarModal = function(profId) {
    const modal = document.getElementById('modal-contratar');
    if (!modal) return;
    modal.style.display = 'flex';
    modal.dataset.profId = profId;
    const card = document.querySelector(`.prof-card[data-id="${profId}"]`);
    const nome = card && card.querySelector('.name') ? card.querySelector('.name').textContent : 'Profissional';
    // garantir Title Case (primeira letra de cada palavra maiúscula)
    function titleCase(s) {
        if (!s) return '';
        return String(s).toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
    }
    const nomeEl = document.getElementById('contratar-nome');
    if (nomeEl) nomeEl.textContent = titleCase(nome);
    // clear inputs
    const detalhes = document.getElementById('contratar-detalhes'); if (detalhes) detalhes.value = '';
    const valor = document.getElementById('contratar-valor'); if (valor) valor.value = '';
    const data = document.getElementById('contratar-data'); if (data) data.value = '';
};

window.closeContratarModal = function() {
    const modal = document.getElementById('modal-contratar');
    if (!modal) return;
    modal.style.display = 'none';
    delete modal.dataset.profId;
};

// Auto-preenchimento por CEP (Contratar + Registro)
async function fetchCepAndFill(cep, targetPrefix) {
    if (!cep) return;
    try {
        const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
        if (!res.ok) throw new Error('Erro na busca de CEP');
        const data = await res.json();
        if (data && data.erro) {
            console.warn('CEP não encontrado', cep);
            return;
        }
        // preencher campos com prefixo (ex: 'contratar-' ou 'reg-')
        const streetEl = document.getElementById(targetPrefix + 'street');
        const neighborhoodEl = document.getElementById(targetPrefix + 'neighborhood');
        const cityEl = document.getElementById(targetPrefix + 'city');
        if (streetEl) streetEl.value = data.logradouro || '';
        if (neighborhoodEl) neighborhoodEl.value = data.bairro || '';
        if (cityEl) cityEl.value = data.localidade ? `${data.localidade}${data.uf ? ' - ' + data.uf : ''}` : (data.localidade || data.localidade || '');
        // focar no número
        const numberEl = document.getElementById(targetPrefix + 'number');
        if (numberEl) numberEl.focus();
    } catch (err) {
        console.warn('Falha ao buscar CEP', cep, err && err.message);
    }
}

// hookup: contratar-cep
const contratarCepEl = document.getElementById('contratar-cep');
if (contratarCepEl) {
    contratarCepEl.addEventListener('input', function() {
        // manter apenas dígitos
        const digits = (this.value || '').replace(/\D/g, '');
        this.value = digits;
        if (digits.length === 8) fetchCepAndFill(digits, 'contratar-');
    });
    contratarCepEl.addEventListener('blur', function() {
        const digits = (this.value || '').replace(/\D/g, '');
        if (digits.length === 8) fetchCepAndFill(digits, 'contratar-');
    });
}

// hookup: reg-cep (registro)
const regCepEl = document.getElementById('reg-cep');
if (regCepEl) {
    regCepEl.addEventListener('input', function() {
        const digits = (this.value || '').replace(/\D/g, '');
        this.value = digits;
        if (digits.length === 8) fetchCepAndFill(digits, 'reg-');
    });
    regCepEl.addEventListener('blur', function() {
        const digits = (this.value || '').replace(/\D/g, '');
        if (digits.length === 8) fetchCepAndFill(digits, 'reg-');
    });
}

// submit contratar
const contratarSubmitBtn = document.getElementById('contratar-submit');
if (contratarSubmitBtn) {
    contratarSubmitBtn.addEventListener('click', async function() {
        const modal = document.getElementById('modal-contratar');
        if (!modal || !modal.dataset.profId) return;
        const professional_id = modal.dataset.profId;
        const detalhes = document.getElementById('contratar-detalhes').value.trim();
        const dataPrev = document.getElementById('contratar-data').value || null;

        // obter cliente logado
        const currentUser = (() => { try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch (e) { return null; } })();
        const client_id = currentUser ? currentUser.id : null;
        if (!client_id) { alert('É necessário estar logado para contratar.'); return; }
        if (!detalhes) { alert('Por favor descreva a atividade.'); return; }

        // read attachments (docs + photos)
        async function readFilesAsData(files) {
            const arr = [];
            if (!files) return arr;
            for (let i = 0; i < files.length; i++) {
                const f = files[i];
                try {
                    const dataUrl = await new Promise((resolve, reject) => {
                        const r = new FileReader();
                        r.onload = () => resolve(r.result);
                        r.onerror = reject;
                        r.readAsDataURL(f);
                    });
                    arr.push({ name: f.name, type: f.type, data: dataUrl });
                } catch (e) { console.warn('file read failed', f.name, e && e.message); }
            }
            return arr;
        }

        const docsInput = document.getElementById('contratar-docs');
        const photosInput = document.getElementById('contratar-photos');
        const docs = docsInput ? await readFilesAsData(docsInput.files) : [];
        const photos = photosInput ? await readFilesAsData(photosInput.files) : [];

        // address
        const address = {
            cep: (document.getElementById('contratar-cep') && document.getElementById('contratar-cep').value) || null,
            street: (document.getElementById('contratar-street') && document.getElementById('contratar-street').value) || null,
            number: (document.getElementById('contratar-number') && document.getElementById('contratar-number').value) || null,
            neighborhood: (document.getElementById('contratar-neighborhood') && document.getElementById('contratar-neighborhood').value) || null,
            city: (document.getElementById('contratar-city') && document.getElementById('contratar-city').value) || null
        };

        try {
            contratarSubmitBtn.disabled = true; contratarSubmitBtn.textContent = 'Enviando...';
            const payload = { client_id, professional_id, currency: 'brl', details: detalhes, started_at: dataPrev, attachments: docs, photos, address };
            const resp = await fetch('/contracts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
            const j = await resp.json();
            if (resp.ok && j && j.success) {
                alert('Solicitação enviada com sucesso.');
                closeContratarModal();
                // opcional: redirecionar para solicitações
                window.location.href = 'solicitacoes.html';
            } else {
                alert((j && j.error) || 'Falha ao enviar solicitação.');
            }
        } catch (err) {
            console.error('Erro ao criar contrato', err);
            alert('Erro ao enviar solicitação.');
        } finally {
            contratarSubmitBtn.disabled = false; contratarSubmitBtn.textContent = 'Enviar Solicitação';
        }
    });
}

    // Filtros e busca
    function filtrar() {
        const buscaEl = document.getElementById('busca-profissional');
        const busca = buscaEl ? buscaEl.value.trim().toLowerCase() : '';
        const area = filtroArea ? filtroArea.value : '';
        const local = filtroLocal ? filtroLocal.value : '';
        const filtroAVal = document.getElementById('filtro-avaliacao');
        const filtroAValNum = filtroAVal && filtroAVal.value ? parseFloat(filtroAVal.value) : null;
        let filtrados = profissionais.filter(p => {
            const prof = getProfile(p);
            const nome = (p.nome || p.name || p.fullName || (prof && (prof.nome || prof.name)) || '').toString().toLowerCase();
            const areaVal = (p.profession || p.area || p.profissao || (prof && (prof.profession || prof.profissao)) || '').toString();
            // extrair cidade do profile
            let cityVal = '';
            if (prof) {
                if (prof.address) cityVal = prof.address.city || prof.address.localidade || prof.address.cidade || '';
                cityVal = cityVal || prof.city || prof.localidade || prof.cidade || '';
            }
            cityVal = cityVal || p.city || p.location || '';
            const matchesBusca = !busca || nome.includes(busca);
            const matchesArea = !area || areaVal === area;
            const matchesLocal = !local || (cityVal && cityVal.toString() === local);
            // matches rating
            let matchesRating = true;
            if (filtroAValNum && !isNaN(filtroAValNum)) {
                const av = (typeof p.avaliacao === 'number') ? p.avaliacao : (p.rating || 0);
                matchesRating = (typeof av === 'number') && av >= filtroAValNum;
            }
            return matchesBusca && matchesArea && matchesLocal;
        });
        // aplicar filtro de avaliação adicional
        if (filtroAValNum && !isNaN(filtroAValNum)) {
            filtrados = filtrados.filter(p => {
                const av = (typeof p.avaliacao === 'number') ? p.avaliacao : (p.rating || 0);
                return (typeof av === 'number') && av >= filtroAValNum;
            });
        }
        render(filtrados);
    }
    const buscaInput = document.getElementById('busca-profissional');
    if (buscaInput) buscaInput.addEventListener('input', filtrar);
    if (filtroArea) filtroArea.addEventListener('change', filtrar);
    if (typeof filtroLocal !== 'undefined' && filtroLocal) filtroLocal.addEventListener('change', filtrar);
    if (typeof filtroAvaliacao !== 'undefined' && filtroAvaliacao) filtroAvaliacao.addEventListener('change', filtrar);
    render(profissionais);
}
window.addEventListener('DOMContentLoaded', carregarProfissionais);
// Avaliar modal helpers (exposed globally)
window.openAvaliarModal = function(profId) {
    const modal = document.getElementById('modal-avaliar');
    const nomeEl = document.getElementById('avaliar-nome');
    const starsEl = document.getElementById('avaliar-stars');
    const scoreEl = document.getElementById('avaliar-score');
    const commentEl = document.getElementById('avaliar-comentario');
    if (!modal) return;
    modal.style.display = 'flex';
    modal.dataset.profId = profId;
    // tentar preencher nome a partir do card
    const card = document.querySelector(`.prof-card[data-id="${profId}"]`);
    let nome = '';
    if (card) nome = card.querySelector('.name') ? card.querySelector('.name').textContent : '';
    nomeEl.textContent = nome ? nome : 'Profissional';
    starsEl.textContent = '☆☆☆☆☆';
    scoreEl.textContent = '0';
    commentEl.value = '';
};

window.closeAvaliarModal = function() {
    const modal = document.getElementById('modal-avaliar');
    if (!modal) return;
    modal.style.display = 'none';
    delete modal.dataset.profId;
};

// star click handling
document.addEventListener('click', function(e) {
    const starsEl = document.getElementById('avaliar-stars');
    if (!starsEl) return;
    if (e.target === starsEl || starsEl.contains(e.target)) {
        // determine clicked star index by mouse position
        const rect = starsEl.getBoundingClientRect();
        const x = (e.clientX || 0) - rect.left;
        const per = rect.width / 5;
        const score = Math.max(1, Math.min(5, Math.ceil(x / per)));
        starsEl.textContent = '★'.repeat(score).padEnd(5, '☆');
        document.getElementById('avaliar-score').textContent = String(score);
    }
});

// submit review
const avaliarSubmit = document.getElementById('avaliar-submit');
if (avaliarSubmit) {
    avaliarSubmit.addEventListener('click', async function() {
        const modal = document.getElementById('modal-avaliar');
        if (!modal || !modal.dataset.profId) return;
        const profId = modal.dataset.profId;
        const score = parseInt(document.getElementById('avaliar-score').textContent || '0', 10) || 0;
        const comment = document.getElementById('avaliar-comentario').value.trim();
        if (score < 1 || score > 5) { alert('Por favor selecione uma nota de 1 a 5'); return; }
            // enviar ao backend
        try {
            const currentUser = (() => { try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch (e) { return null; } })();
            const payload = { professional_id: profId, rating: score, comment, user_id: currentUser ? currentUser.id : null };
            const resp = await fetch('/reviews', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
            const j = await resp.json();
            if (resp.ok && j && j.success) {
                alert('Avaliação enviada. Obrigado!');
                closeAvaliarModal();
            } else {
                alert((j && j.error) || 'Falha ao enviar avaliação');
            }
        } catch (err) {
            console.error('Erro ao enviar avaliação', err);
            alert('Erro ao enviar avaliação');
        }
    });
}
// Script da tela inicial REGULIX

// Elementos
const navIcons = document.querySelectorAll('.nav-item');

// Ação para o ícone Conta
document.querySelectorAll('.nav-item').forEach(function(item) {
    if (item.textContent.trim() === 'Conta') {
        item.addEventListener('click', function(e) {
            e.preventDefault();
            if (isLoggedIn()) {
                window.location.href = 'conta.html';
            } else {
                loginModal.classList.add('show');
                setTimeout(() => document.getElementById('username').focus(), 150);
            }
        });
    }
});

// Saiba mais modal
const saibaModal = document.getElementById('modal-saiba-mais');
const saibaClose = document.querySelector('#modal-saiba-mais .modal-close');

// Login modal
const loginModal = document.getElementById('modal-login');
const loginClose = document.querySelector('#modal-login .login-close');
const loginForm = document.getElementById('login-form');

// Register modal
const registerModal = document.getElementById('modal-register');
const registerOpen = document.querySelector('.register-open');
const registerClose = document.querySelector('#modal-register .register-close');
const registerCancel = document.querySelector('.register-cancel');
const registerForm = document.getElementById('register-form');
// Register type selection modal
const registerTypeModal = document.getElementById('modal-register-type');
const typeClose = document.querySelector('#modal-register-type .type-close');
const typeChoices = document.querySelectorAll('#modal-register-type .type-choice');

// Helpers
function isLoggedIn() {
    return localStorage.getItem('loggedIn') === 'true';
}

function goToDashboard() {
    // Redireciona para a página de solicitações após login
    window.location.href = 'solicitacoes.html';
}

// Botões principais
const btnComecar = document.querySelector('.btn-primary');
if (btnComecar) {
    btnComecar.addEventListener('click', function(e) {
        e.preventDefault();
        loginModal.classList.add('show');
        setTimeout(() => document.getElementById('username').focus(), 150);
    });
}

document.querySelector('.btn-secondary').addEventListener('click', function() {
    saibaModal.classList.add('show');
});

// Fechar Saiba Mais
saibaClose.addEventListener('click', () => saibaModal.classList.remove('show'));
saibaModal.addEventListener('click', (e) => { if (e.target === saibaModal) saibaModal.classList.remove('show'); });

// Login modal events
loginClose.addEventListener('click', () => loginModal.classList.remove('show'));
loginModal.addEventListener('click', (e) => { if (e.target === loginModal) loginModal.classList.remove('show'); });

// Abrir registro a partir do modal de login
if (registerOpen) {
    registerOpen.addEventListener('click', function() {
        loginModal.classList.remove('show');
        // abrir a modal de escolha de tipo para que o usuário selecione 'Sou profissional'
        registerTypeModal.classList.add('show');
    });
}

// Register modal events
if (registerClose) registerClose.addEventListener('click', () => registerModal.classList.remove('show'));
if (registerCancel) registerCancel.addEventListener('click', () => registerModal.classList.remove('show'));
registerModal.addEventListener('click', (e) => { if (e.target === registerModal) registerModal.classList.remove('show'); });

// Type modal events
if (typeClose) typeClose.addEventListener('click', () => registerTypeModal.classList.remove('show'));
registerTypeModal.addEventListener('click', (e) => { if (e.target === registerTypeModal) registerTypeModal.classList.remove('show'); });

// Escolha do tipo abre o modal de registro com campos correspondentes
typeChoices.forEach(btn => {
    btn.addEventListener('click', function() {
        const type = this.dataset.type;
        // navegar para páginas dedicadas dependendo do tipo
        registerTypeModal.classList.remove('show');
        if (type === 'client') {
            window.location.href = 'register-client.html';
        } else {
            window.location.href = `register.html?type=professional`;
        }
    });
});

// Radios dentro do form também alternam seções
document.querySelectorAll('input[name="reg-type"]').forEach(r => {
    r.addEventListener('change', function() {
        const val = this.value;
        document.querySelectorAll('.reg-section').forEach(s => s.classList.add('hidden'));
        if (val === 'client') document.querySelector('.reg-client').classList.remove('hidden');
        else document.querySelector('.reg-professional').classList.remove('hidden');
    });
});

// Submit login (mock)
loginForm.addEventListener('submit', function(e) {
    e.preventDefault();
    const user = document.getElementById('username').value.trim();
    const pass = document.getElementById('password').value.trim();
    if (!user || !pass) {
        alert('Por favor, preencha usuário e senha.');
        return;
    }
    // Chama API de autenticação no servidor
    fetch('/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: user, password: pass })
    })
    .then(r => r.json())
    .then(data => {
        if (data && data.success) {
            localStorage.setItem('loggedIn', 'true');
            localStorage.setItem('user', JSON.stringify(data.user));
            loginModal.classList.remove('show');
            goToDashboard();
        } else {
            alert((data && data.error) || 'Falha no login');
        }
    })
    .catch(err => { console.error(err); alert('Erro ao conectar com o servidor'); });
});

// Submit register
registerForm.addEventListener('submit', function(e) {
    e.preventDefault();
    const name = document.getElementById('reg-name').value.trim();
    const email = document.getElementById('reg-email').value.trim();
    const pass = document.getElementById('reg-password').value.trim();
    const type = document.querySelector('input[name="reg-type"]:checked').value;

    const payload = { role: type, name: name || null, email, password: pass, profile: {} };
    if (type === 'client') {
        payload.profile.type = 'client';
    } else {
        payload.profile = {
            company: document.getElementById('reg-company').value.trim(),
            profession: document.getElementById('reg-profession').value.trim(),
            registration: document.getElementById('reg-reg').value.trim(),
            cpf_cnpj: document.getElementById('reg-cpfcnpj').value.trim(),
            address: {
                street: document.getElementById('reg-street').value.trim(),
                number: document.getElementById('reg-number').value.trim(),
                neighborhood: document.getElementById('reg-neighborhood').value.trim(),
                city: document.getElementById('reg-city').value.trim(),
                cep: document.getElementById('reg-cep').value.trim()
            },
            radius_km: parseFloat(document.getElementById('reg-radius').value) || null
        };
    }
    if (!email || !pass) {
        alert('Por favor, preencha pelo menos e-mail e senha.');
        return;
    }

    function readFileAsDataURL(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    }

    const logoInput = document.getElementById('reg-logo');
    const sendRequest = (finalPayload) => {
        fetch('/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(finalPayload)
        })
        .then(r => r.json())
        .then(data => {
            if (data && data.success) {
                localStorage.setItem('loggedIn', 'true');
                localStorage.setItem('user', JSON.stringify(data.user));
                registerModal.classList.remove('show');
                goToDashboard();
            } else {
                alert((data && data.error) || 'Falha no cadastro');
            }
        })
        .catch(err => { console.error(err); alert('Erro ao conectar com o servidor'); });
    };

    if (type === 'professional' && logoInput && logoInput.files && logoInput.files[0]) {
        readFileAsDataURL(logoInput.files[0])
        .then(dataUrl => {
            payload.profile.logo = dataUrl;
            sendRequest(payload);
        })
        .catch(err => {
            console.error('Erro ao ler arquivo', err);
            alert('Erro ao processar o logo. Tente novamente sem o logo.');
        });
    } else {
        sendRequest(payload);
    }
});

// Fechar modais com ESC
document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
        if (loginModal.classList.contains('show')) loginModal.classList.remove('show');
        if (saibaModal.classList.contains('show')) saibaModal.classList.remove('show');
        if (registerModal.classList.contains('show')) registerModal.classList.remove('show');
    }
});

// Eventos dos ícones de navegação
navIcons.forEach(icon => {
    icon.addEventListener('click', function(e) {
        e.preventDefault();
        const title = this.querySelector('span').textContent;
        console.log('Navegando para:', title);
    });
});

// Animação hover nos ícones
navIcons.forEach(icon => {
    icon.addEventListener('mouseenter', function() { this.style.transition = 'all 0.3s ease'; });
});

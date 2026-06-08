document.addEventListener('DOMContentLoaded', () => {

    function isEditMode() { return window.location.search.includes('edit=1'); }

    const openTermsBtn = document.getElementById("open-terms");
    const modal = document.getElementById("terms-modal");
    const closeBtn = document.getElementById("close-terms");
    const cancelBtn = document.getElementById("cancel-register");
    const confirmBtn = document.getElementById("confirm-register");
    const acceptCheckbox = document.getElementById("accept-terms-final");
    const form = document.getElementById("register-full-form");

    function syncConfirmState() {
        if (!confirmBtn) return;
        const enabled = !!(acceptCheckbox && acceptCheckbox.checked);
        confirmBtn.disabled = !enabled;
        confirmBtn.setAttribute('aria-disabled', enabled ? 'false' : 'true');
    }

    if (acceptCheckbox) acceptCheckbox.checked = false;
    syncConfirmState();
    window.addEventListener('pageshow', () => {
        if (acceptCheckbox) acceptCheckbox.checked = false;
        syncConfirmState();
    });

    // Preenchimento automático em modo edição (quando abrir register.html?edit=1)
    if (isEditMode()) {
        try {
            const user = JSON.parse(localStorage.getItem('user'));
            if (user) {
                const setIf = (id, value) => {
                    const el = document.getElementById(id);
                    if (el && typeof value !== 'undefined' && value !== null) el.value = value;
                };

                setIf('reg-company', user.name || '');
                setIf('reg-email', user.email || '');

                const profile = user.profile || {};
                setIf('reg-phone', profile.telefone || user.phone || '');
                setIf('reg-cpfcnpj', profile.cpf || user.cpf_cnpj || '');
                setIf('reg-profession', profile.profissao || profile.profession || '');
                setIf('reg-reg', profile.registro || '');

                if (profile.endereco) {
                    setIf('reg-cep', profile.endereco.cep || '');
                    setIf('reg-street', profile.endereco.rua || '');
                    setIf('reg-number', profile.endereco.numero || '');
                    setIf('reg-neighborhood', profile.endereco.bairro || '');
                    setIf('reg-city', profile.endereco.cidade || '');
                        // Raio de atuação (km)
                        setIf('reg-radius', profile.raio || profile.service_radius || profile.radius_km || user.service_radius || '20');
                        const rangeEl = document.getElementById('reg-radius-range');
                        const numEl = document.getElementById('reg-radius');
                        if (rangeEl && numEl) {
                            const v = numEl.value || numEl.defaultValue || 20;
                            rangeEl.value = v;
                            numEl.value = v;
                        }
                }

                // Preview da logo existente
                const logoPreview = document.getElementById('logo-preview');
                const logoUrl = profile.logo || profile.logo_url || profile.foto || profile.photo || user.photo || user.photo_url || null;
                if (logoUrl && logoPreview) {
                    logoPreview.src = logoUrl;
                    logoPreview.hidden = false;
                }
            }
        } catch (e) {
            console.warn('Erro ao preencher formulário de edição:', e);
        }
    }

// TELEFONE – apenas números, máx. 11
const phoneInput = document.getElementById("reg-phone");
if (phoneInput) {
    phoneInput.addEventListener("input", () => {
        phoneInput.value = phoneInput.value.replace(/\D/g, '').slice(0, 11);
    });
}

// CPF/CNPJ – apenas números, máx. 14
const cpfcnpjInput = document.getElementById('reg-cpfcnpj');
if (cpfcnpjInput) {
    cpfcnpjInput.addEventListener('input', () => {
        cpfcnpjInput.value = cpfcnpjInput.value.replace(/\D/g, '').slice(0, 14);
    });
}

// Preview da logo ao selecionar arquivo (mostra a imagem imediatamente)
const logoInputGlobal = document.getElementById('reg-logo');
const logoPreviewGlobal = document.getElementById('logo-preview');
if (logoInputGlobal && logoPreviewGlobal) {
    logoInputGlobal.addEventListener('change', () => {
        const file = logoInputGlobal.files && logoInputGlobal.files[0];
        if (!file) {
            logoPreviewGlobal.hidden = true;
            logoPreviewGlobal.src = '';
            return;
        }
        if (!file.type.startsWith('image/')) {
            alert('Selecione um arquivo de imagem válido.');
            logoInputGlobal.value = '';
            logoPreviewGlobal.hidden = true;
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            logoPreviewGlobal.src = reader.result;
            logoPreviewGlobal.hidden = false;
        };
        reader.readAsDataURL(file);
    });
}

// Sincronizar slider de raio com input numérico
const radiusRange = document.getElementById('reg-radius-range');
const radiusNumber = document.getElementById('reg-radius');
if (radiusRange && radiusNumber) {
    radiusRange.addEventListener('input', () => {
        radiusNumber.value = radiusRange.value;
    });
    radiusNumber.addEventListener('input', () => {
        const v = radiusNumber.value.replace(/[^0-9.]/g, '');
        radiusNumber.value = v;
        radiusRange.value = v || radiusRange.min;
    });
}

// CEP – apenas números, máx. 8 e busca automática via ViaCEP
const cepInput = document.getElementById('reg-cep');
let cepDebounce;
if (cepInput) {
    cepInput.addEventListener('input', () => {
        clearTimeout(cepDebounce);
        const cleaned = cepInput.value.replace(/\D/g, '');
        cepInput.value = cleaned.slice(0,8);
        if (cleaned.length !== 8) return;
        cepDebounce = setTimeout(() => buscarCEPProfissional(cleaned), 300);
    });
}

function buscarCEPProfissional(cep) {
    fetch(`https://viacep.com.br/ws/${cep}/json/`)
        .then(r => r.json())
        .then(data => {
            if (data.erro) {
                alert('CEP inválido.');
                return;
            }
            const setIf = (id, value) => { const el = document.getElementById(id); if (el) el.value = value || ''; };
            setIf('reg-street', data.logradouro || '');
            setIf('reg-neighborhood', data.bairro || '');
            setIf('reg-city', data.localidade || '');
            const num = document.getElementById('reg-number'); if (num) num.focus();
        })
        .catch(() => alert('Erro ao buscar o CEP.'));
}

/* (removido) listener duplicado que abria o modal sem validação */

/* Fechar modal */
function closeModal() {
    if (!modal) return;
    modal.classList.remove("show");
    if (acceptCheckbox) acceptCheckbox.checked = false;
    syncConfirmState();
}

if (closeBtn) {
    closeBtn.addEventListener("click", closeModal);
}

if (cancelBtn) {
    cancelBtn.addEventListener("click", (e) => {
        if (window.location.search.includes('edit=1')) {
            window.location.href = 'conta.html';
        } else {
            closeModal();
        }
    });
}

    // Ajustar o link de cancelar na página (âncora) quando estiver em modo edição
    const pageCancelLink = document.querySelector('#register-full-form .actions a.btn-secondary');
    if (pageCancelLink && window.location.search.includes('edit=1')) {
        pageCancelLink.href = 'conta.html';
    }

/* Habilitar confirmação somente após aceite */
if (acceptCheckbox) {
    acceptCheckbox.addEventListener("change", () => {
        syncConfirmState();
    });
}

/* Abrir modal de termos ao clicar em 'Cadastrar' (aplica validação antes)
   - só anexa o listener se o botão existir */
if (openTermsBtn) {
    openTermsBtn.addEventListener('click', async (e) => {
        if (typeof validarAntesDeAbrir === 'function') {
            const ok = validarAntesDeAbrir();
            if (!ok) return;
        }
        if (modal) {
            modal.classList.add('show');
            if (acceptCheckbox) acceptCheckbox.checked = false;
            syncConfirmState();
        }
    });
}

/* Envio final */

confirmBtn.addEventListener("click", async () => {
    if (!acceptCheckbox.checked) return;
    // Validação dos campos principais
    const nome = document.getElementById("reg-company").value.trim();
    const email = document.getElementById("reg-email").value.trim();
    const telefone = phoneInput ? phoneInput.value.trim() : "";
    const senha = document.getElementById("reg-password").value.trim();
    const senhaConfirma = document.getElementById("reg-password-confirm").value.trim();
    const cpfcnpj = document.getElementById("reg-cpfcnpj").value.trim();
    const profissao = document.getElementById("reg-profession").value.trim();
    const registro = document.getElementById("reg-reg").value.trim();
    const logoInput = document.getElementById("reg-logo");
    let logo = logoInput && logoInput.files && logoInput.files[0] ? await fileToBase64(logoInput.files[0]) : null;
    if (isEditMode() && !logo) {
        try {
            const existing = JSON.parse(localStorage.getItem('user'));
            if (existing) {
                const p = existing.profile || {};
                logo = p.logo || p.logo_url || p.foto || p.photo || existing.photo || existing.photo_url || null;
            }
        } catch (e) {}
    }

    const cep = document.getElementById("reg-cep").value.trim();
    const rua = document.getElementById("reg-street").value.trim();
    const numero = document.getElementById("reg-number").value.trim();
    const bairro = document.getElementById("reg-neighborhood").value.trim();
    const cidade = document.getElementById("reg-city").value.trim();
    const raioVal = (document.getElementById('reg-radius') && document.getElementById('reg-radius').value) ? parseFloat(document.getElementById('reg-radius').value) : null;

    if (!nome || !email || !senha || !senhaConfirma || !cpfcnpj || !telefone) {
        alert("Preencha todos os campos obrigatórios.");
        return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        alert("E-mail inválido.");
        return;
    }
    if (telefone.length < 10 || telefone.length > 11) {
        alert("Telefone inválido. Informe DDD e número.");
        return;
    }
    if (cpfcnpj.length !== 11 && cpfcnpj.length !== 14) {
        alert("CPF/CNPJ deve ter 11 ou 14 dígitos.");
        return;
    }
    if (cpfcnpj.length === 11 && !validarCPF(cpfcnpj)) {
        alert("CPF inválido.");
        return;
    }
    if (senha.length < 6) {
        alert("A senha deve ter no mínimo 6 caracteres.");
        return;
    }
    if (senha !== senhaConfirma) {
        alert("As senhas não coincidem.");
        return;
    }

    // Monta o payload
    const payload = {
        name: nome,
        email,
        password: senha,
        role: "profissional",
        profile: {
            telefone,
            cpf: cpfcnpj,
            profissao,
            registro,
            raio: raioVal,
            logo,
            endereco: { cep, rua, numero, bairro, cidade },
            // duplicar em campos esperados pelo backend para compatibilidade
            address: { cep, street: rua, number: numero, neighborhood: bairro, city: cidade },
            city: cidade
        }
    };
    if (!isEditMode()) {
        payload.terms_accepted = true;
        payload.redirect_path = '/index.html';
    }

    confirmBtn.disabled = true;
    confirmBtn.textContent = "Enviando...";
        try {
        const isEdit = isEditMode();
        let res;
        // Se for edição, chamar PATCH /user com id
        if (isEdit) {
            try {
                const existing = JSON.parse(localStorage.getItem('user')) || {};
                if (existing.id) payload.id = existing.id;
            } catch (e) {}
            res = await fetch('/user', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
        } else {
            res = await fetch("/auth/register-pending", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });
        }

        const data = await res.json();
        if (res.ok && data.success) {
            alert(isEdit ? "Dados atualizados com sucesso!" : "Enviamos um link de confirmação para seu e-mail. Clique nele para ativar seu cadastro automaticamente.");
            if (isEdit) {
                localStorage.setItem('user', JSON.stringify(data.user));
                window.location.href = "conta.html";
            } else {
                window.location.href = "index.html";
            }
        } else {
            alert(data.error || (isEdit ? "Erro ao atualizar dados." : "Erro ao cadastrar."));
        }
    } catch (err) {
        alert("Erro de conexão com o servidor.");
    } finally {
        syncConfirmState();
        confirmBtn.textContent = "Confirmar";
    }
});

// Utilitário para converter arquivo em base64
function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

function validarCPF(cpf) {
    if (/^(\d)\1+$/.test(cpf)) return false;
    let soma = 0, resto;
    for (let i = 1; i <= 9; i++) soma += parseInt(cpf[i - 1]) * (11 - i);
    resto = (soma * 10) % 11;
    if (resto === 10 || resto === 11) resto = 0;
    if (resto !== parseInt(cpf[9])) return false;
    soma = 0;
    for (let i = 1; i <= 10; i++) soma += parseInt(cpf[i - 1]) * (12 - i);
    resto = (soma * 10) % 11;
    if (resto === 10 || resto === 11) resto = 0;
    return resto === parseInt(cpf[10]);
}

// Validação básica de CNPJ
function validarCNPJ(cnpj) {
    cnpj = cnpj.replace(/[^0-9]/g, '');
    if (!cnpj || cnpj.length !== 14) return false;
    if (/^(\d)\1+$/.test(cnpj)) return false;
    let tamanho = cnpj.length - 2;
    let numeros = cnpj.substring(0, tamanho);
    let digitos = cnpj.substring(tamanho);
    let soma = 0;
    let pos = tamanho - 7;
    for (let i = tamanho; i >= 1; i--) {
        soma += numeros.charAt(tamanho - i) * pos--;
        if (pos < 2) pos = 9;
    }
    let resultado = soma % 11 < 2 ? 0 : 11 - (soma % 11);
    if (resultado != digitos.charAt(0)) return false;
    tamanho = tamanho + 1;
    numeros = cnpj.substring(0, tamanho);
    soma = 0;
    pos = tamanho - 7;
    for (let i = tamanho; i >= 1; i--) {
        soma += numeros.charAt(tamanho - i) * pos--;
        if (pos < 2) pos = 9;
    }
    resultado = soma % 11 < 2 ? 0 : 11 - (soma % 11);
    if (resultado != digitos.charAt(1)) return false;
    return true;
}

function validarAntesDeAbrir() {
    const nome = document.getElementById("reg-company").value.trim();
    const email = document.getElementById("reg-email").value.trim();
    const telefone = phoneInput ? phoneInput.value.trim() : "";
    const cpfcnpj = document.getElementById("reg-cpfcnpj").value.trim();
    const senha = document.getElementById("reg-password").value.trim();
    const senhaConfirma = document.getElementById("reg-password-confirm").value.trim();

    if (!nome || !email || !telefone || !cpfcnpj || !senha || !senhaConfirma) {
        alert("Preencha todos os campos obrigatórios.");
        return false;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        alert("E-mail inválido.");
        return false;
    }

    if (telefone.length < 10 || telefone.length > 11) {
        alert("Telefone inválido. Informe DDD e número.");
        return false;
    }

    if (cpfcnpj.length !== 11 && cpfcnpj.length !== 14) {
        alert("CPF/CNPJ deve ter 11 ou 14 dígitos.");
        return false;
    }

    if (cpfcnpj.length === 11 && !validarCPF(cpfcnpj)) {
        alert("CPF inválido.");
        return false;
    }

    if (cpfcnpj.length === 14 && !validarCNPJ(cpfcnpj)) {
        alert("CNPJ inválido.");
        return false;
    }

    if (senha.length < 6) {
        alert("A senha deve ter no mínimo 6 caracteres.");
        return false;
    }

    if (senha !== senhaConfirma) {
        alert("As senhas não coincidem.");
        return false;
    }

    // Verifica presença de logo/foto: se não houver um arquivo selecionado, em edição
    // checa se já existe uma imagem no objeto `user` no localStorage
    const logoEl = document.getElementById('reg-logo');
    let hasLogo = false;
    if (logoEl && logoEl.files && logoEl.files.length > 0) hasLogo = true;
    if (!hasLogo && isEditMode()) {
        try {
            const user = JSON.parse(localStorage.getItem('user'));
            if (user) {
                const p = user.profile || {};
                if (p.logo || p.logo_url || user.logo || user.photo || user.photo_url) hasLogo = true;
            }
        } catch (e) {}
    }

    if (!hasLogo) {
        alert('Por favor anexe uma foto/logo antes de prosseguir.');
        return false;
    }

    return true;
}

});
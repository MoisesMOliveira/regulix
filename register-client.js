    // Mostrar/ocultar senha
    const passwordInput = document.getElementById("client-password");
    const passwordConfirmInput = document.getElementById("client-password-confirm");
    const togglePassword = document.getElementById("toggle-password");
    const togglePasswordConfirm = document.getElementById("toggle-password-confirm");
    // Função para alternar SVG olhinho/olho cortado
    function setEyeIcon(svgElem, isVisible) {
        svgElem.innerHTML = isVisible
            ? '<path stroke="#222" stroke-width="2" d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12Z"/><circle cx="12" cy="12" r="3" stroke="#222" stroke-width="2"/>'
            : '<path stroke="#222" stroke-width="2" d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12Z"/><circle cx="12" cy="12" r="3" stroke="#222" stroke-width="2"/><line x1="4" y1="20" x2="20" y2="4" stroke="#d00" stroke-width="2"/>';
    }
    if (togglePassword && passwordInput) {
        togglePassword.addEventListener("click", () => {
            const type = passwordInput.type === "password" ? "text" : "password";
            passwordInput.type = type;
            setEyeIcon(document.getElementById("icon-password"), type === "password");
        });
    }
    if (togglePasswordConfirm && passwordConfirmInput) {
        togglePasswordConfirm.addEventListener("click", () => {
            const type = passwordConfirmInput.type === "password" ? "text" : "password";
            passwordConfirmInput.type = type;
            setEyeIcon(document.getElementById("icon-password-confirm"), type === "password");
        });
    }
document.addEventListener('DOMContentLoaded', () => {

    // Preenchimento automático em modo edição
    if (window.location.search.includes('edit=1')) {
        const user = JSON.parse(localStorage.getItem('user'));
        if (user) {
            document.getElementById('client-name').value = user.name || '';
            document.getElementById('client-email').value = user.email || '';
            // profissão
            const profissaoEl = document.getElementById('client-profissao');
            if (profissaoEl) profissaoEl.value = (user.profile && (user.profile.profissao || user.profile.profession)) || user.profissao || user.profession || '';

            if (user.profile) {
                    document.getElementById('client-phone').value = user.profile.telefone || user.phone || '';
                    // ensure CPF prefill contains only digits
                    const rawCpfPrefill = user.profile.cpf || user.cpf_cnpj || '';
                    document.getElementById('client-cpf').value = rawCpfPrefill ? String(rawCpfPrefill).replace(/\D/g, '') : '';
                if (user.profile.endereco) {
                    document.getElementById('client-cep').value = user.profile.endereco.cep || '';
                    document.getElementById('client-street').value = user.profile.endereco.rua || '';
                    document.getElementById('client-number').value = user.profile.endereco.numero || '';
                    document.getElementById('client-neighborhood').value = user.profile.endereco.bairro || '';
                    document.getElementById('client-city').value = user.profile.endereco.cidade || '';
                }
                // foto: suporta várias chaves possíveis
                const photoPreview = document.getElementById('client-photo-preview');
                const photoUrl = user.profile.foto || user.profile.photo_url || user.profile.photo || user.photo || user.photo_url || user.profile.image;
                if (photoUrl && photoPreview) {
                    photoPreview.src = photoUrl;
                    photoPreview.style.display = 'block';
                }
            } else {
                document.getElementById('client-phone').value = user.phone || '';
                const rawCpfPrefill2 = user.cpf_cnpj || '';
                document.getElementById('client-cpf').value = rawCpfPrefill2 ? String(rawCpfPrefill2).replace(/\D/g, '') : '';
            }
        }
    }

    // Se estivermos em modo edição, ajustar link de cancelar (âncora) para voltar à conta
    const pageCancelLinkClient = document.querySelector('#register-client-form .actions a.btn-secondary');
    if (pageCancelLinkClient && window.location.search.includes('edit=1')) {
        pageCancelLinkClient.href = 'conta.html';
    }

    /* ===============================
       ELEMENTOS
       =============================== */
    const modal      = document.getElementById("terms-modal");
    const openBtn    = document.getElementById("open-terms");
    const closeBtn   = document.getElementById("close-terms");
    const cancelBtn  = document.getElementById("cancel-register");
    const confirmBtn = document.getElementById("confirm-register");
    const checkbox   = document.getElementById("accept-terms-final");
    const form       = document.getElementById("register-client-form");

    function syncConfirmState() {
        if (!confirmBtn) return;
        const enabled = !!(checkbox && checkbox.checked);
        confirmBtn.disabled = !enabled;
        confirmBtn.setAttribute('aria-disabled', enabled ? 'false' : 'true');
    }

    if (checkbox) checkbox.checked = false;
    syncConfirmState();
    window.addEventListener('pageshow', () => {
        if (checkbox) checkbox.checked = false;
        syncConfirmState();
    });

    /* ===============================
       BLOQUEIO DE DIGITAÇÃO
       =============================== */

    // CPF – apenas números, máx. 11

    // CPF – apenas números, máx. 11
    const cpfInput = document.getElementById("client-cpf");
    if (cpfInput) {
        cpfInput.addEventListener("input", () => {
            cpfInput.value = cpfInput.value.replace(/\D/g, '').slice(0, 11);
        });
    }

    // Telefone – apenas números, máx. 11 (opcional)
    const phoneInput = document.getElementById("client-phone");
    if (phoneInput) {
        phoneInput.addEventListener("input", () => {
            phoneInput.value = phoneInput.value.replace(/\D/g, '').slice(0, 11);
        });
    }

    // Email – sem espaços
    const emailInput = document.getElementById("client-email");
    if (emailInput) {
        emailInput.addEventListener("input", () => {
            emailInput.value = emailInput.value.replace(/\s/g, '');
        });
    }

    // CEP – apenas números, máx. 8
    const cepInput = document.getElementById("client-cep");
    if (cepInput) {
        cepInput.addEventListener("input", () => {
            cepInput.value = cepInput.value.replace(/\D/g, '').slice(0, 8);
        });
    }

    /* ===============================
       MODAL DE TERMOS
       =============================== */
    if (openBtn) {
        openBtn.addEventListener("click", async (e) => {
            e.preventDefault();

            if (!validarFormulario()) return;

            if (modal) modal.classList.add("show");
            if (checkbox) checkbox.checked = false;
            syncConfirmState();
        });
    }

    function closeModal() {
        if (modal) modal.classList.remove("show");
        if (checkbox) checkbox.checked = false;
        syncConfirmState();
    }

    if (closeBtn) closeBtn.addEventListener("click", closeModal);
    if (cancelBtn) {
        cancelBtn.addEventListener("click", (e) => {
            if (window.location.search.includes('edit=1')) {
                window.location.href = 'conta.html';
            } else {
                closeModal();
            }
        });
    }

    if (checkbox) {
        checkbox.addEventListener("change", () => {
            syncConfirmState();
        });
    }

    confirmBtn.addEventListener("click", async () => {
        if (!checkbox.checked) return;

        // Coleta dados do formulário
        const nome = document.getElementById("client-name").value.trim();
        const email = emailInput.value.trim();
        const telefone = phoneInput.value.trim();
        const profissao = document.getElementById("client-profissao").value.trim();
        const cpf = cpfInput.value.trim();
        const senha = document.getElementById("client-password").value.trim();
        const fotoInput = document.getElementById("client-photo");
        const foto = fotoInput && fotoInput.files && fotoInput.files[0] ? await fileToBase64(fotoInput.files[0]) : null;

        const cep = document.getElementById("client-cep").value.trim();
        const rua = document.getElementById("client-street").value.trim();
        const numero = document.getElementById("client-number").value.trim();
        const bairro = document.getElementById("client-neighborhood").value.trim();
        const cidade = document.getElementById("client-city").value.trim();

        // Monta objeto para envio
        const payload = {
            name: nome,
            email,
            password: senha,
            role: "cliente",
            profile: {
                telefone,
                cpf,
                profissao,
                foto,
                endereco: { cep, rua, numero, bairro, cidade },
                address: { cep, street: rua, number: numero, neighborhood: bairro, city: cidade },
                city: cidade
            }
        };
        if (!window.location.search.includes('edit=1')) {
            payload.terms_accepted = true;
            payload.redirect_path = '/index.html';
        }

        // Se estiver em modo edição, faz PATCH /user
        const isEdit = window.location.search.includes('edit=1');
        if (isEdit) {
            const user = JSON.parse(localStorage.getItem('user'));
            if (user && user.id) payload.id = user.id;
        }

        confirmBtn.disabled = true;
        confirmBtn.textContent = "Enviando...";
        try {
            let res, data;
            if (window.location.search.includes('edit=1')) {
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
            data = await res.json();
            if (res.ok && data.success) {
                alert(window.location.search.includes('edit=1') ? "Dados atualizados com sucesso!" : "Enviamos um link de confirmação para seu e-mail. Clique nele para ativar seu cadastro automaticamente.");
                // Atualiza localStorage se for edição
                if (window.location.search.includes('edit=1')) {
                    localStorage.setItem('user', JSON.stringify(data.user));
                    window.location.href = "conta.html";
                } else {
                    window.location.href = "index.html";
                }
            } else {
                alert(data.error || (window.location.search.includes('edit=1') ? "Erro ao atualizar dados." : "Erro ao cadastrar."));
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

    /* ===============================
       PREVIEW DA FOTO
       =============================== */
    const photoInput = document.getElementById("client-photo");
    const photoPreview = document.getElementById("client-photo-preview");

    if (photoInput) {
        photoInput.addEventListener("change", () => {
        const file = photoInput.files[0];

        if (!file) {
            photoPreview.style.display = "none";
            return;
        }

        if (!file.type.startsWith("image/")) {
            alert("Selecione apenas arquivos de imagem.");
            photoInput.value = "";
            photoPreview.style.display = "none";
            return;
        }

        const reader = new FileReader();
        reader.onload = () => {
            photoPreview.src = reader.result;
            photoPreview.style.display = "block";
        };
        reader.readAsDataURL(file);
        reader.readAsDataURL(file);
        });
    }

    /* ===============================
       CEP – VIA CEP
       =============================== */
    let debounce;

    if (cepInput) {
        cepInput.addEventListener("input", () => {
            clearTimeout(debounce);
            if (cepInput.value.length !== 8) return;
            debounce = setTimeout(() => buscarCEPCliente(cepInput.value), 300);
        });
    }

    function buscarCEPCliente(cep) {
        fetch(`https://viacep.com.br/ws/${cep}/json/`)
            .then(r => r.json())
            .then(data => {
                if (data.erro) {
                    alert("CEP inválido.");
                    return;
                }

                document.getElementById("client-street").value = data.logradouro || "";
                document.getElementById("client-neighborhood").value = data.bairro || "";
                document.getElementById("client-city").value = data.localidade || "";
                document.getElementById("client-number").focus();
            })
            .catch(() => alert("Erro ao buscar o CEP."));
    }

    /* ===============================
       VALIDAÇÕES
       =============================== */
    function validarFormulario() {
        const nome     = document.getElementById("client-name")?.value.trim() || "";
        const cpf      = cpfInput?.value.trim() || "";
        const email    = emailInput?.value.trim() || "";
        const telefone = phoneInput?.value.trim() || "";
        const senha    = document.getElementById("client-password")?.value.trim() || "";
        const senhaConfirma = document.getElementById("client-password-confirm")?.value.trim() || "";

        if (!nome || !cpf || !email || !senha || !senhaConfirma || !telefone) {
            alert("Preencha todos os campos obrigatórios.");
            return false;
        }

        if (cpf.length !== 11 || !validarCPF(cpf)) {
            alert("CPF inválido.");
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

        if (senha.length < 6) {
            alert("A senha deve ter no mínimo 6 caracteres.");
            return false;
        }

        if (senha !== senhaConfirma) {
            alert("As senhas não coincidem.");
            return false;
        }

        return true;
    }

    function validarCPF(cpf) {
        if (/^(\d)\1+$/.test(cpf)) return false;

        let soma = 0, resto;

        for (let i = 1; i <= 9; i++)
            soma += parseInt(cpf[i - 1]) * (11 - i);

        resto = (soma * 10) % 11;
        if (resto === 10 || resto === 11) resto = 0;
        if (resto !== parseInt(cpf[9])) return false;

        soma = 0;
        for (let i = 1; i <= 10; i++)
            soma += parseInt(cpf[i - 1]) * (12 - i);

        resto = (soma * 10) % 11;
        if (resto === 10 || resto === 11) resto = 0;

        return resto === parseInt(cpf[10]);
    }

});
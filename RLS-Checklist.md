# Checklist rápido pós-RLS

## Pré-requisitos
- `SUPABASE_SERVICE_ROLE_KEY` preenchida no `.env`
- Backend reiniciado
- Usuário cliente e profissional válidos para teste

## 1) Inicialização do servidor
- [ ] Servidor sobe sem erro
- [ ] Não aparece aviso: `SUPABASE_SERVICE_ROLE_KEY não definida`

## 2) Login/Cadastro
- [ ] `POST /login` retorna `success: true` com credenciais válidas
- [ ] `POST /register` cria usuário

## 3) Fluxo de contratos
- [ ] `POST /contracts` cria solicitação
- [ ] `GET /contracts/professional` retorna contratos do profissional (com `X-User-Id` correto)
- [ ] `POST /contracts/:id/respond` funciona para o profissional dono
- [ ] `GET /contracts/client` retorna contratos do cliente dono
- [ ] `POST /contracts/:id/client-respond` funciona para o cliente dono

## 4) Observações
- [ ] `GET /contract_observations?contract_id=<id>` retorna histórico

## 5) Pagamentos
- [ ] `POST /payments/create-checkout-session` cria sessão para contrato do cliente dono
- [ ] Retorno do checkout volta para `solicitacoes.html?checkout=success|cancel`

## 6) Regras de acesso (negativos)
- [ ] `GET /contracts/professional` com `X-User-Id` diferente retorna 403
- [ ] `GET /contracts/client` com `X-User-Id` diferente retorna 403
- [ ] `POST /contracts/:id/respond` por usuário não dono retorna 403
- [ ] `POST /contracts/:id/client-respond` por usuário não dono retorna 403

## 7) Validação de frontend
- [ ] Cliente aprova proposta e é redirecionado para checkout
- [ ] Botão “Pagar com Cartão” não aparece no popup
- [ ] Histórico de observações aparece para cliente e profissional

## Se algo falhar
1. Verificar `.env` e reiniciar servidor.
2. Confirmar `SUPABASE_SERVICE_ROLE_KEY` correta.
3. Checar logs do backend no endpoint que falhou.
4. Validar se IDs enviados no `X-User-Id` são os esperados.

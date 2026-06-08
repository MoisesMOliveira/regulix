import 'dotenv/config';
import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import { createClient } from "@supabase/supabase-js";
import OpenAI from "openai";
import path from "path";
import multer from "multer";
import crypto from "crypto";
// Stripe will be imported dynamically to avoid startup crash when package is missing
let stripe = null;
// initialize stripe if available and configured
(async () => {
  try {
    const pkg = await import('stripe');
    const StripeLib = pkg && pkg.default ? pkg.default : pkg;
    const stripeSecret = process.env.STRIPE_SECRET || process.env.STRIPE_KEY || null;
    if (StripeLib && stripeSecret) {
      stripe = new StripeLib(stripeSecret, { apiVersion: '2022-11-15' });
      console.log('Stripe initialized');
    } else {
      console.log('Stripe not configured or secret missing; payments disabled');
    }
  } catch (err) {
    console.warn('stripe package not installed; payments disabled', err && err.message);
  }
})();

const app = express();

// ================== MIDDLEWARE ==================
app.use(cors());
app.use(express.json({
  limit: "10mb",
  verify: (req, _res, buf) => {
    try {
      if (req.originalUrl === '/webhook/stripe') req.rawBody = Buffer.from(buf);
    } catch (_) { /* ignore */ }
  }
}));
app.use(express.static(process.cwd()));

// Configurar multer para uploads em memória
const upload = multer({ storage: multer.memoryStorage() });

// ================== SUPABASE ==================
const supabaseServerKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY;
if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.warn('SUPABASE_SERVICE_ROLE_KEY não definida; usando SUPABASE_KEY. Se RLS estiver ativa em service_requests, a inserção poderá falhar.');
}
const supabase = createClient(
  process.env.SUPABASE_URL,
  supabaseServerKey
);

// ================== STRIPE (Connect prototype) ==================
function ensureStripeAvailable(res) {
  if (!stripe) {
    res.status(500).json({ error: 'Stripe não configurado. Defina STRIPE_SECRET no .env' });
    return false;
  }
  return true;
}

// ================== OPENAI ==================
const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

// ================== EMAIL (nodemailer helper) ==================
let transporter = null;
(async () => {
  try {
    const nm = await import('nodemailer');
    const nodemailer = nm && nm.default ? nm.default : nm;
    if (process.env.SMTP_HOST && process.env.SMTP_USER) {
      transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: parseInt(process.env.SMTP_PORT || '587', 10),
        secure: (process.env.SMTP_SECURE === 'true'),
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined
      });
      console.log('SMTP transporter initialized');
    } else {
      console.log('SMTP not configured; emails disabled');
    }
  } catch (err) {
    console.warn('nodemailer not available; emails disabled', err && err.message);
  }
})();

async function sendContractEmail(toEmail, toName, contract, professional) {
  if (!transporter) {
    console.warn('SMTP transporter not configured or nodemailer missing, skipping email to', toEmail);
    return false;
  }
  try {
    const from = process.env.EMAIL_FROM || process.env.SMTP_USER || 'no-reply@example.com';
    const subject = `Nova solicitação de serviço de ${contract.client_name || 'cliente'}`;
    const address = contract.request_address || {};
    const lines = [];
    lines.push(`Olá ${toName || ''},`);
    lines.push('Você recebeu uma nova solicitação de serviço.');
    lines.push('');
    lines.push(`Cliente: ${contract.client_name || ''}`);
    if (contract.contact_phone) lines.push(`Telefone do contato: ${contract.contact_phone}`);
    if (contract.details) lines.push('Descrição: ' + contract.details);
    if (contract.started_at) lines.push('Data prevista: ' + contract.started_at);
    if (address && Object.keys(address).length > 0) {
      lines.push('Endereço:');
      if (address.cep) lines.push(`  CEP: ${address.cep}`);
      if (address.street) lines.push(`  Rua: ${address.street}`);
      if (address.number) lines.push(`  Número: ${address.number}`);
      if (address.neighborhood) lines.push(`  Bairro: ${address.neighborhood}`);
      if (address.city) lines.push(`  Cidade: ${address.city}`);
    }
    if (contract.attachments && Array.isArray(contract.attachments) && contract.attachments.length > 0) {
      lines.push('Anexos: ' + contract.attachments.map(a => a.name || a.filename || '<arquivo>').join(', '));
    }
    lines.push('');
    lines.push('Acesse sua conta para visualizar mais detalhes.');

    const text = lines.join('\n');

    await transporter.sendMail({ from, to: toEmail, subject, text });
    return true;
  } catch (err) {
    console.error('Falha ao enviar email de contrato para', toEmail, err && err.message);
    return false;
  }
}

async function sendClientDecisionEmailToProfessional(toEmail, toName, payload) {
  if (!transporter) {
    console.warn('SMTP transporter not configured or nodemailer missing, skipping decision email to', toEmail);
    return false;
  }
  try {
    const from = process.env.EMAIL_FROM || process.env.SMTP_USER || 'no-reply@example.com';
    const subject = payload && payload.subject ? payload.subject : 'Atualização da solicitação';
    const lines = [];
    lines.push(`Olá ${toName || ''},`);
    lines.push(payload && payload.intro ? payload.intro : 'Sua solicitação recebeu uma atualização.');
    lines.push('');
    if (payload && payload.contractId) lines.push(`Contrato: ${payload.contractId}`);
    if (payload && payload.clientName) lines.push(`Cliente: ${payload.clientName}`);
    if (payload && payload.status) lines.push(`Novo status: ${payload.status}`);
    if (payload && payload.note) lines.push(`Observação do cliente: ${payload.note}`);
    lines.push('');
    lines.push('Acesse sua conta para ver os detalhes.');

    await transporter.sendMail({ from, to: toEmail, subject, text: lines.join('\n') });
    return true;
  } catch (err) {
    console.error('Falha ao enviar email de decisão do cliente para', toEmail, err && err.message);
    return false;
  }
}

// ================== EMAIL VERIFICATION (signup) ==================
const pendingEmailCodes = new Map(); // email -> { code, expiresAt, lastSentAt, attempts }
const pendingEmailLinks = new Map(); // email -> { token, expiresAt, lastSentAt }
const verifiedEmailTokens = new Map(); // token -> { email, expiresAt }
const pendingRegistrations = new Map(); // token -> { payload, redirectPath, expiresAt }
const pendingRegistrationByEmail = new Map(); // email -> { token, lastSentAt, expiresAt }
const EMAIL_CODE_TTL_MS = 10 * 60 * 1000; // 10 min
const EMAIL_CODE_RESEND_MS = 60 * 1000; // 60s
const EMAIL_LINK_TTL_MS = 15 * 60 * 1000; // 15 min
const EMAIL_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 min
const REGISTRATION_LINK_TTL_MS = 30 * 60 * 1000; // 30 min
const REGISTRATION_LINK_RESEND_MS = 60 * 1000; // 60s

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

function generateSixDigitCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

async function sendSignupVerificationEmail(toEmail, code) {
  if (!transporter) return false;
  try {
    const from = process.env.EMAIL_FROM || process.env.SMTP_USER || 'no-reply@example.com';
    const subject = 'Código de verificação de e-mail - REGULIX';
    const text = [
      'Seu código de verificação é:',
      '',
      code,
      '',
      'Esse código expira em 10 minutos.'
    ].join('\n');
    await transporter.sendMail({ from, to: toEmail, subject, text });
    return true;
  } catch (err) {
    console.error('Falha ao enviar código de verificação para', toEmail, err && err.message);
    return false;
  }
}

function getAppOrigin(req) {
  return process.env.FRONTEND_ORIGIN || `${req.protocol}://${req.get('host')}`;
}

function sanitizeRedirectPath(value, fallback = '/register.html') {
  const raw = String(value || '').trim();
  if (!raw) return fallback;
  if (!raw.startsWith('/')) return fallback;
  if (raw.startsWith('//')) return fallback;
  return raw;
}

async function sendSignupMagicLinkEmail(toEmail, link) {
  if (!transporter) return false;
  try {
    const from = process.env.EMAIL_FROM || process.env.SMTP_USER || 'no-reply@example.com';
    const subject = 'Confirme seu e-mail - REGULIX';
    const text = [
      'Para concluir seu cadastro, clique no link abaixo:',
      '',
      link,
      '',
      'Esse link expira em 15 minutos.'
    ].join('\n');
    await transporter.sendMail({ from, to: toEmail, subject, text });
    return true;
  } catch (err) {
    console.error('Falha ao enviar link de verificação para', toEmail, err && err.message);
    return false;
  }
}

async function sendRegistrationConfirmationEmail(toEmail, link) {
  if (!transporter) return false;
  try {
    const from = process.env.EMAIL_FROM || process.env.SMTP_USER || 'no-reply@example.com';
    const subject = 'Confirme e ative seu cadastro - REGULIX';
    const text = [
      'Recebemos seu cadastro.',
      'Para ativar sua conta, clique no link abaixo:',
      '',
      link,
      '',
      'Esse link expira em 30 minutos.'
    ].join('\n');
    await transporter.sendMail({ from, to: toEmail, subject, text });
    return true;
  } catch (err) {
    console.error('Falha ao enviar link de confirmação de cadastro para', toEmail, err && err.message);
    return false;
  }
}

function isProfessionalRole(role) {
  const r = String(role || '').toLowerCase();
  return r === 'profissional' || r === 'professional';
}

const adminSessions = new Map();
function generateAdminToken() {
  return crypto.randomBytes(24).toString('hex');
}
function getAdminToken(req) {
  return req.header('X-Admin-Token') || req.body.admin_token || req.query.admin_token || null;
}
function isAdminAuthenticated(req) {
  const token = getAdminToken(req);
  if (!token) return false;
  const session = adminSessions.get(token);
  if (!session) return false;
  const ttlMs = 30 * 60 * 1000;
  if (Date.now() - session.createdAt > ttlMs) {
    adminSessions.delete(token);
    return false;
  }
  return true;
}

async function createUserRegistration(payload) {
  const { name, email, password, role, profile } = payload || {};
  const emailNorm = normalizeEmail(email);
  if (!emailNorm || !password) {
    return { ok: false, status: 400, error: 'Email e senha são obrigatórios' };
  }

  const { data: existing, error: existingErr } = await supabase
    .from('user')
    .select('id')
    .ilike('email', emailNorm)
    .limit(1);

  if (existingErr) {
    console.error('Supabase fetch error (register existing user):', existingErr);
    return { ok: false, status: 500, error: 'Erro ao validar e-mail' };
  }
  if (Array.isArray(existing) && existing.length > 0) {
    return { ok: false, status: 409, error: 'Já existe cadastro para este e-mail.' };
  }

  const hash = bcrypt.hashSync(password, 10);
  let geocodeCoords = null;
  try {
    const addrStr = buildAddressStringFromProfile(profile);
    if (addrStr) geocodeCoords = await geocodeAddressString(addrStr);
  } catch (e) { console.warn('Geocode attempt failed during register:', e && e.message); }

  const newRow = {
    name: name || null,
    email: emailNorm,
    role: role || null,
    password_hash: hash,
    phone: (profile && (profile.telefone || profile.phone)) || null,
    cpf_cnpj: (profile && (profile.cpf || profile.cpf_cnpj)) || null,
    profession: (profile && (profile.profissao || profile.profession)) || null,
    service_radius: (profile && (profile.raio || profile.service_radius || profile.radius_km)) || null,
    photo: (profile && (profile.foto || profile.photo || profile.logo)) || null,
    city: (profile && (
      (profile.address && (profile.address.city || profile.address.localidade || profile.address.cidade)) ||
      (profile.endereco && (profile.endereco.city || profile.endereco.localidade || profile.endereco.cidade)) ||
      profile.city || profile.localidade || profile.cidade
    )) || null,
    latitude: geocodeCoords ? geocodeCoords.latitude : null,
    longitude: geocodeCoords ? geocodeCoords.longitude : null,
    profile: profile || null,
    created_at: new Date().toISOString()
  };

  const { data, error } = await supabase.from('user').insert([newRow]).select().single();
  if (error) {
    console.error('Supabase insert error (register):', error);
    return { ok: false, status: 500, error: error.message || 'Erro ao cadastrar' };
  }

  // O cadastro de profissional agora é criado sem redirecionar para pagamento imediato.
  // O fluxo de pagamento permanece disponível em outros endpoints quando necessário.
  return { ok: true, user: data };
}

function validateAndConsumeVerificationToken(email, token) {
  const emailNorm = normalizeEmail(email);
  const tk = String(token || '').trim();
  if (!emailNorm || !tk) return { ok: false, error: 'Verificação de e-mail obrigatória.' };
  const entry = verifiedEmailTokens.get(tk);
  if (!entry) return { ok: false, error: 'Token de verificação inválido.' };
  if (entry.expiresAt < Date.now()) {
    verifiedEmailTokens.delete(tk);
    return { ok: false, error: 'Token de verificação expirado.' };
  }
  if (entry.email !== emailNorm) {
    return { ok: false, error: 'Token não corresponde ao e-mail informado.' };
  }
  verifiedEmailTokens.delete(tk);
  pendingEmailCodes.delete(emailNorm);
  return { ok: true };
}

app.post('/auth/send-email-code', async (req, res) => {
  try {
    const email = normalizeEmail(req.body && req.body.email);
    if (!email || !isValidEmail(email)) return res.status(400).json({ error: 'E-mail inválido.' });
    if (!transporter) return res.status(500).json({ error: 'Serviço de e-mail não configurado no servidor.' });

    const now = Date.now();
    const existing = pendingEmailCodes.get(email);
    if (existing && existing.lastSentAt && (now - existing.lastSentAt) < EMAIL_CODE_RESEND_MS) {
      const waitSeconds = Math.ceil((EMAIL_CODE_RESEND_MS - (now - existing.lastSentAt)) / 1000);
      return res.status(429).json({ error: `Aguarde ${waitSeconds}s para solicitar novo código.` });
    }

    const code = generateSixDigitCode();
    const sent = await sendSignupVerificationEmail(email, code);
    if (!sent) return res.status(500).json({ error: 'Falha ao enviar código de verificação.' });

    pendingEmailCodes.set(email, {
      code,
      expiresAt: now + EMAIL_CODE_TTL_MS,
      lastSentAt: now,
      attempts: 0
    });

    return res.json({ success: true, message: 'Código enviado para o e-mail informado.' });
  } catch (err) {
    console.error('/auth/send-email-code error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

app.post('/auth/verify-email-code', async (req, res) => {
  try {
    const email = normalizeEmail(req.body && req.body.email);
    const code = String((req.body && req.body.code) || '').trim();

    if (!email || !isValidEmail(email)) return res.status(400).json({ error: 'E-mail inválido.' });
    if (!/^\d{6}$/.test(code)) return res.status(400).json({ error: 'Código inválido. Informe 6 dígitos.' });

    const entry = pendingEmailCodes.get(email);
    if (!entry) return res.status(400).json({ error: 'Nenhum código pendente para este e-mail.' });
    if (entry.expiresAt < Date.now()) {
      pendingEmailCodes.delete(email);
      return res.status(400).json({ error: 'Código expirado. Solicite um novo.' });
    }

    entry.attempts = (entry.attempts || 0) + 1;
    if (entry.attempts > 5) {
      pendingEmailCodes.delete(email);
      return res.status(429).json({ error: 'Muitas tentativas. Solicite novo código.' });
    }

    if (entry.code !== code) {
      pendingEmailCodes.set(email, entry);
      return res.status(400).json({ error: 'Código incorreto.' });
    }

    pendingEmailCodes.delete(email);
    const token = crypto.randomBytes(24).toString('hex');
    verifiedEmailTokens.set(token, { email, expiresAt: Date.now() + EMAIL_TOKEN_TTL_MS });

    return res.json({ success: true, token });
  } catch (err) {
    console.error('/auth/verify-email-code error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

app.post('/auth/send-email-link', async (req, res) => {
  try {
    const email = normalizeEmail(req.body && req.body.email);
    const redirectPath = sanitizeRedirectPath(req.body && req.body.redirect_path, '/register.html');
    if (!email || !isValidEmail(email)) return res.status(400).json({ error: 'E-mail inválido.' });
    if (!transporter) return res.status(500).json({ error: 'Serviço de e-mail não configurado no servidor.' });

    const now = Date.now();
    const existing = pendingEmailLinks.get(email);
    if (existing && existing.lastSentAt && (now - existing.lastSentAt) < EMAIL_CODE_RESEND_MS) {
      const waitSeconds = Math.ceil((EMAIL_CODE_RESEND_MS - (now - existing.lastSentAt)) / 1000);
      return res.status(429).json({ error: `Aguarde ${waitSeconds}s para solicitar novo link.` });
    }

    const linkToken = crypto.randomBytes(24).toString('hex');
    pendingEmailLinks.set(email, {
      token: linkToken,
      expiresAt: now + EMAIL_LINK_TTL_MS,
      lastSentAt: now
    });

    const origin = getAppOrigin(req);
    const link = `${origin}/auth/verify-email-link?email=${encodeURIComponent(email)}&token=${encodeURIComponent(linkToken)}&redirect_path=${encodeURIComponent(redirectPath)}`;

    const sent = await sendSignupMagicLinkEmail(email, link);
    if (!sent) return res.status(500).json({ error: 'Falha ao enviar link de verificação.' });

    return res.json({ success: true, message: 'Link de verificação enviado para o e-mail informado.' });
  } catch (err) {
    console.error('/auth/send-email-link error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

app.get('/auth/verify-email-link', async (req, res) => {
  try {
    const email = normalizeEmail(req.query && req.query.email);
    const token = String((req.query && req.query.token) || '').trim();
    const redirectPath = sanitizeRedirectPath(req.query && req.query.redirect_path, '/register.html');
    const origin = getAppOrigin(req);

    if (!email || !isValidEmail(email) || !token) {
      return res.status(400).send('Link inválido.');
    }

    const pending = pendingEmailLinks.get(email);
    if (!pending) return res.status(400).send('Link inválido ou já utilizado.');
    if (pending.expiresAt < Date.now()) {
      pendingEmailLinks.delete(email);
      return res.status(400).send('Link expirado. Solicite um novo.');
    }
    if (pending.token !== token) return res.status(400).send('Link inválido.');

    pendingEmailLinks.delete(email);
    const verificationToken = crypto.randomBytes(24).toString('hex');
    verifiedEmailTokens.set(verificationToken, { email, expiresAt: Date.now() + EMAIL_TOKEN_TTL_MS });

    const sep = redirectPath.includes('?') ? '&' : '?';
    const target = `${origin}${redirectPath}${sep}email_verified=${encodeURIComponent(email)}&email_verified_token=${encodeURIComponent(verificationToken)}`;
    return res.redirect(target);
  } catch (err) {
    console.error('/auth/verify-email-link error:', err && err.message);
    return res.status(500).send('Erro interno no servidor');
  }
});

app.post('/auth/register-pending', async (req, res) => {
  try {
    const payload = req.body || {};
    const email = normalizeEmail(payload.email);
    const termsAccepted = !!payload.terms_accepted;
    const redirectPath = sanitizeRedirectPath(payload.redirect_path, '/index.html');

    if (!termsAccepted) return res.status(400).json({ error: 'É necessário aceitar os termos para continuar.' });
    if (!email || !isValidEmail(email)) return res.status(400).json({ error: 'E-mail inválido.' });
    if (!payload.password) return res.status(400).json({ error: 'Senha é obrigatória.' });
    if (!transporter) return res.status(500).json({ error: 'Serviço de e-mail não configurado no servidor.' });

    const now = Date.now();
    const byEmail = pendingRegistrationByEmail.get(email);
    if (byEmail && byEmail.lastSentAt && (now - byEmail.lastSentAt) < REGISTRATION_LINK_RESEND_MS) {
      const waitSeconds = Math.ceil((REGISTRATION_LINK_RESEND_MS - (now - byEmail.lastSentAt)) / 1000);
      return res.status(429).json({ error: `Aguarde ${waitSeconds}s para solicitar novo link.` });
    }

    const token = crypto.randomBytes(24).toString('hex');
    const payloadToSave = { ...payload, email, terms_accepted: true };
    const expiresAt = now + REGISTRATION_LINK_TTL_MS;
    pendingRegistrations.set(token, { payload: payloadToSave, redirectPath, expiresAt });
    pendingRegistrationByEmail.set(email, { token, lastSentAt: now, expiresAt });

    const origin = getAppOrigin(req);
    const link = `${origin}/auth/confirm-registration?token=${encodeURIComponent(token)}`;
    const sent = await sendRegistrationConfirmationEmail(email, link);
    if (!sent) return res.status(500).json({ error: 'Falha ao enviar e-mail de confirmação.' });

    return res.json({ success: true, message: 'Link de confirmação enviado. Clique no link para ativar seu cadastro.' });
  } catch (err) {
    console.error('/auth/register-pending error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

app.post('/service-requests/:id/claim', async (req, res) => {
  try {
    const id = req.params.id;
    const caller = req.header('X-User-Id') || req.body.professional_id || null;
    if (!caller) return res.status(401).json({ error: 'X-User-Id header obrigatório' });
    const note = String(req.body.note || req.body.message || '').trim();

    const { data: existing, error: fetchErr } = await supabase.from('service_requests').select('*').eq('id', id).single();
    if (fetchErr) {
      console.error('/service-requests/:id/claim fetch error:', fetchErr);
      return res.status(500).json({ error: fetchErr.message || 'Erro ao buscar solicitação' });
    }
    if (!existing) return res.status(404).json({ error: 'Solicitação não encontrada' });

    const responseRow = {
      request_id: id,
      professional_id: caller,
      note: note || null,
      status: 'pending',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    const { data: responseData, error: responseErr } = await supabase.from('professional_responses').insert([responseRow]).select().single();
    if (responseErr) {
      console.error('/service-requests/:id/claim response insert error:', responseErr);
      return res.status(500).json({ error: responseErr.message || 'Erro ao registrar resposta do profissional' });
    }

    let updatedRequest = existing;
    const statusNorm = String(existing.status || '').toLowerCase();
    const analysisStatuses = ['em analise', 'em análise', 'em andamento', 'pendente_aprovacao_cliente', 'pending_approval_client', 'pending_approval', 'aguardando_aprovacao_cliente'];
    if (!analysisStatuses.includes(statusNorm)) {
      const updatedRow = { status: 'Em análise', updated_at: new Date().toISOString() };
      const { data: updated, error: upErr } = await supabase.from('service_requests').update(updatedRow).eq('id', id).select().single();
      if (upErr) {
        console.error('/service-requests/:id/claim update error:', upErr);
      } else {
        updatedRequest = updated;
      }
    }

    try {
      let prof = null;
      try {
        const p = await supabase.from('user').select('id,name,email').eq('id', caller).single();
        if (!p.error && p.data) prof = p.data;
      } catch (e) { }

      let client = null;
      try {
        if (existing && existing.client_id) {
          const c = await supabase.from('user').select('id,name,email').eq('id', existing.client_id).single();
          if (!c.error && c.data) client = c.data;
        }
      } catch (e) { }

      const adminEmail = process.env.ADMIN_EMAIL || process.env.CONTACT_EMAIL || process.env.EMAIL_FROM || null;
      if (adminEmail) {
        try {
          await sendContractEmail(adminEmail, 'Administrador', updatedRequest, prof || null);
        } catch (e) { console.warn('Falha ao enviar email para admin:', e && e.message); }
      }
      if (client && client.email) {
        try {
          const payload = {
            subject: 'Nova proposta para sua solicitação',
            intro: `Um profissional demonstrou interesse na sua solicitação "${updatedRequest.service_name || 'serviço'}". O status agora está: ${updatedRequest.status || 'Em análise'}.`,
            contractId: updatedRequest.id,
            clientName: client.name || '',
            status: updatedRequest.status || ''
          };
          await sendClientDecisionEmailToProfessional(client.email, client.name || client.email, payload);
        } catch (e) { console.warn('Falha ao enviar notificação ao cliente:', e && e.message); }
      }
    } catch (e) { console.warn('Erro nas notificações após claim:', e && e.message); }

    return res.json({ success: true, request: updatedRequest, response: responseData });
  } catch (err) {
    console.error('/service-requests/:id/claim handler error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

app.post('/admin/login', async (req, res) => {
  try {
    const { password } = req.body;
    if (!password) return res.status(400).json({ error: 'Senha de administrador é obrigatória.' });
    if (!process.env.ADMIN_PASSWORD) return res.status(500).json({ error: 'Admin password não configurada no servidor.' });
    if (password !== process.env.ADMIN_PASSWORD) return res.status(401).json({ error: 'Senha de administrador inválida.' });
    const token = generateAdminToken();
    adminSessions.set(token, { createdAt: Date.now() });
    return res.json({ success: true, token });
  } catch (err) {
    console.error('/admin/login handler error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

app.get('/admin/requests', async (req, res) => {
  try {
    if (!isAdminAuthenticated(req)) return res.status(401).json({ error: 'Token de administrador inválido ou expirado.' });
    const { data, error } = await supabase.from('service_requests').select('*').order('created_at', { ascending: false });
    if (error) {
      console.error('/admin/requests supabase error:', error);
      return res.status(500).json({ error: error.message || 'Erro ao listar solicitações' });
    }
    return res.json({ success: true, requests: data || [] });
  } catch (err) {
    console.error('/admin/requests handler error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

app.get('/admin/requests/:id/responses', async (req, res) => {
  try {
    if (!isAdminAuthenticated(req)) return res.status(401).json({ error: 'Token de administrador inválido ou expirado.' });
    const requestId = req.params.id;
    const { data, error } = await supabase.from('professional_responses').select('*').eq('request_id', requestId).order('created_at', { ascending: false });
    if (error) {
      console.error('/admin/requests/:id/responses supabase error:', error);
      return res.status(500).json({ error: error.message || 'Erro ao listar respostas' });
    }
    return res.json({ success: true, responses: data || [] });
  } catch (err) {
    console.error('/admin/requests/:id/responses handler error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

app.post('/admin/requests/:id/status', async (req, res) => {
  try {
    if (!isAdminAuthenticated(req)) return res.status(401).json({ error: 'Token de administrador inválido ou expirado.' });
    const requestId = req.params.id;
    const { status, assigned_professional_id, accepted_response_id } = req.body;
    if (!status) return res.status(400).json({ error: 'Status é obrigatório.' });

    const update = { status, updated_at: new Date().toISOString() };
    if (assigned_professional_id) update.professional_id = assigned_professional_id;
    if (accepted_response_id) {
      const { data: resp, error: respErr } = await supabase.from('professional_responses').select('professional_id').eq('id', accepted_response_id).single();
      if (!respErr && resp && resp.professional_id) {
        update.professional_id = resp.professional_id;
      }
    }

    const { data, error } = await supabase.from('service_requests').update(update).eq('id', requestId).select().single();
    if (error) {
      console.error('/admin/requests/:id/status supabase error:', error);
      return res.status(500).json({ error: error.message || 'Erro ao atualizar status da solicitação' });
    }
    return res.json({ success: true, request: data });
  } catch (err) {
    console.error('/admin/requests/:id/status handler error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});
async function geocodeAddressString(query) {
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=1`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': GEO_USER_AGENT }
    });
    // Protege contra respostas não-JSON (ex: página de erro / rate-limit) e códigos HTTP não-ok
    const contentType = resp.headers.get('content-type') || '';
    if (!resp.ok) {
      const text = await resp.text().catch(() => '<unreadable body>');
      console.warn('Geocode HTTP error', resp.status, resp.statusText, 'for query', query, 'body:', String(text).slice(0, 200));
      // tentar fallback para OpenCage se a chave estiver disponível
      if (process.env.OPENCAGE_KEY) {
        const fb = await geocodeOpenCage(query);
        if (fb) return fb;
      }
      return null;
    }
    if (!contentType.includes('application/json')) {
      const text = await resp.text().catch(() => '<non-json body>');
      console.warn('Geocode non-JSON response for', query, 'body snippet:', String(text).slice(0,200));
      if (process.env.OPENCAGE_KEY) {
        const fb = await geocodeOpenCage(query);
        if (fb) return fb;
      }
      return null;
    }
    let arr;
    try {
      arr = await resp.json();
    } catch (e) {
      const txt = await resp.text().catch(() => '<invalid json>');
      console.warn('Geocode parse error for', query, 'body snippet:', String(txt).slice(0,200));
      if (process.env.OPENCAGE_KEY) {
        const fb = await geocodeOpenCage(query);
        if (fb) return fb;
      }
      return null;
    }
    if (Array.isArray(arr) && arr.length > 0) {
      const first = arr[0];
      return { latitude: parseFloat(first.lat), longitude: parseFloat(first.lon) };
    }
  } catch (err) {
    console.warn('Geocode error for', query, err && err.message);
    if (process.env.OPENCAGE_KEY) {
      try {
        const fb = await geocodeOpenCage(query);
        if (fb) return fb;
      } catch (_) { /* ignore */ }
    }
  }
  return null;
}

function buildAddressStringFromProfile(p) {
  if (!p) return '';
  // suportar profile.endereco (pt-BR) e profile.address (en)
  const addr = p.endereco || p.address || {};
  const parts = [];
  if (addr.rua) parts.push(addr.rua);
  if (addr.street) parts.push(addr.street);
  if (addr.numero) parts.push(addr.numero);
  if (addr.number) parts.push(addr.number);
  if (addr.bairro) parts.push(addr.bairro);
  if (addr.neighborhood) parts.push(addr.neighborhood);
  if (addr.cidade) parts.push(addr.cidade);
  if (addr.city) parts.push(addr.city);
  if (p.city) parts.push(p.city);
  if (addr.cep) parts.push(addr.cep);
  if (addr.postcode) parts.push(addr.postcode);
  return parts.filter(Boolean).join(', ');
}

// Simple in-memory cache for geocoding results (keyed by query string)
const geocodeCache = new Map();
async function geocodeWithCache(query) {
  if (!query) return null;
  const key = String(query).trim().toLowerCase();
  const entry = geocodeCache.get(key);
  const TTL = 24 * 60 * 60 * 1000; // 24h
  if (entry && (Date.now() - entry.ts) < TTL) return entry.coords;
  const coords = await geocodeAddressString(query);
  geocodeCache.set(key, { coords, ts: Date.now() });
  return coords;
}

// In-memory caches to speed up /api/profissionais responses
const professionalsCache = new Map(); // key -> { ts, data }
const reviewsAggCache = new Map(); // key (comma ids) -> { ts, agg }
const CACHE_TTL_MS = (parseInt(process.env.CACHE_TTL_SECONDS || '30', 10) * 1000);


// ================== ROTAS ==================
app.post("/login", async (req, res) => {
  const { email, password } = req.body;

  // Seleciona apenas as colunas necessárias (incluindo password_hash para verificação)
  const { data, error } = await supabase
    .from('user')
    .select('id, name, role, email, password_hash')
    .ilike('email', email)
    .single();

  if (error) {
    console.error('Supabase fetch error (login):', error);
    return res.status(500).json({ error: 'Erro ao consultar usuário' });
  }

  const user = data;
  if (!user) {
    console.warn('Login: usuário não encontrado para email=', email);
    return res.status(401).json({ error: 'Usuário ou senha inválidos' });
  }

  // Tenta comparar com bcrypt; se falhar, registra para depuração
  const okBcrypt = bcrypt.compareSync(password, user.password_hash);
  if (!okBcrypt) {
    console.warn('Login: senha inválida para usuário id=', user.id, ' email=', user.email);
    return res.status(401).json({ error: 'Usuário ou senha inválidos' });
  }

  // Não exponha o password_hash no retorno
  const safeUser = { id: user.id, name: user.name, role: user.role, email: user.email };
  res.json({ success: true, user: safeUser });
});

app.post("/register", async (req, res) => {
  try {
    console.log('POST /register payload:', req.body);
    const { name, email, password, role, profile, email_verification_token } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email e senha são obrigatórios' });
    }

    const emailVerificationRequired = String(process.env.EMAIL_VERIFICATION_REQUIRED || 'true').toLowerCase() !== 'false';
    if (emailVerificationRequired) {
      const check = validateAndConsumeVerificationToken(email, email_verification_token);
      if (!check.ok) return res.status(400).json({ error: check.error || 'Verificação de e-mail obrigatória.' });
    }
    const result = await createUserRegistration({ name, email, password, role, profile });
    if (!result.ok) return res.status(result.status || 500).json({ error: result.error || 'Erro ao cadastrar' });
    return res.json({ success: true, user: result.user, checkout: result.checkout || null, warning: result.warning || null });
  } catch (err) {
    console.error('Register handler error:', err);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// Rota para atualizar dados do usuário (edição)
app.patch('/user', async (req, res) => {
  try {
    const payload = req.body;
    const id = payload.id;
    if (!id) return res.status(400).json({ error: 'id é obrigatório' });

    const update = {};
    console.log('PATCH /user payload received:', JSON.stringify(payload));
    if (payload.name) update.name = payload.name;
    if (payload.email) update.email = payload.email;
    if (payload.password) update.password_hash = bcrypt.hashSync(payload.password, 10);
    if (payload.role) update.role = payload.role;
    if (payload.profile) {
      let p = payload.profile;
      if (typeof p === 'string') {
        try { p = JSON.parse(p); } catch (e) { console.warn('PATCH /user: profile is string but JSON.parse failed', e && e.message); p = payload.profile; }
      }
      if (p.telefone || p.phone) update.phone = p.telefone || p.phone;
      if (p.cpf) update.cpf_cnpj = p.cpf;
      if (p.profissao || p.profession) update.profession = p.profissao || p.profession;
      if (p.raio || p.service_radius || p.radius_km) update.service_radius = p.raio || p.service_radius || p.radius_km;
      if (p.foto || p.photo || p.logo) update.photo = p.foto || p.photo || p.logo;
      // mapear cidade se estiver presente no profile
      if (p.address && (p.address.city || p.address.localidade || p.address.cidade)) {
        update.city = p.address.city || p.address.localidade || p.address.cidade;
      } else if (p.endereco && (p.endereco.city || p.endereco.localidade || p.endereco.cidade)) {
        update.city = p.endereco.city || p.endereco.localidade || p.endereco.cidade;
      } else if (p.city || p.localidade || p.cidade) {
        update.city = p.city || p.localidade || p.cidade;
      }
      update.profile = p;
      // tentar geocodificar se houver informação de endereço/cidade
      try {
        const addrStrForGeo = buildAddressStringFromProfile(p);
        console.log('PATCH /user: geocode address string:', addrStrForGeo || '<empty>');
        let coords = null;
        if (addrStrForGeo) {
          coords = await geocodeWithCache(addrStrForGeo);
          console.log('PATCH /user: geocode coords result (from addr):', coords);
        }
        // fallback: se não obteve coords pela string completa, tente apenas a cidade
        if (!coords && (p.city || p.cidade || (p.address && (p.address.city || p.address.localidade)))) {
          const cityQuery = p.city || p.cidade || (p.address && (p.address.city || p.address.localidade));
          console.log('PATCH /user: geocode fallback city string:', cityQuery);
          coords = await geocodeWithCache(cityQuery);
          console.log('PATCH /user: geocode coords result (from city):', coords);
        }
        if (coords) {
          update.latitude = coords.latitude;
          update.longitude = coords.longitude;
        } else {
          console.log('PATCH /user: no geocode coords obtained for user id', id);
        }
      } catch (e) { console.warn('Geocode attempt failed during PATCH /user:', e && e.message); }
    }

    console.log('PATCH /user update object:', JSON.stringify(update));

    if (Object.keys(update).length === 0) return res.status(400).json({ error: 'Nada para atualizar' });

    update.updated_at = new Date().toISOString();

    const { data, error } = await supabase.from('user').update(update).eq('id', id).select().single();
    if (error) {
      console.error('Supabase update error (/user):', error);
      return res.status(500).json({ error: error.message || 'Erro ao atualizar usuário' });
    }

    return res.json({ success: true, user: data });
  } catch (err) {
    console.error('PATCH /user error:', err);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// ================== ROTA PARA OBSERVAÇÕES DE CONTRATO ==================
app.get('/contract_observations', async (req, res) => {
    try {
        const { contract_id } = req.query;
        if (!contract_id) {
            return res.status(400).json({ error: 'O parâmetro contract_id é obrigatório' });
        }

        const { data, error } = await supabase
            .from('contract_observations')
            .select(`
                id,
                contract_id,
                note,
                created_at,
                author_id,
                author:user ( id, name )
            `)
            .eq('contract_id', contract_id)
            .order('created_at', { ascending: true });

        if (error) {
            console.error('Supabase error fetching contract_observations:', error);
            return res.status(500).json({ error: 'Erro ao buscar observações do contrato' });
        }

        res.json(data || []);
    } catch (err) {
        console.error('Error in /contract_observations endpoint:', err);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});


// ================== START ==================
app.listen(3000, () => {
  console.log("✅ Servidor rodando em http://localhost:3000");
});

// Rota para servir a página de solicitações sem precisar colocar a extensão
app.get('/solicitacoes', (req, res) => {
  res.sendFile(path.join(process.cwd(), 'solicitacoes.html'));
});

// Rota para servir a página de conta
app.get('/conta', (req, res) => {
  res.sendFile(path.join(process.cwd(), 'conta.html'));
});

// Rota para página de profissionais
app.get('/profissionais', (req, res) => {
  res.sendFile(path.join(process.cwd(), 'profissionais.html'));
});

// Redirecionamento caso haja digitação errada para /profissionai
app.get('/profissionai', (req, res) => {
  res.redirect('/profissionais');
});

// Rota para obter dados do usuário (sem expor password_hash)
app.get('/me', async (req, res) => {
  try {
    const id = req.query.id;
    if (!id) return res.status(400).json({ error: 'id é obrigatório' });

    // Seleciona apenas colunas com maior chance de existir na tabela atual.
    const { data, error } = await supabase
      .from('user')
      .select('id, name, role, email, phone, cpf_cnpj, profession, service_radius, photo, city, profile, created_at, payment_account_id, payment_onboarded')
      .eq('id', id)
      .single();

    if (error) {
      console.error('Supabase fetch error (/me):', error);
      return res.status(500).json({ error: 'Erro ao consultar usuário' });
    }

    if (!data) return res.status(404).json({ error: 'Usuário não encontrado' });

    return res.json({ success: true, user: data });
  } catch (err) {
    console.error('/me handler error:', err);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// Rota para listar profissionais (usada pela página de profissionais)
app.get('/api/profissionais', async (req, res) => {
  try {
    console.log('GET /api/profissionais called (role=profissional)');

    const { city, lat, lng } = req.query;

    // pagination params to avoid returning too many rows at once
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || '50', 10)));
    const offset = Math.max(0, parseInt(req.query.offset || '0', 10));

    // parse min_rating query (optional)
    const minRatingRaw = req.query.min_rating;
    const minRating = (typeof minRatingRaw !== 'undefined' && minRatingRaw !== null && String(minRatingRaw).trim() !== '') ? parseFloat(minRatingRaw) : null;

    // If no city/lat provided, fallback to returning professionals with pagination
    if (!city && !(lat && lng)) {
      const cacheKey = `all:${minRating || 'none'}:limit${limit}:off${offset}`;
      const cached = professionalsCache.get(cacheKey);
      if (cached && (Date.now() - cached.ts) < CACHE_TTL_MS) {
        console.log('/api/profissionais: returning cached result for', cacheKey);
        return res.json(cached.data);
      }

      const { data, error } = await supabase
        .from('user')
        .select('id, name, profession, photo, profile, service_radius, role, phone, cpf_cnpj, city, latitude, longitude, created_at')
        .ilike('role', 'profissional')
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (error) {
        console.error('Supabase fetch error (/api/profissionais):', error);
        return res.status(500).json({ error: 'Erro ao consultar profissionais' });
      }

      const items = data || [];
      // aggregate reviews for these professionals (single query)
      try {
        const ids = items.map(i => i.id).filter(Boolean);
        let agg = {};
        if (ids.length > 0) {
          const idsKey = ids.join(',');
          const cachedAgg = reviewsAggCache.get(idsKey);
          if (cachedAgg && (Date.now() - cachedAgg.ts) < CACHE_TTL_MS) {
            agg = cachedAgg.agg;
          } else {
            const { data: revs, error: revErr } = await supabase
              .from('reviews')
              .select('professional_id, rating')
              .in('professional_id', ids);
            if (revErr) {
              console.error('Supabase fetch error (/reviews aggregation):', revErr);
            } else if (revs && revs.length > 0) {
              revs.forEach(r => {
                const k = String(r.professional_id);
                if (!agg[k]) agg[k] = { sum: 0, count: 0 };
                agg[k].sum += (r.rating || 0);
                agg[k].count += 1;
              });
            }
            reviewsAggCache.set(idsKey, { ts: Date.now(), agg });
          }
        }
        items.forEach(it => {
          const a = agg[String(it.id)];
          it.avaliacao = a ? (a.sum / a.count) : null;
          it.reviews_count = a ? a.count : 0;
        });

        // apply minRating filter if requested
        let out = items;
        if (minRating !== null && !isNaN(minRating)) {
          out = items.filter(it => (typeof it.avaliacao === 'number') && it.avaliacao >= minRating);
        }
        const payload = out;
        professionalsCache.set(cacheKey, { ts: Date.now(), data: payload });
        return res.json(payload);
      } catch (e) { console.warn('Error aggregating reviews:', e && e.message); }
    }

    // Resolve coordinates: prefer lat/lng params, otherwise geocode city name (with cache)
    let cityLat = parseFloat(lat);
    let cityLng = parseFloat(lng);
    if (!(cityLat && cityLng) && city) {
      const coords = await geocodeWithCache(city);
      if (!coords) return res.status(400).json({ error: 'Não foi possível geocodificar a cidade' });
      cityLat = coords.latitude;
      cityLng = coords.longitude;
    }

    // Use a bounding box to prefilter professionals from the DB before Haversine
    // This avoids pulling all users into memory. We use a conservative max search radius.
    const MAX_SEARCH_KM = 100; // configurable
    const degLat = MAX_SEARCH_KM / 111; // approx degrees latitude per km
    const latRad = cityLat * Math.PI / 180;
    const degLng = Math.abs(MAX_SEARCH_KM / (111 * Math.cos(latRad))) || (MAX_SEARCH_KM / 111);
    const minLat = cityLat - degLat;
    const maxLat = cityLat + degLat;
    const minLng = cityLng - degLng;
    const maxLng = cityLng + degLng;

    // For geo queries we also use pagination and caching keyed by rounded coords
    const latKey = Math.round(cityLat * 1000) / 1000;
    const lngKey = Math.round(cityLng * 1000) / 1000;
    const geoCacheKey = `geo:${latKey}:${lngKey}:minR${minRating||'none'}:lim${limit}:off${offset}`;
    const cachedGeo = professionalsCache.get(geoCacheKey);
    if (cachedGeo && (Date.now() - cachedGeo.ts) < CACHE_TTL_MS) {
      console.log('/api/profissionais geo: returning cached result for', geoCacheKey);
      return res.json(cachedGeo.data);
    }

    const { data, error } = await supabase
      .from('user')
      .select('id, name, profession, photo, profile, service_radius, role, phone, cpf_cnpj, city, latitude, longitude, created_at')
      .ilike('role', 'profissional')
      .gte('latitude', minLat)
      .lte('latitude', maxLat)
      .gte('longitude', minLng)
      .lte('longitude', maxLng)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      console.error('Supabase fetch error (/api/profissionais geo):', error);
      return res.status(500).json({ error: 'Erro ao consultar profissionais' });
    }

    const professionals = (data || []).map(p => {
      const latP = parseFloat(p.latitude);
      const lonP = parseFloat(p.longitude);
      return Object.assign({}, p, { latitude: latP, longitude: lonP });
    }).filter(p => Number.isFinite(p.latitude) && Number.isFinite(p.longitude));

    // Haversine distance (km)
    function haversine(lat1, lon1, lat2, lon2) {
      const toRad = v => v * Math.PI / 180;
      const R = 6371; // km
      const dLat = toRad(lat2 - lat1);
      const dLon = toRad(lon2 - lon1);
      const a = Math.sin(dLat/2) * Math.sin(dLat/2) + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon/2) * Math.sin(dLon/2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
      return R * c;
    }

    // Filter professionals where distance <= their service_radius
    const matches = professionals.map(p => {
      const dist = haversine(cityLat, cityLng, p.latitude, p.longitude);
      return Object.assign({}, p, { distance_km: dist });
    }).filter(p => {
      const r = parseFloat(p.service_radius);
      if (!Number.isFinite(r)) return false; // no radius defined => not available
      return p.distance_km <= r;
    }).sort((a,b) => a.distance_km - b.distance_km);

    console.log(`/api/profissionais geo returning ${matches.length} items for city/coords`);
    // agregar avaliações para matches
    try {
      const ids = matches.map(m => m.id).filter(Boolean);
      if (ids.length > 0) {
        console.log('/api/profissionais(geo): aggregating reviews for ids count=', ids.length);
        const { data: revs, error: revErr } = await supabase
          .from('reviews')
          .select('professional_id, rating')
          .in('professional_id', ids);
        if (revErr) {
          console.error('Supabase fetch error (/reviews aggregation):', revErr);
        } else {
          console.log('/api/profissionais(geo): reviews rows fetched=', (revs && revs.length) || 0);
          if (revs && revs.length > 0) {
            const agg = {};
            revs.forEach(r => {
              const k = String(r.professional_id);
              if (!agg[k]) agg[k] = { sum: 0, count: 0 };
              agg[k].sum += (r.rating || 0);
              agg[k].count += 1;
            });
            matches.forEach(it => {
              const a = agg[String(it.id)];
              it.avaliacao = a ? (a.sum / a.count) : null;
              it.reviews_count = a ? a.count : 0;
              if (a) console.log(`/api/profissionais(geo): agg for ${it.id} => avg=${it.avaliacao} count=${it.reviews_count}`);
            });
            // apply minRating filter if requested
            if (minRating !== null && !isNaN(minRating)) {
              console.log(`/api/profissionais(geo): applying minRating filter >= ${minRating}`);
              const before = matches.length;
              const filtered = matches.filter(it => (typeof it.avaliacao === 'number') && it.avaliacao >= minRating);
              console.log(`/api/profissionais(geo): filtered by rating ${before} -> ${filtered.length}`);
              return res.json(filtered);
            }
          } else {
            console.log('/api/profissionais(geo): no reviews found for provided ids');
          }
        }
      }
    } catch (e) { console.warn('Error aggregating reviews for geo matches:', e && e.message); }

    return res.json(matches);
  } catch (err) {
    console.error('/api/profissionais handler error:', err);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// Endpoint para criar avaliação de profissional
app.post('/reviews', async (req, res) => {
  try {
    const { professional_id, rating, comment, user_id } = req.body;
    if (!professional_id || !rating) return res.status(400).json({ error: 'professional_id e rating são obrigatórios' });
    const row = {
      professional_id,
      rating: parseInt(rating, 10),
      comment: comment || null,
      user_id: user_id || null,
      created_at: new Date().toISOString()
    };
    const { data, error } = await supabase.from('reviews').insert([row]).select().single();
    if (error) {
      console.error('Supabase insert error (/reviews):', error);
      return res.status(500).json({ error: error.message || 'Erro ao salvar avaliação' });
    }
    return res.json({ success: true, review: data });
  } catch (err) {
    console.error('/reviews handler error:', err);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// DEBUG: retornar reviews por professional_id (temporário)
app.get('/debug/reviews', async (req, res) => {
  try {
    const professional_id = req.query.professional_id;
    if (!professional_id) return res.status(400).json({ error: 'professional_id query param required' });
    const { data, error } = await supabase.from('reviews').select('id, professional_id, user_id, rating, comment, created_at').eq('professional_id', professional_id).order('created_at', { ascending: false });
    if (error) {
      console.error('/debug/reviews supabase error:', error);
      return res.status(500).json({ error: error.message || 'Erro ao consultar reviews' });
    }
    return res.json({ success: true, count: (data && data.length) || 0, reviews: data || [] });
  } catch (err) {
    console.error('/debug/reviews error:', err);
    return res.status(500).json({ error: 'Erro interno' });
  }
});

// ================== STRIPE CONNECT ENDPOINTS (prototype) ==================

// Cria / retorna connected account e link de onboarding para o profissional
app.post('/payments/onboard', async (req, res) => {
  try {
    if (!ensureStripeAvailable(res)) return;
    const { user_id } = req.body;
    if (!user_id) return res.status(400).json({ error: 'user_id required' });

    // buscar usuário
    const { data: user, error: userErr } = await supabase.from('user').select('id, name, email, payment_account_id').eq('id', user_id).single();
    if (userErr) {
      console.error('Supabase error (fetch user for onboard):', userErr);
      return res.status(500).json({ error: 'Erro ao buscar usuário' });
    }

    let accountId = user.payment_account_id || null;
    if (!accountId) {
      // criar connected account (Express)
      const acct = await stripe.accounts.create({
        type: 'express',
        country: 'BR',
        email: user.email || undefined,
        capabilities: { transfers: { requested: true } }
      });
      accountId = acct.id;
      // salvar no supabase
      const { error: upErr } = await supabase.from('user').update({ payment_account_id: accountId }).eq('id', user_id);
      if (upErr) console.warn('Could not save payment_account_id:', upErr);
    }

    // criar account link para onboarding
    const origin = process.env.FRONTEND_ORIGIN || `http://localhost:${process.env.PORT || 3000}`;
    const refresh_url = `${origin}/conta.html`;
    const return_url = `${origin}/conta.html`;
    const link = await stripe.accountLinks.create({
      account: accountId,
      refresh_url,
      return_url,
      type: 'account_onboarding'
    });

    return res.json({ success: true, account_id: accountId, url: link.url });
  } catch (err) {
    console.error('/payments/onboard error:', err);
    return res.status(500).json({ error: 'Erro ao iniciar onboarding' });
  }
});

// Criar sessão de Checkout para pagamento a um profissional (com repasse via transfer_data)
app.post('/payments/create-checkout-session', async (req, res) => {
  try {
    if (!ensureStripeAvailable(res)) return;
    let { professional_id, amount_cents, currency, success_url, cancel_url, description, contract_id } = req.body;
    const caller = req.header('X-User-Id') || req.body.user_id || null;

    // Fluxo recomendado: criar checkout a partir do contrato (com validação de dono)
    let contract = null;
    if (contract_id) {
      const { data: cData, error: cErr } = await supabase
        .from('contracts')
        .select('id, client_id, professional_id, value_cents, currency, details, status')
        .eq('id', contract_id)
        .single();
      if (cErr || !cData) return res.status(404).json({ error: 'Contrato não encontrado para pagamento' });
      contract = cData;

      if (!caller) return res.status(401).json({ error: 'X-User-Id header é obrigatório para pagar contrato' });
      if (String(contract.client_id) !== String(caller)) return res.status(403).json({ error: 'Somente o cliente dono do contrato pode iniciar o pagamento' });

      const statusNorm = String(contract.status || '').toLowerCase();
      const allowedStatuses = ['pending_approval','pendente_aprovacao_cliente','pending_approval_client','aguardando_aprovacao_cliente'];
      if (!allowedStatuses.includes(statusNorm)) {
        return res.status(400).json({ error: `Contrato não está apto para pagamento no status atual ('${contract.status}')` });
      }

      if (!Number.isFinite(Number(contract.value_cents)) || Number(contract.value_cents) <= 0) {
        return res.status(400).json({ error: 'Proposta sem valor válido para pagamento' });
      }

      professional_id = contract.professional_id;
      // Segurança: para pagamento de contrato, SEMPRE usar o valor da proposta salva no contrato.
      amount_cents = contract.value_cents;
      currency = currency || contract.currency || 'brl';
      description = description || contract.details || 'Pagamento de serviço';
    }

    if (!professional_id || !amount_cents) return res.status(400).json({ error: 'professional_id e amount_cents são obrigatórios (ou informe contract_id válido com value_cents)' });
    const amountInt = parseInt(amount_cents, 10);
    if (!Number.isFinite(amountInt) || amountInt <= 0) return res.status(400).json({ error: 'amount_cents inválido' });

    // obter account do profissional
    const { data: user, error: userErr } = await supabase.from('user').select('id, payment_account_id').eq('id', professional_id).single();
    if (userErr) {
      console.error('Supabase error (fetch professional for payment):', userErr);
      return res.status(500).json({ error: 'Erro ao buscar profissional' });
    }
    if (!user || !user.payment_account_id) return res.status(400).json({ error: 'Profissional não possui conta de pagamentos configurada' });

    const feePercent = parseFloat(process.env.PLATFORM_FEE_PERCENT || '10');
    const applicationFee = Math.round((amountInt * (feePercent / 100)) || 0);

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'payment',
      line_items: [{
        price_data: {
          currency: (currency || 'brl'),
          product_data: { name: description || 'Serviço' },
          unit_amount: amountInt
        },
        quantity: 1
      }],
      payment_intent_data: {
        application_fee_amount: applicationFee
      },
      transfer_data: {
        destination: user.payment_account_id
      },
      success_url: success_url || `${process.env.FRONTEND_ORIGIN || 'http://localhost:3000'}/solicitacoes.html?checkout=success`,
      cancel_url: cancel_url || `${process.env.FRONTEND_ORIGIN || 'http://localhost:3000'}/solicitacoes.html?checkout=cancel`,
      metadata: {
        professional_id: String(professional_id),
        contract_id: contract ? String(contract.id) : '',
        client_id: contract ? String(contract.client_id) : '',
        payment_kind: contract ? 'contract' : 'generic'
      }
    });

    // salvar registro mínimo na tabela payments (opcional)
    try {
      await supabase.from('payments').insert([{ professional_id, amount_cents: amountInt, currency: (currency||'brl'), stripe_checkout_session_id: session.id, application_fee_cents: applicationFee, status: 'created' }]);
    } catch (e) { console.warn('Could not insert payments row:', e && e.message); }

    return res.json({ success: true, sessionId: session.id, url: session.url });
  } catch (err) {
    console.error('/payments/create-checkout-session error:', err && err.message);
    return res.status(500).json({ error: 'Erro ao criar sessão de checkout' });
  }
});

// Webhook endpoint (prototype). In production validate signature using STRIPE_WEBHOOK_SECRET and raw body.
app.post('/webhook/stripe', async (req, res) => {
  try {
    let event = req.body;
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || null;
    const stripeSig = req.headers['stripe-signature'];

    if (webhookSecret && stripeSig && stripe && req.rawBody) {
      try {
        event = stripe.webhooks.constructEvent(req.rawBody, stripeSig, webhookSecret);
      } catch (err) {
        console.error('Stripe webhook signature invalid:', err && err.message);
        return res.status(400).json({ error: 'Assinatura de webhook inválida' });
      }
    }

    console.log('Stripe webhook received (prototype):', event && event.type);
    if (!event || !event.type) return res.status(400).json({ error: 'Invalid event' });

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object;
      const professional_id = session.metadata && session.metadata.professional_id;
      const isRegistration = session.metadata && session.metadata.registration === '1';
      const contractId = session.metadata && session.metadata.contract_id ? String(session.metadata.contract_id) : null;
      const amount_total = session.amount_total || (session.display_items && session.display_items[0] && session.display_items[0].amount) || null;
      // atualizar payments table
      try {
        await supabase.from('payments').update({ status: 'completed', stripe_payment_intent_id: session.payment_intent }).eq('stripe_checkout_session_id', session.id);
      } catch (e) { console.warn('Could not update payments for session:', e && e.message); }
      console.log('Checkout completed for professional', professional_id, 'amount', amount_total, 'registration=', isRegistration);
      // if this was a registration payment, mark the user as onboarded/confirmed
      if (isRegistration && professional_id) {
        try {
          await supabase.from('user').update({ payment_onboarded: true }).eq('id', professional_id);
        } catch (e) { console.warn('Could not mark user as payment_onboarded:', e && e.message); }
      }

      // Se for pagamento de contrato, atualizar status final do contrato
      if (contractId) {
        try {
          await supabase
            .from('contracts')
            .update({ status: 'aprovado', updated_at: new Date().toISOString() })
            .eq('id', contractId);
        } catch (e) {
          console.warn('Could not update contract status after payment:', e && e.message);
        }
      }
    }

    if (event.type === 'account.updated') {
      const acct = event.data.object;
      try {
        // find user by payment_account_id
        const { data: users } = await supabase.from('user').select('id').eq('payment_account_id', acct.id);
        if (users && users.length > 0) {
          const onboarded = acct.charges_enabled === true && acct.payouts_enabled === true;
          await supabase.from('user').update({ payment_onboarded: onboarded, payout_info: acct }).eq('id', users[0].id);
        }
      } catch (e) { console.warn('Error handling account.updated webhook:', e && e.message); }
    }

    return res.json({ received: true });
  } catch (err) {
    console.error('Webhook handler error:', err && err.message);
    return res.status(500).json({ error: 'Webhook processing error' });
  }
});

// Endpoint para criar contrato
app.post('/contracts', async (req, res) => {
  try {
    const { client_id, professional_id, value_cents, currency, details, started_at } = req.body;
    if (!client_id || !professional_id) return res.status(400).json({ error: 'client_id e professional_id são obrigatórios' });

    // obter dados do cliente para popular contact_name/phone
    let clientName = null;
    let clientPhone = null;
    try {
      const { data: client } = await supabase.from('user').select('id, name, phone, email, profile').eq('id', client_id).single();
      if (client) {
        clientName = client.name || (client.profile && client.profile.name) || null;
        clientPhone = client.phone || (client.profile && (client.profile.telefone || client.profile.phone)) || null;
      }
    } catch (e) { console.warn('Could not fetch client info for contract:', e && e.message); }

    const requestAddress = req.body.address || null;
    const attachments = (req.body.attachments && Array.isArray(req.body.attachments)) ? req.body.attachments : [];
    const photos = (req.body.photos && Array.isArray(req.body.photos)) ? req.body.photos : [];
    const contact_name = req.body.contact_name || clientName || null;
    const contact_phone = req.body.contact_phone || clientPhone || null;
    const metadata = req.body.metadata || {};

    const row = {
      client_id,
      professional_id,
      value_cents: value_cents ? parseInt(value_cents, 10) : null,
      currency: currency || 'brl',
      details: details || null,
      started_at: started_at || null,
      status: 'pending',
      progress: {
        attachments: attachments,
        photos: photos,
        address: requestAddress
      },
      request_address: requestAddress,
      attachments: attachments,
      photos: photos,
      contact_name: contact_name,
      contact_phone: contact_phone,
      metadata: metadata,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    const { data, error } = await supabase.from('contracts').insert([row]).select().single();
    if (error) {
      console.error('Supabase insert error (/contracts):', error);
      return res.status(500).json({ error: error.message || 'Erro ao criar contrato' });
    }

    // tentar enviar email ao profissional
    try {
      const { data: prof } = await supabase.from('user').select('id, name, email, profile').eq('id', professional_id).single();
      if (prof && prof.email) {
        const contractForEmail = Object.assign({}, data, {
          client_name: contact_name,
          contact_phone: contact_phone,
          request_address: requestAddress,
          attachments: attachments,
          details: details
        });
        const sent = await sendContractEmail(prof.email, prof.name || (prof.profile && prof.profile.name) || prof.email, contractForEmail, prof);
        if (!sent) console.warn('Email não enviado para o profissional', prof.email);
      } else {
        console.warn('Profissional sem email, não foi possível enviar notificação');
      }
    } catch (e) { console.warn('Erro ao tentar enviar email de notificação ao profissional:', e && e.message); }

    return res.json({ success: true, contract: data });
  } catch (err) {
    console.error('/contracts handler error:', err);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// Endpoint para criar requisição de serviço
app.post('/service-requests', async (req, res) => {
  try {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return res.status(500).json({ error: 'SUPABASE_SERVICE_ROLE_KEY não está configurada no backend. Para RLS ativo, use a service role key.' });
    }
    const { client_id, service_name, description, started_at, address, tamanho_imovel_m2, tipo_imovel, matricula_imovel, iptu_numero, area_terreno, area_construida } = req.body;
    if (!client_id || !service_name) return res.status(400).json({ error: 'client_id e service_name são obrigatórios' });

    const row = {
      client_id,
      professional_id: null,
      service_name,
      description: description || service_name,
      started_at: started_at || null,
      address: address || null,
      tamanho_imovel_m2: tamanho_imovel_m2 || null,
      tipo_imovel: tipo_imovel || null,
      matricula_imovel: matricula_imovel || null,
      iptu_numero: iptu_numero || null,
      area_terreno: area_terreno || null,
      area_construida: area_construida || null,
      status: 'Aberta',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    const { data, error } = await supabase.from('service_requests').insert([row]).select().single();
    if (error) {
      console.error('Supabase insert error (/service-requests):', error);
      return res.status(500).json({ error: error.message || 'Erro ao criar requisição de serviço' });
    }

    return res.json({ success: true, request: data });
  } catch (err) {
    console.error('/service-requests handler error:', err);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// Endpoint para listar solicitações de serviço de um profissional (apenas o próprio profissional pode acessar)
app.get('/service-requests/professional', async (req, res) => {
  try {
    const professional_id = req.query.professional_id;
    const caller = req.header('X-User-Id') || req.query.user_id || null;
    if (!professional_id) return res.status(400).json({ error: 'professional_id é obrigatório' });
    if (!caller) return res.status(401).json({ error: 'X-User-Id header ou user_id query param obrigatório' });
    if (String(caller) !== String(professional_id)) return res.status(403).json({ error: 'Acesso negado: somente o profissional pode ver suas solicitações' });

    const { data, error } = await supabase.from('service_requests').select('*').eq('professional_id', professional_id).order('created_at', { ascending: false });
    if (error) {
      console.error('/service-requests/professional supabase error:', error);
      return res.status(500).json({ error: error.message || 'Erro ao consultar solicitações' });
    }
    return res.json({ success: true, count: (data && data.length) || 0, requests: data || [] });
  } catch (err) {
    console.error('/service-requests/professional handler error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// Endpoint para listar solicitações disponíveis para profissionais (não atribuídas)
app.get('/service-requests/available', async (req, res) => {
  try {
    const caller = req.header('X-User-Id') || req.query.user_id || null;
    if (!caller) return res.status(401).json({ error: 'X-User-Id header ou user_id query param obrigatório' });

    // permitir que o profissional veja solicitações não atribuídas (disponíveis)
    // e, se informar seu próprio id via query param, também as atribuídas a ele
    const professional_id = req.query.professional_id || null;

    // Status que não consideramos "aberto"
    const closedStatuses = '(Concluída,Concluida,concluida,completed,Cancelada,cancelada,cancelled,canceled)';

    let query = supabase.from('service_requests').select('*').not('status', 'in', closedStatuses).order('created_at', { ascending: false });

    if (professional_id && String(professional_id) === String(caller)) {
      // incluir registros sem profissional atribuído OU atribuídos ao próprio profissional
      query = query.or(`professional_id.is.null,professional_id.eq.${professional_id}`);
    } else {
      // somente solicitações não atribuídas
      query = query.is('professional_id', null);
    }

    const { data, error } = await query;

    if (error) {
      console.error('/service-requests/available supabase error:', error);
      return res.status(500).json({ error: error.message || 'Erro ao consultar solicitações disponíveis' });
    }
    return res.json({ success: true, count: (data && data.length) || 0, requests: data || [] });
  } catch (err) {
    console.error('/service-requests/available handler error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// (A implementação antiga do endpoint de claim foi removida. A versão atualizada
// grava respostas em `professional_responses` e atualiza o status do pedido para
// "Em análise" quando aplicável. Veja a rota acima mais cedo no arquivo.)

// Endpoint para listar solicitações de serviço de um cliente (apenas o próprio cliente pode acessar)
app.get('/service-requests/client', async (req, res) => {
  try {
    const client_id = req.query.client_id;
    const caller = req.header('X-User-Id') || req.query.user_id || null;
    if (!client_id) return res.status(400).json({ error: 'client_id é obrigatório' });
    if (!caller) return res.status(401).json({ error: 'X-User-Id header ou user_id query param obrigatório' });
    if (String(caller) !== String(client_id)) return res.status(403).json({ error: 'Acesso negado: somente o cliente pode ver suas solicitações' });

    const { data, error } = await supabase.from('service_requests').select('*').eq('client_id', client_id).order('created_at', { ascending: false });
    if (error) {
      console.error('/service-requests/client supabase error:', error);
      return res.status(500).json({ error: error.message || 'Erro ao consultar solicitações' });
    }
    return res.json({ success: true, count: (data && data.length) || 0, requests: data || [] });
  } catch (err) {
    console.error('/service-requests/client handler error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// Endpoint para listar anúncios de imóveis
app.get('/property-listings', async (req, res) => {
  try {
    const admin = isAdminAuthenticated(req);
    const caller = req.header('X-User-Id') || req.query.user_id || null;
    let query = supabase.from('property_listings').select('*').order('created_at', { ascending: false });
    if (!admin) {
      if (caller) {
        query = query.or(`status.eq.ativo,user_id.eq.${caller}`);
      } else {
        query = query.eq('status', 'ativo');
      }
    }
    const { data, error } = await query;
    if (error) {
      console.error('/property-listings supabase error:', error);
      return res.status(500).json({ error: error.message || 'Erro ao consultar anúncios' });
    }
    return res.json({ success: true, count: (data && data.length) || 0, listings: data || [] });
  } catch (err) {
    console.error('/property-listings handler error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

function parsePhotosInput(field) {
  if (!field) return [];
  if (Array.isArray(field)) return field.filter(Boolean);
  if (typeof field === 'string') {
    try {
      const parsed = JSON.parse(field);
      if (Array.isArray(parsed)) return parsed.filter(Boolean);
    } catch (_err) {
      // fallback to single string value
    }
    return field ? [field] : [];
  }
  return [];
}

async function findValidStorageBucket() {
  const preferredBucket = process.env.SUPABASE_STORAGE_BUCKET || 'contracts';
  const bucketsToTry = Array.from(new Set([preferredBucket, 'contracts', 'uploads']));
  for (const bucketName of bucketsToTry) {
    if (!bucketName) continue;
    try {
      const { data, error } = await supabase.storage.from(bucketName).list('', { limit: 1 });
      if (!error) {
        return bucketName;
      }
      if (error && error.statusCode !== 404 && error.statusCode !== '404') {
        console.warn(`Ao verificar bucket ${bucketName}:`, error);
      }
    } catch (err) {
      console.warn(`Erro ao verificar bucket ${bucketName}:`, err && err.message);
    }
  }
  return null;
}

// Endpoint para criar anúncio de imóvel com fotos
app.post('/property-listings', upload.fields([{ name: 'photos', maxCount: 6 }]), async (req, res) => {
  try {
    const caller = req.header('X-User-Id') || req.body.user_id || null;
    if (!caller) return res.status(401).json({ error: 'X-User-Id header obrigatório' });

    const userId = String(caller);
    const { data: user, error: userErr } = await supabase.from('user').select('id,name,email,phone').eq('id', userId).single();
    if (userErr || !user) {
      console.error('/property-listings user fetch error:', userErr);
      return res.status(400).json({ error: 'Usuário não encontrado' });
    }

    const {
      title,
      type,
      category,
      price,
      description,
      cep,
      street,
      number,
      neighborhood,
      city,
      state,
      area,
      rooms,
      bathrooms,
      contact
    } = req.body;

    if (!title || !type || !category || !price || !contact) {
      return res.status(400).json({ error: 'Título, tipo, categoria, preço e contato são obrigatórios' });
    }

    const photoUrls = [];
    const incomingPhotos = (req.files && Array.isArray(req.files.photos)) ? req.files.photos : [];
    if (incomingPhotos.length) {
      const bucket = await findValidStorageBucket();
      console.log('/property-listings upload debug:', incomingPhotos.length, 'photo files received, preferred bucket:', process.env.SUPABASE_STORAGE_BUCKET || 'contracts', 'resolved bucket:', bucket);
      if (!bucket) {
        console.warn('/property-listings storage bucket not found for photo upload. Received', incomingPhotos.length, 'files.');
      } else {
        for (const file of incomingPhotos) {
          const extension = (file.mimetype || '').split('/').pop() || 'bin';
          const filename = `property_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${extension}`;
          const { data: uploadData, error: uploadError } = await supabase.storage.from(bucket).upload(filename, file.buffer, { contentType: file.mimetype });
          if (uploadError) {
            console.error('/property-listings upload error:', uploadError);
            return res.status(500).json({ error: `Erro ao enviar fotos (bucket: ${bucket})` });
          }
          const { data: publicUrlData, error: publicUrlError } = supabase.storage.from(bucket).getPublicUrl(filename);
          if (publicUrlError) {
            console.error('/property-listings publicUrl error:', publicUrlError);
            return res.status(500).json({ error: 'Erro ao gerar URL da foto' });
          }
          photoUrls.push(publicUrlData.publicUrl);
        }
      }
    } else if (req.body.photos) {
      const fallbackPhotos = parsePhotosInput(req.body.photos);
      if (fallbackPhotos.length) photoUrls.push(...fallbackPhotos);
    }

    const row = {
      title: title || '',
      type: type || '',
      category: category || '',
      price: price ? parseFloat(price) : null,
      description: description || null,
      cep: cep || null,
      street: street || null,
      number: number || null,
      neighborhood: neighborhood || null,
      city: city || null,
      state: state || null,
      area: area ? parseFloat(area) : null,
      rooms: rooms ? parseInt(rooms, 10) : null,
      bathrooms: bathrooms ? parseInt(bathrooms, 10) : null,
      contact: contact || null,
      photos: photoUrls.length ? photoUrls : null,
      photo1: photoUrls[0] || null,
      photo2: photoUrls[1] || null,
      photo3: photoUrls[2] || null,
      photo4: photoUrls[3] || null,
      photo5: photoUrls[4] || null,
      photo6: photoUrls[5] || null,
      user_id: user.id,
      advertiser_name: user.name || null,
      advertiser_email: user.email || null,
      advertiser_phone: user.phone || null,
      status: 'em analise',
      closure_reason: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    const { data, error } = await supabase.from('property_listings').insert([row]).select().single();
    if (error) {
      console.error('/property-listings insert error:', error);
      return res.status(500).json({ error: error.message || 'Erro ao salvar anúncio' });
    }

    return res.json({ success: true, listing: data });
  } catch (err) {
    console.error('/property-listings handler error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

app.post('/property-listings/:id/close', async (req, res) => {
  try {
    const listingId = req.params.id;
    const caller = req.header('X-User-Id') || req.body.user_id || null;
    const reason = (req.body.reason || '').trim();
    if (!caller) return res.status(401).json({ error: 'X-User-Id header obrigatório' });
    if (!reason) return res.status(400).json({ error: 'Motivo do encerramento é obrigatório' });

    const { data: listing, error: fetchError } = await supabase.from('property_listings').select('id,user_id,status').eq('id', listingId).single();
    if (fetchError || !listing) {
      return res.status(404).json({ error: 'Anúncio não encontrado' });
    }
    if (String(listing.user_id) !== String(caller)) {
      return res.status(403).json({ error: 'Apenas o anunciante pode encerrar este anúncio' });
    }

    const { data: updatedListing, error: updateError } = await supabase.from('property_listings').update({
      status: 'encerrado',
      closure_reason: reason,
      updated_at: new Date().toISOString()
    }).eq('id', listingId).select().single();

    if (updateError) {
      console.error('/property-listings/:id/close update error:', updateError);
      return res.status(500).json({ error: updateError.message || 'Erro ao encerrar anúncio' });
    }

    return res.json({ success: true, listing: updatedListing });
  } catch (err) {
    console.error('/property-listings/:id/close handler error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

app.post('/property-listings/:id/status', async (req, res) => {
  try {
    if (!isAdminAuthenticated(req)) return res.status(401).json({ error: 'Token de administrador inválido ou expirado.' });
    const listingId = req.params.id;
    const status = (req.body.status || '').trim().toLowerCase();
    if (!status) return res.status(400).json({ error: 'Status é obrigatório' });
    const validStatuses = ['em analise', 'ativo', 'encerrado', 'rejeitado'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: `Status inválido. Valores válidos: ${validStatuses.join(', ')}` });
    }

    const updateData = { status, updated_at: new Date().toISOString() };
    if (req.body.closure_reason) {
      updateData.closure_reason = String(req.body.closure_reason).trim();
    }

    const { data: updatedListing, error: updateError } = await supabase.from('property_listings').update(updateData).eq('id', listingId).select().single();
    if (updateError) {
      console.error('/property-listings/:id/status update error:', updateError);
      return res.status(500).json({ error: updateError.message || 'Erro ao atualizar status do anúncio' });
    }

    return res.json({ success: true, listing: updatedListing });
  } catch (err) {
    console.error('/property-listings/:id/status handler error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// Endpoint para listar contratos de um profissional (apenas o próprio profissional pode acessar)
app.get('/contracts/professional', async (req, res) => {
  try {
    const professional_id = req.query.professional_id;
    const caller = req.header('X-User-Id') || req.query.user_id || null;
    if (!professional_id) return res.status(400).json({ error: 'professional_id é obrigatório' });
    if (!caller) return res.status(401).json({ error: 'X-User-Id header ou user_id query param obrigatório' });
    if (String(caller) !== String(professional_id)) return res.status(403).json({ error: 'Acesso negado: somente o profissional pode ver suas solicitações' });

    const { data, error } = await supabase.from('contracts').select('*').eq('professional_id', professional_id).order('created_at', { ascending: false });
    if (error) {
      console.error('/contracts/professional supabase error:', error);
      return res.status(500).json({ error: error.message || 'Erro ao consultar contratos' });
    }
    return res.json({ success: true, count: (data && data.length) || 0, contracts: data || [] });
  } catch (err) {
    console.error('/contracts/professional handler error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// Endpoint para profissional responder a uma solicitação (observação, proposta de valor, ação)
app.post('/contracts/:id/respond', async (req, res) => {
  try {
    const contractId = req.params.id;
    const caller = req.header('X-User-Id') || req.body.user_id || null;
    if (!caller) return res.status(401).json({ error: 'X-User-Id header ou user_id obrigatório' });

    const { data: contract, error: cErr } = await supabase.from('contracts').select('*').eq('id', contractId).single();
    if (cErr) {
      console.error('/contracts/:id/respond fetch contract error:', cErr);
      return res.status(500).json({ error: 'Erro ao buscar contrato' });
    }
    if (!contract) return res.status(404).json({ error: 'Contrato não encontrado' });

    if (String(contract.professional_id) !== String(caller)) return res.status(403).json({ error: 'Acesso negado: somente o profissional responsável pode responder' });

    const { action, note, value_cents } = req.body || {};
    if (!action) return res.status(400).json({ error: 'action é obrigatório (approve|request_info|reject)' });

    // Normalize action -> new status
    let newStatus = contract.status || null;
    const act = String(action).toLowerCase();
    if (act === 'approve' || act === 'aprovar' || act === 'aprovar_proposta') {
      newStatus = 'pendente_aprovacao_cliente';
    } else if (act === 'request_info' || act === 'request_more_info' || act === 'requisitar_info') {
      newStatus = 'pendente_aprovacao_cliente';
    } else if (act === 'reject' || act === 'recusar' || act === 'recusar_requisicao') {
      newStatus = 'recusado';
    } else {
      // unknown actions leave status unchanged
      newStatus = contract.status;
    }

    // insert observation row
    const obsRow = {
      contract_id: contractId,
      author_id: caller,
      note: note || (act === 'approve' ? 'Proposta enviada' : (act === 'request_info' ? 'Solicitado mais informações' : (act === 'reject' ? 'Solicitação recusada' : ''))),
      meta: { action: act, proposed_value_cents: value_cents || null },
      created_at: new Date().toISOString()
    };
    const { data: obsData, error: obsErr } = await supabase.from('contract_observations').insert([obsRow]).select().single();
    if (obsErr) console.warn('Could not insert contract observation:', obsErr && obsErr.message);

    // update contract: set value_cents (proposal) and status, updated_at
    const update = { updated_at: new Date().toISOString() };
    if (typeof value_cents !== 'undefined' && value_cents !== null) update.value_cents = parseInt(value_cents, 10);
    if (newStatus) update.status = newStatus;

    const { data: updatedContract, error: upErr } = await supabase.from('contracts').update(update).eq('id', contractId).select().single();
    if (upErr) {
      console.error('/contracts/:id/respond update contract error:', upErr);
      return res.status(500).json({ error: 'Erro ao atualizar contrato' });
    }

    return res.json({ success: true, contract: updatedContract, observation: obsData || null });
  } catch (err) {
    console.error('/contracts/:id/respond handler error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// Endpoint para o CLIENTE responder a uma proposta
app.post('/contracts/:id/client-respond', upload.fields([
    { name: 'photos', maxCount: 10 },
    { name: 'attachments', maxCount: 10 }
]), async (req, res) => {
    const { id } = req.params;
    const { action, note } = req.body;
    const act = String(action || '').trim().toLowerCase();
    const userId = req.headers['x-user-id'];

    if (!userId) return res.status(401).json({ error: 'Usuário não autenticado' });

    try {
        // Verificar se o contrato pertence a este cliente
        const { data: contract, error: fetchError } = await supabase
            .from('contracts')
          .select('id, client_id, professional_id, status')
            .eq('id', id)
            .single();

        if (fetchError || !contract) {
            return res.status(404).json({ error: 'Contrato não encontrado.' });
        }

        if (String(contract.client_id) !== String(userId)) {
            return res.status(403).json({ error: 'Você não tem permissão para responder a este contrato.' });
        }

        const status = String(contract.status || '').toLowerCase();
        const allowedPending = ['pending_approval','pendente_aprovacao_cliente','pending_approval_client','aguardando_aprovacao_cliente'];
        const isCancelAction = (act === 'cancel' || act === 'cancelar' || act === 'cancel_request' || act === 'cancelar_solicitacao');
        if (!isCancelAction && !allowedPending.includes(status)) {
            return res.status(400).json({ error: `Ação não permitida para o status atual do contrato ('${contract.status}').` });
        }

        let newStatus = '';
        const updateData = {};

        // Mapear ação para novo status e inserir observação com ação+nota
        if (act === 'approve' || act === 'aprove' || act === 'aprovar') {
            newStatus = 'aprovado'; // Cliente aprovou
            const noteText = note ? (`Aprovado pelo cliente: ${note}`) : 'Aprovado pelo cliente';
            const { error: noteError } = await supabase
                .from('contract_observations')
                .insert({ contract_id: id, author_id: userId, note: noteText });
            if (noteError) throw noteError;
        } else if (act === 'request_info' || act === 'request-more-info' || act === 'request_more_info' || act === 'requisitar_info' || act === 'requisitar_informacoes') {
            newStatus = 'request_info'; // Cliente pedindo mais informações
            if (!note) return res.status(400).json({ error: 'É necessário fornecer uma observação ao requisitar mais informações.' });
            const noteText = `Cliente requisitou mais informações: ${note}`;
            const { error: noteError } = await supabase
                .from('contract_observations')
                .insert({ contract_id: id, author_id: userId, note: noteText });
            if (noteError) throw noteError;
        } else if (act === 'reject' || act === 'recusar' || act === 'recuse' || act === 'reject_proposal' || act === 'recusar_proposta') {
            newStatus = 'recusado';
            const noteText = note ? (`Recusado pelo cliente: ${note}`) : 'Recusado pelo cliente';
            const { error: noteError } = await supabase
                .from('contract_observations')
                .insert({ contract_id: id, author_id: userId, note: noteText });
            if (noteError) throw noteError;
        } else if (act === 'cancel' || act === 'cancelar' || act === 'cancel_request' || act === 'cancelar_solicitacao') {
            newStatus = 'cancelado';
            const noteText = note ? (`Cancelado pelo cliente: ${note}`) : 'Cancelado pelo cliente';
            const { error: noteError } = await supabase
                .from('contract_observations')
                .insert({ contract_id: id, author_id: userId, note: noteText });
            if (noteError) throw noteError;
        } else {
            return res.status(400).json({ error: 'Ação inválida' });
        }

        // Processar uploads de fotos e anexos
        let photoUrls = [];
        let attachmentUrls = [];

        // Upload de fotos para coluna 'photo'
        if (req.files && req.files.photos) {
            for (const file of req.files.photos) {
                const filename = `contract_${id}_photo_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${file.mimetype.split('/')[1] || 'bin'}`;
                const { data, error } = await supabase.storage
                    .from('contracts')
                    .upload(filename, file.buffer, { contentType: file.mimetype });
                if (error) {
                    console.error('Erro ao fazer upload de foto:', error);
                    throw new Error(`Erro ao fazer upload de foto: ${error.message}`);
                }
                const { data: publicUrl } = supabase.storage
                    .from('contracts')
                    .getPublicUrl(filename);
                photoUrls.push(publicUrl.publicUrl);
            }
        }

        // Upload de anexos para coluna 'attachments'
        if (req.files && req.files.attachments) {
            for (const file of req.files.attachments) {
                const filename = `contract_${id}_attachment_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${file.mimetype.split('/')[1] || 'bin'}`;
                const { data, error } = await supabase.storage
                    .from('contracts')
                    .upload(filename, file.buffer, { contentType: file.mimetype });
                if (error) {
                    console.error('Erro ao fazer upload de anexo:', error);
                    throw new Error(`Erro ao fazer upload de anexo: ${error.message}`);
                }
                const { data: publicUrl } = supabase.storage
                    .from('contracts')
                    .getPublicUrl(filename);
                attachmentUrls.push(publicUrl.publicUrl);
            }
        }

        // Atualizar contrato com URLs dos arquivos (se houver)
        if (photoUrls.length > 0) {
            updateData.photo = JSON.stringify(photoUrls);
        }
        if (attachmentUrls.length > 0) {
            updateData.attachments = JSON.stringify(attachmentUrls);
        }

        updateData.status = newStatus;
        const { error: updateError } = await supabase
            .from('contracts')
            .update(updateData)
            .eq('id', id);

        if (updateError) throw updateError;

        // Notificar profissional por email quando o cliente aprovar, recusar
        // ou requisitar mais informações (incluindo observação no corpo)
        if (newStatus === 'recusado' || newStatus === 'request_info' || newStatus === 'aprovado') {
          try {
            const { data: prof } = await supabase
              .from('user')
              .select('id, name, email, profile')
              .eq('id', contract.professional_id)
              .single();

            if (prof && prof.email) {
              const { data: client } = await supabase
                .from('user')
                .select('id, name, profile')
                .eq('id', userId)
                .single();

              const clientName = (client && (client.name || (client.profile && client.profile.name))) || 'Cliente';
              const profName = prof.name || (prof.profile && prof.profile.name) || prof.email;
              const isReject = (newStatus === 'recusado');
              const isRequestInfo = (newStatus === 'request_info');
              const isApproved = (newStatus === 'aprovado');
              const subject = isReject
                ? `Proposta recusada pelo cliente (${id})`
                : (isRequestInfo
                  ? `Cliente requisitou mais informações (${id})`
                  : `Proposta aprovada pelo cliente (${id})`);
              const intro = isReject
                ? 'O cliente recusou a proposta desta solicitação.'
                : (isRequestInfo
                  ? 'O cliente requisitou mais informações para esta solicitação.'
                  : 'O cliente aprovou a proposta desta solicitação.');

              const sent = await sendClientDecisionEmailToProfessional(prof.email, profName, {
                subject,
                intro,
                contractId: id,
                clientName,
                status: newStatus,
                note: String(note || '').trim()
              });
              if (!sent) console.warn('Email de atualização do cliente não enviado para o profissional', prof.email);
            } else {
              console.warn('Profissional sem email, não foi possível enviar notificação de atualização');
            }
          } catch (e) {
            console.warn('Erro ao enviar email de atualização para profissional:', e && e.message);
          }
        }

        res.json({ success: true, message: 'Resposta do cliente registrada com sucesso.' });

    } catch (error) {
        console.error('Erro na resposta do cliente:', error);
        res.status(500).json({ error: error.message || 'Erro interno do servidor' });
    }
});

// Endpoint para listar contratos de um cliente (apenas o próprio cliente pode acessar)
app.get('/contracts/client', async (req, res) => {
  try {
    const client_id = req.query.client_id;
    const caller = req.header('X-User-Id') || req.query.user_id || null;
    if (!client_id) return res.status(400).json({ error: 'client_id é obrigatório' });
    if (!caller) return res.status(401).json({ error: 'X-User-Id header ou user_id query param obrigatório' });
    if (String(caller) !== String(client_id)) return res.status(403).json({ error: 'Acesso negado: somente o cliente pode ver suas solicitações' });

    const { data, error } = await supabase.from('contracts').select('*').eq('client_id', client_id).order('created_at', { ascending: false });
    if (error) {
      console.error('/contracts/client supabase error:', error);
      return res.status(500).json({ error: error.message || 'Erro ao consultar contratos' });
    }
    return res.json({ success: true, count: (data && data.length) || 0, contracts: data || [] });
  } catch (err) {
    console.error('/contracts/client handler error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// DEBUG: retornar contratos por client_id ou professional_id sem checagem (apenas para desenvolvimento)
app.get('/debug/contracts', async (req, res) => {
  try {
    const client_id = req.query.client_id || null;
    const professional_id = req.query.professional_id || null;
    if (!client_id && !professional_id) return res.status(400).json({ error: 'client_id ou professional_id é obrigatório' });
    let q = supabase.from('contracts').select('*').order('created_at', { ascending: false });
    if (client_id) q = q.eq('client_id', client_id);
    if (professional_id) q = q.eq('professional_id', professional_id);
    const { data, error } = await q;
    if (error) {
      console.error('/debug/contracts supabase error:', error);
      return res.status(500).json({ error: error.message || 'Erro ao consultar contratos' });
    }
    return res.json({ success: true, count: (data && data.length) || 0, contracts: data || [] });
  } catch (err) {
    console.error('/debug/contracts handler error:', err && err.message);
    return res.status(500).json({ error: 'Erro interno no servidor' });
  }
});
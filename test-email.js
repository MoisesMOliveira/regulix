import 'dotenv/config';

(async () => {
  try {
    const nm = await import('nodemailer');
    const nodemailer = nm && nm.default ? nm.default : nm;
    const host = process.env.SMTP_HOST;
    const port = parseInt(process.env.SMTP_PORT || '587', 10);
    const secure = (process.env.SMTP_SECURE === 'true');
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;
    const from = process.env.EMAIL_FROM || user;
    const to = process.env.TEST_EMAIL_TO || user;

    if (!host || !user || !pass) {
      console.error('Faltando variáveis SMTP. Verifique SMTP_HOST, SMTP_USER e SMTP_PASS no .env');
      process.exit(2);
    }

    console.log('Usando SMTP:', host, 'port', port, 'secure', secure);

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass }
    });

    console.log('Verificando conexão com SMTP (transporter.verify)...');
    await transporter.verify();
    console.log('Verificação OK. Tentando enviar e-mail de teste para', to);

    const info = await transporter.sendMail({
      from,
      to,
      subject: 'TESTE REGULIX - verificação SMTP',
      text: 'Este é um e-mail de teste enviado por test-email.js'
    });

    console.log('sendMail ok. Response:', info);
    process.exit(0);
  } catch (err) {
    console.error('Erro no teste de SMTP:', err && err.message);
    if (err && err.response) console.error('Resposta do servidor SMTP:', err.response);
    console.error(err && err.stack);
    process.exit(1);
  }
})();

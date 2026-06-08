Como rodar a migration `migrations/001_create_users.sql`

Opção A — Supabase SQL Editor (mais simples)
1. Abra o painel do seu projeto Supabase.
2. Acesse "SQL Editor" → "New query".
3. Abra `migrations/001_create_users.sql` no seu editor local, copie o conteúdo e cole no SQL Editor.
4. Execute a query.

Opção B — via `psql` (linha de comando)
1. Defina a variável de ambiente `DATABASE_URL` com a string de conexão do seu banco (pegue em Supabase → Settings → Database → Connection string).

PowerShell example:

```powershell
$Env:DATABASE_URL = 'postgresql://postgres:PLAIN_PASSWORD@db_host:5432/postgres'
psql $Env:DATABASE_URL -f migrations/001_create_users.sql
```

(Caso `psql` não esteja instalado, instale o cliente PostgreSQL ou use o Supabase SQL Editor.)

Opção C — usando Supabase CLI (fluxo de migrations)
1. Instale e configurar Supabase CLI: https://supabase.com/docs/guides/cli
2. Conecte ao banco remoto com `supabase db remote set <CONN_STRING>` (veja docs).
3. Aplique a migration com o comando de migrations do CLI conforme sua configuração.

Notas importantes
- O arquivo cria a tabela `public.users`. Se preferir `user` (nome singular), substitua `public.users` por `public.user` no SQL antes de executar.
- A migration cria extensões `uuid-ossp` e `pgcrypto` (necessárias para UUIDs e para `crypt()` usado no exemplo).
- Não execute em produção sem revisar os campos e constraints.

Se quiser, eu posso gerar um script PowerShell `run_migration.ps1` que pede `DATABASE_URL` e executa `psql` automaticamente. Deseja que eu crie esse script?
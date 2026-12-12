# Lemonê — Gestão de Encomendas

Aplicação responsiva de pedidos compartilhados, produção e pagamentos. Front-end React/TypeScript, PostgreSQL no Neon, API serverless no Vercel e autenticação do Clerk. O navegador nunca recebe a senha do banco: as consultas ao Neon são feitas pelas funções da pasta `api/`, que validam a sessão Clerk e autorizam somente os dois IDs cadastrados no servidor.

## Arquitetura e serviços

- **Neon:** banco PostgreSQL e carga inicial.
- **Clerk:** login das duas pessoas.
- **Vercel:** hospedagem do front-end e API privada.
- **Sincronização:** consulta automática ao servidor a cada 10 segundos enquanto a aba estiver aberta.

Neon não usa Supabase Auth nem Supabase Realtime. A sincronização é periódica; uma alteração feita por uma pessoa aparece para a outra na próxima atualização.

## Criar o banco no Neon

1. Acesse [neon.com](https://neon.com/) e crie uma conta ou entre.
2. No painel, clique em **New project**. Dê um nome como `lemone-encomendas`, escolha uma região próxima do servidor Vercel (a região `iad1` do Vercel combina com `aws-us-east-1` do Neon) e crie o projeto.
3. Abra o **SQL Editor** do projeto. Abra `db/migrations/20261212000000_initial_setup.sql` deste repositório, copie o arquivo todo, cole no SQL Editor e execute. O script cria perfis, encomendas, produtos, pagamentos, índices e a função transacional de gravação; também importa as 14 encomendas iniciais e seus 19 itens. Pode ser executado novamente sem duplicar os pedidos.
4. No Neon, abra **Connect** e copie a connection string PostgreSQL. Ela tem formato semelhante a:

   ```text
   postgresql://usuario:senha@ep-exemplo-pooler.region.aws.neon.tech/neondb?sslmode=require
   ```

   Guarde-a como segredo. O hostname `-pooler` é indicado para funções serverless. Nunca coloque essa string em código do navegador nem em variável com prefixo `VITE_`.
5. Para conferir que a migração rodou, execute no SQL Editor:

   ```sql
   select count(*) as encomendas from public.orders;
   select count(*) as produtos from public.order_items;
   ```

   Resultado inicial: 14 encomendas e 19 itens.

Documentação oficial: [criar projeto no Neon](https://neon.com/docs/manage/projects) e [conectar pela Vercel](https://neon.com/docs/guides/vercel-overview).

## Criar o login do Clerk

1. Acesse [dashboard.clerk.com](https://dashboard.clerk.com/) e crie uma aplicação para Lemonê.
2. Ative login por e-mail e senha em **Configure → User & authentication**. Para este sistema, desative o cadastro público/self sign-up.
3. No painel de usuários do Clerk, crie as duas contas autorizadas. Anote o **User ID** de cada uma (`user_...`).
4. Copie a chave **Publishable key** e a chave **Secret key** da aplicação. Para publicação, use as chaves de produção; as chaves de desenvolvimento são apenas para o ambiente local.
5. Cadastre o domínio Vercel da aplicação como domínio/origin autorizado no Clerk, se o painel solicitar. Depois de criar um domínio personalizado, cadastre-o também.

O servidor confere o token assinado do Clerk e compara o User ID com a lista permitida em `CLERK_ALLOWED_USER_IDS`. Mesmo que outra pessoa consiga criar uma conta no Clerk, ela não acessa os pedidos sem estar explicitamente nessa lista.

Documentação oficial: [Clerk com React](https://clerk.com/docs/react/getting-started/quickstart) e [`verifyToken` no servidor](https://clerk.com/docs/reference/backend/verify-token).

## Publicar no GitHub

No PowerShell, dentro da pasta deste projeto:

```powershell
cd C:\Users\patri\.copilot\chats\Lemone
git init -b main
git add .
git status
git commit -m "Initial Lemonê project"
git remote add origin https://github.com/SEU_USUARIO/lemone-encomendas.git
git push -u origin main
```

Antes disso, crie no GitHub um repositório vazio, sem README, licença ou `.gitignore`, e troque `SEU_USUARIO` pela sua conta. Se `origin` já existir, use `git remote set-url origin https://github.com/SEU_USUARIO/lemone-encomendas.git`.

O `.gitignore` exclui `.env` e `.env.local`; confira `git status` e não faça commit de senhas ou chaves.

## Publicar na Vercel

1. Entre em [vercel.com](https://vercel.com/) com sua conta GitHub, escolha **Add New → Project** e importe o repositório `lemone-encomendas`.
2. Use **Framework: Vite**, **Build Command: `npm run build`**, **Output Directory: `dist`**. A pasta `api/` é publicada como funções Node serverless.
3. Antes do deploy, adicione em **Settings → Environment Variables**:

   | Variável | Valor |
   | --- | --- |
   | `VITE_CLERK_PUBLISHABLE_KEY` | Publishable key do Clerk |
   | `VITE_CLERK_PROXY_URL` | `/__clerk` (proxy do Clerk) |
   | `CLERK_SECRET_KEY` | Secret key do Clerk |
   | `CLERK_ALLOWED_USER_IDS` | Os dois User IDs separados por vírgula |
   | `DATABASE_URL` | Connection string do Neon |

   Marque **Production**, **Preview** e **Development** de acordo com sua necessidade. `CLERK_SECRET_KEY` e `DATABASE_URL` são segredos de servidor: não os renomeie para `VITE_*` e não os inclua no front-end.
4. O proxy `/__clerk/*` é encaminhado pela função serverless do projeto. No Clerk, configure o proxy do domínio de produção para `https://SEU_DOMINIO.vercel.app/__clerk`; depois do deploy, use **Verify proxy** na configuração do domínio.
5. Clique em **Deploy**. Abra o domínio gerado e teste login com as duas contas, criação/edição de encomenda, pagamento e produção. Deixe os dois navegadores abertos para verificar a atualização periódica.
6. Depois de mudar variáveis de ambiente, faça um novo deploy para que elas passem a valer.

Envie atualizações futuras ao GitHub assim:

```powershell
git add .
git commit -m "Descreva a alteração"
git push
```

## Executar localmente

1. Instale as dependências:

   ```powershell
   npm install
   ```

2. Copie `.env.example` para `.env.local` e informe as chaves de desenvolvimento do Clerk, os IDs dos dois usuários e a connection string do Neon:

   ```powershell
   Copy-Item .env.example .env.local
   ```

3. Use o Vercel CLI para servir localmente tanto o front-end quanto as funções `api/`:

   ```powershell
   npx vercel dev
   ```

   No primeiro uso, entre na sua conta Vercel quando solicitado. O app local deve usar um conjunto separado de credenciais de desenvolvimento, mas pode apontar para o mesmo banco Neon se desejado.
4. Valide o build de produção:

   ```powershell
   npm run build
   ```

## Funcionalidades

- Login Clerk com acesso aos pedidos restrito a duas contas autorizadas no servidor.
- API Vercel com validação dos tokens, validação de payload e consultas parametrizadas ao Neon.
- Criação e edição transacionais de encomendas, produtos e pagamentos parciais.
- Dashboard, busca, filtros de pagamento/produção, calendário, produção agrupada, histórico e resumo financeiro.
- Duplicação, cancelamento e exclusão com confirmação.
- Atualizações automáticas a cada 10 segundos enquanto a página está visível.

## Dados iniciais

A carga SQL inclui 14 encomendas em dezembro de 2026 e 19 itens. Não inventa preços, recebimentos, telefones nem nomes não informados. A banoffee paga é identificada no item sem valor inventado; a encomenda de Ana Paula tem pagamento marcado como pago, também sem criar um lançamento de valor fictício. O pedido do Condomínio Mateus fica sinalizado para confirmar a data. Os pedidos de Vizinhas, Tia Claudia e Camillo estão separados por data de entrega.

## Segurança e produção

- O front-end recebe somente a Clerk Publishable key. `DATABASE_URL` e `CLERK_SECRET_KEY` são usados exclusivamente pelas funções da pasta `api/`.
- Os endpoints rejeitam sessões inválidas e User IDs que não estejam em `CLERK_ALLOWED_USER_IDS`.
- O driver Neon utiliza queries parametrizadas; o salvamento de pedido, itens e pagamento parcial é uma única função SQL transacional.
- Nunca compartilhe ou faça commit das chaves do Clerk, da connection string do Neon ou de `.env.local`.
- A sincronização é polling a cada 10 segundos, não uma conexão Realtime instantânea.

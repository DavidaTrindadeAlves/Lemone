# Lemonê — Gestão de Encomendas

Aplicação responsiva de pedidos compartilhados, produção e pagamentos para duas pessoas. Front-end React/TypeScript com Supabase Auth, PostgreSQL, RLS e atualizações em tempo real. Não há dados fictícios: os pedidos iniciais são inseridos no banco pela migração SQL e os valores continuam em branco quando não foram informados.

## Requisitos

- Node.js 20.19+ ou 22.12+
- Projeto Supabase
- Dois usuários criados em **Authentication → Users** no painel Supabase

## 1. Criar e configurar o Supabase

1. Acesse [supabase.com](https://supabase.com/), entre na sua conta e clique em **New project**.
2. Escolha sua organização, dê um nome ao projeto (por exemplo, `lemone-encomendas`), crie uma senha forte para o banco e escolha a região mais próxima de vocês. Guarde a senha em um gerenciador seguro e aguarde o projeto ficar pronto.
3. No painel do projeto, abra **SQL Editor → New query**. Abra o arquivo `supabase/migrations/20261212000000_initial_setup.sql` deste projeto, copie todo o conteúdo, cole no editor e clique em **Run**. O script cria as tabelas, índices, políticas RLS, sincronização Realtime e insere os 14 pedidos iniciais. Pode ser executado novamente sem duplicar os pedidos.
4. Crie as duas contas em **Authentication → Users → Add user → Create new user**. Informe o e-mail e uma senha temporária forte para cada pessoa. Anote o **User UID** de cada conta. O app não oferece cadastro público.
5. Autorize somente esses dois usuários. Em **SQL Editor**, execute o comando abaixo, trocando os dois valores pelos respectivos **User UID**:

   ```sql
   insert into public.workspace_members (user_id)
   values
     ('COLE-AQUI-O-UID-DA-PRIMEIRA-CONTA'),
     ('COLE-AQUI-O-UID-DA-SEGUNDA-CONTA')
   on conflict (user_id) do nothing;
   ```

6. (Opcional) Personalize os nomes dos perfis no mesmo SQL Editor, substituindo os UIDs e e-mails:

   ```sql
   update public.profiles
   set name = case id
     when 'UID-DA-PRIMEIRA-CONTA' then 'Nome da primeira pessoa'
     when 'UID-DA-SEGUNDA-CONTA' then 'Nome da segunda pessoa'
   end
   where id in ('UID-DA-PRIMEIRA-CONTA', 'UID-DA-SEGUNDA-CONTA');
   ```

   Os perfis também são criados automaticamente no primeiro acesso. Se a confirmação de e-mail estiver habilitada, confirme os dois endereços antes de entrar.
7. Em **Project Settings → API**, copie a **Project URL** e a chave pública **anon / publishable**. Você vai cadastrá-las no Vercel. Nunca use a chave `service_role` no navegador.

As políticas RLS conferem associação em `workspace_members` para ler e alterar pedidos, itens e pagamentos. O criador é gravado pelo ID autenticado e não pode ser alterado. O RPC `save_order` salva pedido, itens e pagamento parcial em uma transação. A tabela de membros não pode ser editada pelo cliente autenticado. Nunca coloque a `service_role` key no front-end.

## 2. Enviar somente este projeto ao GitHub

Este diretório está dentro de um workspace que já tem outro repositório Git. Para não enviar outros projetos junto, abra um terminal **neste diretório** (`C:\Users\patri\.copilot\chats\Lemone`) e crie um repositório independente dentro dele.

1. No GitHub, crie um repositório vazio, por exemplo `lemone-encomendas`. Não marque as opções para adicionar README, `.gitignore` ou licença.
2. No PowerShell, execute:

   ```powershell
   cd C:\Users\patri\.copilot\chats\Lemone
   git init -b main
   git add .
   git status
   git commit -m "Initial Lemonê project"
   git remote add origin https://github.com/SEU_USUARIO/lemone-encomendas.git
   git push -u origin main
   ```

   Troque `SEU_USUARIO` pela sua conta do GitHub. Se `origin` já existir, atualize-o com `git remote set-url origin https://github.com/SEU_USUARIO/lemone-encomendas.git`.

O arquivo `.gitignore` exclui `.env` e `.env.local`. Antes do commit, confira `git status` e não envie chaves ou senhas.

## 3. Publicar no Vercel

1. Entre em [vercel.com](https://vercel.com/) usando sua conta GitHub e clique em **Add New → Project**.
2. Importe o repositório `lemone-encomendas`.
3. Nas configurações do projeto, use **Framework Preset: Vite**, **Root Directory: `./`**, **Build Command: `npm run build`** e **Output Directory: `dist`**. O Vercel normalmente detecta esses valores automaticamente.
4. Antes de publicar, abra **Environment Variables** e adicione:

   | Nome | Valor |
   | --- | --- |
   | `VITE_SUPABASE_URL` | Project URL do Supabase |
   | `VITE_SUPABASE_ANON_KEY` | Chave pública anon / publishable do Supabase |

   Selecione os ambientes **Production**, **Preview** e **Development** conforme necessário. Essas são chaves públicas usadas pelo navegador; a segurança dos dados depende das políticas RLS. **Não cadastre `service_role` em nenhuma variável `VITE_*`.**
5. Clique em **Deploy**. Ao terminar, abra o endereço `.vercel.app` e entre com uma das contas criadas no Supabase.
6. Em um segundo navegador ou janela privativa, entre com a outra conta e confira se uma encomenda criada em uma sessão aparece na outra. Teste também edição, registro de pagamento e mudança do status para **Pronto**.

Depois de cada atualização do código, envie as alterações:

```powershell
git add .
git commit -m "Describe the update"
git push
```

O Vercel fará um novo deploy automaticamente. Se alterar variáveis de ambiente, faça um novo deploy para que tenham efeito.

## Executar localmente

```powershell
Copy-Item .env.example .env.local
```

Edite `.env.local` com `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` do painel **Project Settings → API**. Depois:

```powershell
npm install
npm run dev
```

Para validar a versão de produção:

```powershell
npm run build
npm run preview
```

## Funcionalidades

- Login individual pelo Supabase Auth e acesso compartilhado restrito aos dois membros.
- Painel, busca, filtros de pagamento/produção, histórico, calendário e produção agrupada por entrega.
- Criação, edição, duplicação, cancelamento e exclusão confirmada de pedidos com vários itens.
- Pagamentos parciais com data, forma de pagamento e observação; valores ausentes ficam nulos e não são incluídos nos totais.
- Destaque para cliente sem nome, pagamentos sem informação, data pendente/por confirmar e outros detalhes a revisar.
- Atualizações em tempo real de pedidos, itens e pagamentos para as sessões conectadas.
- Layout responsivo com navegação inferior em celulares.

## Carga inicial

Os registros são criados **no PostgreSQL**, não numa lista de demonstração no navegador. A carga inclui 14 encomendas em dezembro de 2026 e 19 itens; não inclui telefone, preços, pagamentos com valor desconhecido ou nomes não fornecidos. A banoffee paga aparece marcada no item, sem valor inventado; a encomenda de Ana Paula aparece como paga, sem total ou recebimento numérico inventado. A data do Condomínio Mateus está marcada para conferência. Os dois produtos de Vizinhas, os pedidos de Tia Claudia e Camillo são encomendas separadas pelas datas originais.

## Testes

Execute `npm run build` para validar TypeScript e o bundle. Para o teste de integração, autentique-se em dois navegadores com as contas autorizadas: crie uma encomenda no primeiro e confirme que aparece no outro; edite-a, registre um pagamento parcial e altere a produção para **Pronto**. A configuração deste repositório não contém credenciais Supabase, então não é possível executar uma sessão real de duas contas sem configurar o projeto.

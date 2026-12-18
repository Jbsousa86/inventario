# Inventário Institucional

Aplicação web responsiva para registrar ambientes, materiais, fotografias e relatórios de inventário. Os dados são armazenados no Supabase.

## Executar localmente

Requisitos: Node.js e npm.

1. Instale as dependências:

   ```sh
   npm install
   ```

2. Na raiz do projeto, crie o arquivo `.env` com as credenciais do projeto Supabase:

   ```env
   VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
   VITE_SUPABASE_ANON_KEY=SUA_CHAVE_PUBLICA
   ```

3. Configure no Supabase as tabelas, políticas e o bucket de fotos conforme `supabase-schema.sql`, e cadastre o usuário administrador.
4. Execute `supabase-deletion-audit.sql` no SQL Editor do Supabase. Ele habilita os perfis `admin` e `operator`, a auditoria e a proteção de arquivamento. Em **Authentication → Users**, crie o login geral e cadastre seu UUID em `profiles` com `role = 'operator'`. Esse perfil pode usar e editar o inventário, mas não arquivar registros nem acessar configurações administrativas ou auditoria.
5. Entre com o perfil `admin` e, em **Configurações**, defina a senha padrão de exclusão.
6. Inicie o servidor:

   ```sh
   npm run dev
   ```

Para validar a versão de produção, use `npm run lint` e `npm run build`.

## Instalar no celular

O site precisa estar publicado em um endereço HTTPS para que a instalação esteja disponível.

- **Android:** abra o site em um navegador compatível, como o Chrome, e toque em **Instalar aplicativo** quando o botão aparecer.
- **iPhone/iPad:** abra o site no Safari, toque em **Compartilhar** → **Adicionar à Tela de Início**. O botão de instalação do app mostra essas instruções.

O app requer conexão com a internet para acessar os dados e as fotografias; a instalação não habilita uso offline.

As telas usam rotas com `#` na URL para permitir recarregar ou abrir links internos mesmo em hospedagens estáticas sem configuração de fallback.

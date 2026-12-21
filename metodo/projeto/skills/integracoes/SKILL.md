---
name: integracoes
description: Integrações externas e internas do Prisma WorkSpace - GitHub App e webhook do método Git, servidor MCP do rastreador (tools/prisma-mcp), e-mail SMTP do portal e convites, SignalR do quadro - com configuração, autenticação, onde está no código e armadilhas. Use em task que mexa em qualquer uma delas, ao configurar o rastreador prisma e ao depurar webhook, MCP ou e-mail.
metadata:
  origem: projeto
  versao: "2"
  revisar_em: "2026-12-31"
---

# Integrações

## Regras

- Configuração só por variável de ambiente ou configuração do contêiner; as chaves sensíveis ficam **vazias** em `src/Prisma.Workspace.Api/appsettings.json` (princípio 4). Nunca grave token, segredo de webhook, chave privada da GitHub App ou senha SMTP em arquivo versionado, log ou relatório.
- Integração real com terceiros em teste só com dublê (GitHub falso). Nada de chamar o GitHub ou SMTP reais a partir de testes.
- Toda mudança aqui é área sensível (skill `areas-sensiveis`) e passa pela revisão de segurança.

## Método Git (GitHub App e webhook)

- **Para que serve:** o Prisma acompanha os PRs do repositório de um projeto do método e move a task sozinho: PR aberto e não rascunho vai para `em-revisao`; merge vai para `em-teste` (D100 a D102, corte 2a).
- **Auth:** GitHub App instalada por repositório, permissão mínima (leitura de PRs e reviews); webhook assinado por HMAC SHA-256, conferido em tempo constante (`src/Prisma.Workspace.Infrastructure/Services/MethodGit/GitHubCryptography.cs:18`, cabeçalho `X-Hub-Signature-256` em `src/Prisma.Workspace.Api/Controllers/MethodGitWebhookController.cs:22`).
- **Configuração:** `MethodGit:Enabled` (sem ele o webhook responde 503, `MethodGitWebhookController.cs:56`), `MethodGit:GitHubApiBaseUrl` (padrão `https://api.github.com/`, `GitHubProvider.cs:40`; os testes apontam para o GitHub falso) e `MethodGit:Secrets:*` lidos por `ConfigurationMethodGitSecretStore.cs`. Em produção os valores vêm de `method-git.env`, que nenhum agente lê.
- **Onde:** `Services/MethodGit/` (`GitWebhookIngress`, `GitDeliveryProcessor`, `GitDeliveryWorker`, `EfMethodGitStore`, `MethodProjectProvisioner`), `Services/MethodSecurity/` (matriz de transições, guarda de escrita, histórico), controllers `MethodGit*` e `Method*`. Contratos em `docs/method-git/contracts-phase2a.md`; referência da área em `metodo/projeto/skills/dominio/referencias/metodo-git-integration.md`.
- **Estado em 2026-10-21:** ligado em produção só para o repositório `cooperarpay`, com a App `prisma-metodo-vitor`. Para este repositório falta criar o projeto `prisma-workspace` na organização Nordevs e instalar a App aqui. Fases 2b e 3 não aprovadas.

## MCP do rastreador (`tools/prisma-mcp`)

- **Para que serve:** as 8 operações do contrato do método (`regras_do_projeto`, `obter_task`, `listar_tasks`, `proximas_tasks`, `criar_task`, `mover_status`, `comentar`, `vincular_pr`) por stdio, chamando a API REST (`tools/prisma-mcp/README.md:17-30`). Também importa tasks de `docs/trabalho/HU-*` (`npm run import`, mesmo README).
- **Auth:** token opaco do método (`pmt_` + 43 caracteres), com papel `agente`, `humano` ou `sistema`, emitido na UI do projeto e mostrado uma vez. JWT de login não é aceito. Com 401 ou 403 o adaptador manda parar e avisar.
- **Configuração:** `PRISMA_URL`, `PRISMA_TOKEN`, `PRISMA_PROJECT` (obrigatórias, `tools/prisma-mcp/src/config.ts:12-24`), `PRISMA_BOARD` e `PRISMA_ROLE` (opcionais). Neste projeto `prisma.url` é `https://prisma.nordevs.com.br` (`metodo/projeto/config.yaml`).
- **Regra do papel `agente`:** nenhum token autoriza task nem libera retomada; isso é ação de uma pessoa na UI.
- **Rascunho e abertura do PR (HU-0007):** `preparar_pr(id, titulo, corpo)` grava o rascunho do PR (`PUT .../method/tasks/{id}/pull-request-draft`, evento `git_pr_draft_saved`; o atual é o último). Abrir o PR é `POST .../method/tasks/{id}/pull-requests/open`, só para sessão da UI (token do método recebe 403 `interactive_pr_required`), com token de instalação de escrita pedido no clique (ADR-0106).
- **Onde:** `tools/prisma-mcp/src/` (`server.ts`, `api.ts`, `rules.ts`, `tasks.ts`, `import.ts`), testes em `tools/prisma-mcp/test`, Node >= 22. Os testes não rodam no CI.

## Ponte de IA (sem uso pelo produto)

- O assistente de IA saiu em 2026-12-21 (ADR-0110): não há provedores, conexões nem chat. Restam `infra/ai-bridge`, `scripts/install-ai-bridge.py` e a conferência da ponte em `scripts/deploy-production.py`; o contêiner `prisma-ai-bridge` e os volumes `prisma_ai_*_auth` continuam na produção até a retirada ser autorizada.

## E-mail (SMTP)

- Convites, portal externo e notificações por `PortalEmailSender` (`src/Prisma.Workspace.Infrastructure/InfrastructureServiceExtensions.cs:70-72`), configurado em `PortalEmail:Host`, `Port`, `Sender`, `User`, `Password`, `EnableSsl` (`src/Prisma.Workspace.Api/appsettings.json:30-37`, vazios). Sem SMTP a instalação funciona: o primeiro usuário nasce confirmado (D79).

## Tempo real (SignalR)

- Hub `BoardHub` em `/hubs/boards` (`src/Prisma.Workspace.Api/Program.cs:324`), com `[Authorize]` (`src/Prisma.Workspace.Api/Realtime/BoardHub.cs:13`); o frontend usa `@microsoft/signalr`. Atualiza o quadro entre sessões.

## Armadilhas conhecidas

- O Prisma é o rastreador deste próprio projeto: se um deploy derrubar a produção, o MCP para junto. Hotfix do Prisma segue pela skill `hotfix-producao` sem rastreador e é registrado depois (ADR-0105).
- Os 34 E2E do método Git só rodam com `E2E_METHOD_GIT=1` (skill `testes`); sem isso, uma regressão no webhook não aparece no CI.
- D102 (parâmetros do corte 2a: validade de token, janelas, quadro do método) está como proposta, não aceita: não trate os valores como definitivos.

## Origem das regras

- D79, D100, D101, D102; `tools/prisma-mcp/README.md`; `docs/method-git/contracts-phase2a.md`; arquivos citados acima.
- Decisões do Vitor de 2026-10-21 (rastreador prisma na organização Nordevs, ADR-0105).

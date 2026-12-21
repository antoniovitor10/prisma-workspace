---
id: ADR-0110
titulo: "O assistente de IA sai do Prisma WorkSpace; os dados ficam guardados"
status: aceita
data: 2026-12-21
origem: "Decisão do desenvolvedor de 2026-12-21"
substitui: "ADR-0091, ADR-0094, ADR-0095"
---

# ADR-0110 · O assistente de IA sai do Prisma WorkSpace

## Contexto

O produto tinha um assistente de IA interno: botão flutuante e painel de conversa, conexões com provedores e ponte das CLIs por assinatura (ADR-0091, ADR-0094 e ADR-0095). O desenvolvedor pediu a remoção em 2026-12-21.

## Decisão

1. **Sai** a tela (botão, painel e seção em Configurações da organização), a API (`/api/ai`, `/api/admin/ai` e `/api/organizations/current/ai`), os serviços, os textos de ajuda e instalação e a ponte do `compose.yaml`.
2. **Ficam no banco** as entidades, as tabelas e os dados, sem migration. A regra de privacidade continua: as conversas de um membro são apagadas quando ele é desativado.
3. **Fica no repositório** `infra/ai-bridge` com os scripts de instalação e de deploy, porque a publicação em produção ainda confere essa ponte. A retirada é um passo separado.
4. **Não muda** a integração do método com agentes: tokens, MCP, GitHub, documentos e rascunho de PR (ADR-0100, ADR-0101 e ADR-0106).
5. `GET` em endereço de API que não existe responde 404. Antes, a API devolvia a página inicial com 200.

## Alternativas descartadas

- **Só desligar por configuração:** manteria código, telas e dependência de terceiros sem uso.
- **Apagar as tabelas agora:** exigiria migration e impediria desfazer a remoção com os dados.

## Consequências

- Para desfazer, basta reverter os commits: as tabelas continuam compatíveis.
- As credenciais de provedores gravadas continuam cifradas no banco e sem uso. Apagá-las, junto com as tabelas, depende de decisão e migration próprias.
- Quem usava o perfil `ai-cli` do `compose.yaml` fica com o contêiner da ponte e os volumes `prisma_ai_*_auth` órfãos e os remove à mão.

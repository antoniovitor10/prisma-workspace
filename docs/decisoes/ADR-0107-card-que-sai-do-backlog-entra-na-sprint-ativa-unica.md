---
id: ADR-0107
titulo: "Card que sai da coluna de backlog entra na única sprint ativa do projeto"
status: aceita
data: 2026-11-30
origem: "Testes Prisma Fase 2, subtarefa 50610; decisão do desenvolvedor de 2026-11-30"
substitui: "emenda a ADR-0054 (D54)"
---

# ADR-0107 · Card que sai da coluna de backlog entra na única sprint ativa do projeto

## Contexto

A ADR-0054 permite card no Kanban sem sprint. Na prática, o card que começava a andar continuava listado no Product Backlog.

## Decisão

Quando um card sem sprint sai de uma coluna de backlog para outra categoria de coluna e o projeto tem **exatamente uma** sprint ativa, o card e as descendentes ativas sem sprint entram nela. Com nenhuma ou várias sprints ativas, nada muda.

1. Vale ao arrastar, mudar o status no detalhe, mover em massa e por automação de coluna, e para task do método movida por uma pessoa.
2. Só cards: Épico, Funcionalidade, História e subtarefa movida sozinha não entram por conta própria.
3. Sprint já escolhida nunca é trocada. Voltar à coluna de backlog não tira o card da sprint.
4. Token do método e integração Git ficam de fora: eles só têm permissão de mudar status, e gravar a sprint exigiria Editar e recusaria o movimento.
5. Quem move só precisa da permissão de mudar status; a entrada é regra do sistema e fica na auditoria da tarefa.

## Alternativas descartadas

- **Perguntar a sprint a cada movimento:** interrompe o arraste.
- **Escolher a sprint mais recente quando há várias ativas:** adivinha a intenção.

## Consequências

Cards já em andamento sem sprint não são alterados: só um novo movimento a partir do backlog aplica a regra. Para manter um card fora da sprint depois de iniciado, é preciso retorná-lo ao backlog pela tela de Backlog.

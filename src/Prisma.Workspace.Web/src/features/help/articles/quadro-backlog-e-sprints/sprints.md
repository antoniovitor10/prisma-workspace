---
titulo: Sprints
resumo: Criar a sprint, como o estado muda pelas datas, concluir ou cancelar e o destino dos itens não concluídos.
ordem: 3
atualizado_em: 2026-11-27
revisar_ate: 2027-05-27
paginas:
  - /projects/:projectId/sprints#sprints
relacionados:
  - quadro-backlog-e-sprints/backlog
  - organizacao-e-equipes/equipes
---

## Visão geral {#sprints}

A aba **Sprints** do projeto mostra as sprints, os indicadores (itens concluídos, pontos entregues, horas previstas, trabalho restante e capacidade líquida) e as visões **Planejamento**, **Quadro**, **Métricas** (burndown e velocidade) e **Histórico**.

![Aba Sprints do projeto de demonstração](./imagens/sprints.png)

Gerenciar sprints exige o perfil Administrador ou Gestor e o papel Gestor no projeto. Os demais veem as sprints.

## Criar uma sprint {#criar-uma-sprint}

1. Clique em **Nova sprint**.
2. Em **Planejar nova sprint**, escolha a **Equipe (opcional)**, informe **Nome** (por exemplo "Sprint 26"), **Meta**, **Início** e **Fim**.
3. Clique em **Criar sprint**.

O fim precisa ser posterior ao início: "O fim deve ser posterior ao início."

## Estado da sprint {#estado-da-sprint}

Não existe botão de iniciar: o estado vem das datas. Antes do início a sprint está **Planejada**; entre o início e o fim, **Ativa**. Depois de encerrada fica **Concluída** ou **Cancelada**.

## Concluir ou cancelar {#concluir-ou-cancelar}

- **Concluir sprint** aparece com a sprint ativa.
- **Cancelar sprint** encerra sem concluir.
- **Editar** muda nome, meta, equipe e datas.

### Itens não concluídos {#itens-nao-concluidos}

Ao concluir ou cancelar, o Prisma mostra quantos itens não foram concluídos e pede um destino: **Retornar ao Product Backlog** ou **Enviar para outra sprint** (escolha a **Sprint de destino**).

## Entrada automática na sprint {#entrada-automatica}

Quando um card sem sprint sai de uma coluna de backlog (por exemplo, de **A fazer** para **Em andamento**), ele e as subtarefas entram na sprint ativa do projeto, se houver exatamente uma. Com nenhuma ou com várias sprints ativas, o card continua sem sprint.

## Excluir uma sprint {#excluir-uma-sprint}

**Excluir sprint** devolve as tarefas ao Product Backlog, no mesmo quadro e na mesma coluna. Nenhuma tarefa é excluída.

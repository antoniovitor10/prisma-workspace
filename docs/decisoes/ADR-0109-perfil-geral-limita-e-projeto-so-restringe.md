---
id: ADR-0109
titulo: "O perfil geral vale sempre e o papel no projeto só restringe; quatro perfis e três papéis oferecidos"
status: aceita
data: 2026-12-01
origem: "Decisão do desenvolvedor de 2026-12-01 sobre a revisão de permissões"
substitui: "emenda a ADR-0055 (D55); detalha a ADR-0057 (D57) e a ADR-0090 (D90)"
---

# ADR-0109 · O perfil geral vale sempre e o papel no projeto só restringe

## Contexto

Parte das ações conferia só o papel no projeto e outra parte só o perfil na organização. Com isso, o papel no projeto podia dar mais do que o perfil geral, e a permissão de criar e editar tarefa servia também para gestão. Havia ainda dez perfis e cinco papéis, com nomes que se confundiam.

## Decisão

1. **Permissão efetiva** = o que o perfil geral permite **e** o que o papel no projeto permite. O projeto só restringe. Vale em toda ação da API e na tela, com a API como autoridade.
2. **Exceções (PermissionGrant)** continuam: negar vence; permitir amplia o geral, mas não passa do papel no projeto. Negar no escopo de um projeto vale também para as tarefas e relatórios dele.
3. **Perfis oferecidos:** Administrador, Gestor, Membro e Externo. **Papéis no projeto oferecidos:** Gestor, Membro e Somente leitura.
4. **Perfis e papéis antigos já gravados** não são convertidos: seguem com as permissões gerais que já tinham, aparecem com "(perfil antigo)" ou "(papel antigo)" e podem ser trocados, mas não são atribuídos de novo. Convites antigos pendentes continuam aceitáveis.
5. **Administrador** nunca é limitado por projeto. **Gestor** alcança todos os projetos como Gestor; um papel explícito menor o limita naquele projeto, exceto se for o dono. O mesmo vale para o Gerente de projeto antigo.
6. **Dono do projeto** é Gestor nele, dentro do que o perfil geral permite. **Equipe** dá papel Membro. Papel explícito vale antes do papel por equipe.
7. **Gestão é diferente de tarefa:** criar e editar do Membro valem só para tarefa (e wiki). Criar projeto, editar projeto, quadro, coluna, equipe, cliente, etiqueta, tipo, portal e automação exigem a permissão na organização e, no projeto, o papel Gestor.

## Matriz

| Capacidade | Administrador | Gestor | Membro | Externo |
|---|---|---|---|---|
| Ver o que acessa | toda a organização | todos os projetos | onde tem vínculo | só portal e acompanhamento |
| Criar, editar e mover tarefa; comentar; apontar horas; editar wiki | sim | sim | sim | não |
| Assumir a própria tarefa e escolher a sprint ao criar o card | sim | sim | sim | não |
| Atribuir a outra pessoa, arquivar tarefa | sim | sim | não | não |
| Triar e responder solicitação | sim | sim | não | não |
| Planejar sprint e ordenar backlog | sim | sim | não | não |
| Criar e editar projeto, quadro, coluna, equipe, cliente, etiqueta, tipo | sim | sim | não | não |
| Relatórios | todos | projetos que alcança | só os próprios dados | não |
| Gerenciar membros | sim | sim, menos Administrador | não | não |
| Administrar a organização e as permissões específicas | sim | não | não | não |

| Papel no projeto | Teto |
|---|---|
| Somente leitura | ver (nem comentar) e guardar filtro pessoal |
| Membro | o que o perfil geral Membro faz |
| Gestor | administrar o projeto |

Perfis antigos: Visualizador só lê; Cliente lê e comenta; Desenvolvedor é Membro; Gerente de projeto, Scrum Master e Product Owner mantêm as permissões gerais, limitadas pelo papel no projeto. Papéis de projeto antigos: Scrum Master acrescenta atribuir e planejar sprint ao Membro; Product Owner acrescenta também ordenar o backlog e criar relatório.

## Como está no código

`RolePermissionCatalog` (perfil geral), `ProjectRolePolicy` (papel e teto), `ProjectCapabilityCatalog` (exigência de cada ação) e `IProjectAccessService.EnsureCanAsync` / `IPermissionService` (decisão). Um teste lê todos os comandos e falha se surgir um sem checagem. Tokens do método conservam o próprio avaliador, que também respeita o papel de quem delegou.

## Alternativas descartadas

- **Converter os perfis antigos agora:** exigiria migration e mudaria o acesso de pessoas sem conferência caso a caso.
- **Permissões novas no enum para gestão:** ampliaria o teto dos tokens humanos já emitidos e a tela de exceções sem necessidade.
- **Visões por projeto:** ficam para depois.

## Consequências

- Quem dependia só do papel no projeto, de ser dono ou de entrar por equipe pode perder ações que o perfil geral não dá.
- Gestor (ou Gerente de projeto antigo) com papel explícito menor num projeto passa a ser limitado nele.
- Scrum Master e Product Owner antigos com papel Membro no projeto deixam de planejar e atribuir ali; para isso precisam do papel Gestor no projeto.
- A D55 previa Visualizador como perfil-base; ele deixa de ser oferecido, e Somente leitura no projeto cumpre esse papel.

using System.Reflection;
using System.Runtime.CompilerServices;
using MediatR;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Prisma.Workspace.Application.Common.Exceptions;
using Prisma.Workspace.Application.Features.Approvals.Commands;
using Prisma.Workspace.Application.Features.Assignees;
using Prisma.Workspace.Application.Features.Attachments;
using Prisma.Workspace.Application.Features.Backlog;
using Prisma.Workspace.Application.Features.Boards;
using Prisma.Workspace.Application.Features.Boards.Commands;
using Prisma.Workspace.Application.Features.Catalogo;
using Prisma.Workspace.Application.Features.ExternalPortal;
using Prisma.Workspace.Application.Features.Organizations;
using Prisma.Workspace.Application.Features.Productivity;
using Prisma.Workspace.Application.Features.Projects;
using Prisma.Workspace.Application.Features.Reports;
using Prisma.Workspace.Application.Features.Sprints;
using Prisma.Workspace.Application.Features.Stages.Commands;
using Prisma.Workspace.Application.Features.TaskFeed.Commands;
using Prisma.Workspace.Application.Features.Teams;
using Prisma.Workspace.Application.Features.TimeEntries.Commands;
using Prisma.Workspace.Application.Features.Wiki;
using Prisma.Workspace.Application.Features.WorkItemDetails;
using Prisma.Workspace.Application.Features.WorkItems;
using Prisma.Workspace.Application.Features.WorkItems.Commands;
using Prisma.Workspace.Application.Features.Workflow;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Entities;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Infrastructure.Identity;
using Prisma.Workspace.Infrastructure.Persistence;
using Prisma.Workspace.Infrastructure.Repositories;
using OrganizationRoleEnum = Prisma.Workspace.Domain.Enums.OrganizationRole;

namespace Prisma.Workspace.Tests;

/// <summary>
/// Perfil geral x papel no projeto x ação, passando pelos handlers de verdade com os serviços de
/// permissão de verdade. O dado só precisa ser suficiente para chegar à checagem.
/// </summary>
public class EffectivePermissionHandlerTests
{
    /// <summary>Quem pode a ação, do mais aberto ao mais fechado.</summary>
    public enum Tier
    {
        /// <summary>Quem vê o projeto: preferência pessoal.</summary>
        View,
        Comment,
        /// <summary>Executar tarefa: criar, editar, mover, horas, wiki.</summary>
        Work,
        /// <summary>Planejar, atribuir, triar, administrar o projeto: limitado pelo papel.</summary>
        ProjectManagement,
        /// <summary>Gestão da organização: o papel no projeto não entra.</summary>
        OrganizationManagement,
        /// <summary>Só Administrador.</summary>
        Administration
    }

    private static readonly (string Name, Tier Tier, Func<World, IBaseRequest> Create)[] Actions =
    [
        ("filtro pessoal", Tier.View, w => new CreateSavedFilterCommand(w.Board.Id, "actor", "Meu filtro", "{}")),
        ("comentar", Tier.Comment, w => new AddCommentCommand(w.Item.Id, "actor", "Ator", "Olá")),
        ("criar tarefa", Tier.Work, w => new CreateWorkItemCommand(w.Board.Id, w.Stage.Id, null, "Nova", null, null, Priority.Medium, null, null, 100, "actor")),
        ("editar tarefa", Tier.Work, w => w.Update(w.Item.ResponsibleId, w.Item.StageId)),
        ("mover pela edição", Tier.Work, w => w.Update(w.Item.ResponsibleId, w.OtherStage.Id)),
        ("mover tarefa", Tier.Work, w => new MoveWorkItemCommand(w.Item.Id, w.OtherStage.Id, 10, "actor", "Ator")),
        ("transferir de quadro", Tier.Work, w => new TransferBoardWorkItemCommand(w.Item.Id, w.OtherBoard.Id, w.OtherBoardStage.Id, "actor")),
        ("descrição", Tier.Work, w => new SetDescriptionCommand(w.Item.Id, "texto", "actor")),
        ("etiqueta existente na tarefa", Tier.Work, w => new SetTaxonomyCommand(w.Item.Id, null, null, [w.Tag.Id], "actor")),
        ("checklist", Tier.Work, w => new AddChecklistItemCommand(w.Item.Id, "passo", "actor")),
        ("vínculo entre tarefas", Tier.Work, w => new CreateWorkItemLinkCommand(w.Item.Id, w.OtherItem.Id, WorkItemLinkType.Related, "actor")),
        ("duplicar", Tier.Work, w => new DuplicateWorkItemCommand(w.Item.Id, "actor")),
        ("cronômetro", Tier.Work, w => new StartTimerCommand(w.Item.Id, "actor", null)),
        ("horas manuais", Tier.Work, w => new CreateManualTimeEntryCommand(w.Item.Id, "actor", w.Now.AddHours(-2), w.Now.AddHours(-1), null)),
        ("anexo", Tier.Work, w => new UploadAttachmentCommand(w.Item.Id, "a.txt", "text/plain", 1, new MemoryStream([1]), "actor")),
        ("pedir aprovação", Tier.Work, w => new RequestApprovalCommand(w.OtherItem.Id, "actor", "other")),
        ("decidir aprovação", Tier.Work, w => new DecideApprovalCommand(w.Approval.Id, "actor", true, null)),
        ("prioridade em lote", Tier.Work, w => w.Bulk(BulkActionType.SetPriority, null, Priority.High)),
        ("etiqueta em lote", Tier.Work, w => w.Bulk(BulkActionType.AddTag, w.Tag.Id.ToString())),
        ("mover em lote", Tier.Work, w => w.Bulk(BulkActionType.Move, w.OtherStage.Id.ToString())),
        ("criar página da wiki", Tier.Work, w => new CreateWikiPageCommand(w.Project.Id, null, "Página", "actor")),
        ("renomear página da wiki", Tier.Work, w => new RenameWikiPageCommand(w.Project.Id, w.Wiki.Id, "Outro nome", "actor")),
        ("gravar página da wiki", Tier.Work, w => new SaveWikiContentCommand(w.Project.Id, w.Wiki.Id, "<p>oi</p>", "actor")),
        ("mover página da wiki", Tier.Work, w => new MoveWikiPageCommand(w.Project.Id, w.Wiki.Id, null, 50, "actor")),
        ("travar página da wiki", Tier.Work, w => new AcquireWikiLockCommand(w.Project.Id, w.Wiki.Id, "actor")),
        ("destravar página da wiki", Tier.Work, w => new ReleaseWikiLockCommand(w.Project.Id, w.Wiki.Id, "actor")),
        ("excluir página da wiki", Tier.Work, w => new DeleteWikiPageCommand(w.Project.Id, w.Wiki.Id, "actor")),
        ("vincular tarefa à wiki", Tier.Work, w => new LinkWikiTaskCommand(w.Project.Id, w.Wiki.Id, w.Item.Number, "actor")),
        ("anexo da wiki", Tier.Work, w => new UploadWikiAttachmentCommand(w.Project.Id, w.Wiki.Id, "a.txt", "text/plain", 1, new MemoryStream([1]), "actor")),

        ("criar tarefa para outra pessoa", Tier.ProjectManagement, w => new CreateWorkItemCommand(w.Board.Id, w.Stage.Id, null, "Nova", null, null, Priority.Medium, null, null, 100, "actor", ResponsibleId: "other")),
        ("atribuir", Tier.ProjectManagement, w => new AssignUserCommand(w.Item.Id, "other", "actor", "Ator")),
        ("remover responsável", Tier.ProjectManagement, w => new UnassignUserCommand(w.Item.Id, "other", "actor", "Ator")),
        ("trocar responsável pela edição", Tier.ProjectManagement, w => w.Update("other", w.Item.StageId)),
        ("tirar o responsável pela edição", Tier.ProjectManagement, w => w.Update(null, w.Item.StageId)),
        ("atribuir em lote", Tier.ProjectManagement, w => w.Bulk(BulkActionType.Assign, "other")),
        ("sprint em lote", Tier.ProjectManagement, w => w.Bulk(BulkActionType.SetSprint, w.Sprint.Id.ToString())),
        ("arquivar tarefa", Tier.ProjectManagement, w => new SetWorkItemArchivedCommand(w.Item.Id, true, "actor")),
        ("planejar sprint", Tier.ProjectManagement, w => new PlanSprintCommand(w.Project.Id, w.Sprint.Id, [w.Item.Id], "actor")),
        ("ordenar backlog", Tier.ProjectManagement, w => new ReorderBacklogCommand(w.Project.Id, [w.Item.Id], "actor")),
        ("editar item no backlog", Tier.ProjectManagement, w => new UpdateBacklogItemCommand(w.Project.Id, w.Item.Id, "Título", Priority.High, 3, null, false, "actor")),
        ("criar sprint", Tier.ProjectManagement, w => new CreateSprintCommand(w.Project.Id, w.Team.Id, "Sprint 2", null, w.Today.AddDays(30), w.Today.AddDays(40), "actor")),
        ("editar sprint", Tier.ProjectManagement, w => new UpdateSprintCommand(w.Sprint.Id, "Sprint", null, w.Today, w.Today.AddDays(5), "actor")),
        ("capacidade da sprint", Tier.ProjectManagement, w => new SetSprintCapacityCommand(w.Sprint.Id, "other", 10, 0, "actor")),
        ("excluir sprint", Tier.ProjectManagement, w => new DeleteSprintCommand(w.Sprint.Id, "actor")),
        ("triar solicitação", Tier.ProjectManagement, w => w.Triage(ExternalRequestTriageAction.Accepted)),
        ("responder solicitação", Tier.ProjectManagement, w => new AddInternalExternalRequestReplyCommand(w.Request.Protocol, "Resposta", "actor", "Ator")),
        ("configurar portal", Tier.ProjectManagement, w => new UpsertExternalPortalCommand(w.Project.Id, w.Board.Id, "portal-p", true, false, ExternalPortalAccessMode.Invitation, "actor")),
        ("convidar para o portal", Tier.ProjectManagement, w => new CreatePortalInvitationCommand(w.Project.Id, "a@example.test", 5, "actor")),
        ("formulário do portal", Tier.ProjectManagement, w => new SaveExternalFormCommand(w.Project.Id, null, "form", "Formulário", null, null, null, true, false, Priority.Medium, null, null, null, 1, 1000, ".txt", "text/plain", 0, [], [], "actor")),
        ("editar projeto", Tier.ProjectManagement, w => new UpdateProjectCommand(w.Project.Id, "Projeto", null, "boss", null, null, ProjectStatus.Active, ProjectMethodology.Kanban, WorkNature.Project, WorkType.Development, null, [], "actor")),
        ("cliente do quadro", Tier.ProjectManagement, w => new Prisma.Workspace.Application.Features.Company.UpdateProjectCommand(w.Board.Id, null, "texto", "actor")),
        ("arquivar projeto", Tier.ProjectManagement, w => new SetProjectArchivedCommand(w.Project.Id, true, "actor")),
        ("papel no projeto", Tier.ProjectManagement, w => new AddProjectMemberCommand(w.Project.Id, "other", ProjectRole.ProjectAdmin, "actor")),
        ("tirar do projeto", Tier.ProjectManagement, w => new RemoveProjectMemberCommand(w.Project.Id, "other", "actor")),
        ("equipe no projeto", Tier.ProjectManagement, w => new AddProjectTeamCommand(w.Project.Id, w.Team.Id, "actor")),
        ("campo personalizado", Tier.ProjectManagement, w => new UpsertProjectCustomFieldCommand(w.Project.Id, null, "Campo", CustomFieldType.Text, false, null, 0, "actor")),
        ("criar quadro", Tier.ProjectManagement, w => new CreateBoardCommand("Novo", "actor", w.Project.Id)),
        ("excluir quadro", Tier.ProjectManagement, w => new DeleteBoardCommand(w.Board.Id, "actor", w.OtherBoard.Id)),
        ("remover quadro", Tier.ProjectManagement, w => new RemoveBoardCommand(w.Board.Id, w.OtherBoard.Id, w.OtherBoardStage.Id, "actor")),
        ("criar coluna", Tier.ProjectManagement, w => new CreateStageCommand(w.Project.Id, "Nova", 500, ActorId: "actor", BoardId: w.Board.Id)),
        ("editar coluna", Tier.ProjectManagement, w => new UpdateStageCommand(w.Stage.Id, "Nome", ActorId: "actor")),
        ("editar coluna do quadro", Tier.ProjectManagement, w => new UpdateBoardStageCommand(w.Stage.Id, "Nome", null, null, false, "actor")),
        ("ordenar colunas", Tier.ProjectManagement, w => new ReorderStagesCommand(w.Project.Id, [w.Stage.Id], "actor")),
        ("ordenar colunas do quadro", Tier.ProjectManagement, w => new ReorderBoardStagesCommand(w.Board.Id, [w.Stage.Id, w.OtherStage.Id], "actor")),
        ("excluir coluna", Tier.ProjectManagement, w => new RemoveBoardStageCommand(w.Stage.Id, w.OtherStage.Id, "actor")),
        ("visual do cartão", Tier.ProjectManagement, w => new UpdateBoardCardSettingsCommand(w.Project.Id, w.Board.Id, "{}", "actor")),
        ("automação", Tier.ProjectManagement, w => new CreateAutomationRuleCommand(w.Board.Id, w.Stage.Id, AutomationActionType.SetPriority, "High", true, "actor")),
        ("criar status", Tier.ProjectManagement, w => new CreateWorkflowStatusCommand(w.Project.Id, "Status", "#64748B", 1, StageCategory.Ready, false, false, "actor")),
        ("excluir status", Tier.ProjectManagement, w => new DeleteWorkflowStatusCommand(w.Project.Id, w.Status.Id, "actor")),
        ("ordenar status", Tier.ProjectManagement, w => new ReorderWorkflowStatusesCommand(w.Project.Id, [w.Status.Id], "actor")),
        ("transições", Tier.ProjectManagement, w => new ReplaceWorkflowTransitionsCommand(w.Project.Id, [], "actor")),
        ("excluir coluna histórica", Tier.ProjectManagement, w => new DeleteWorkflowStageCommand(w.Project.Id, w.Stage.Id, "actor")),
        ("fluxo herdado", Tier.ProjectManagement, w => new SetProjectWorkflowInheritanceCommand(w.Project.Id, WorkflowInheritanceMode.Custom, null, "actor")),
        ("relatório do projeto", Tier.ProjectManagement, w => new SaveReportCommand(null, w.Project.Id, "Relatório", ReportDataSource.WorkItems, ReportVisualization.Table, new(["title"], [], [], null, null, false, null, null), true, "actor")),

        ("criar projeto", Tier.OrganizationManagement, w => new CreateProjectCommand(null, "Outro", null, "actor", WorkNature.Project, WorkType.Development)),
        ("criar equipe", Tier.OrganizationManagement, w => new CreateTeamCommand("Nova equipe", 40, "actor")),
        ("editar equipe", Tier.OrganizationManagement, w => new UpdateTeamCommand(w.Team.Id, "Equipe", null, 40, "actor")),
        ("desativar equipe", Tier.OrganizationManagement, w => new SetTeamActiveCommand(w.Team.Id, false, "actor")),
        ("membro da equipe", Tier.OrganizationManagement, w => new AddTeamMemberCommand(w.Team.Id, "other", 40, "actor")),
        ("capacidade da equipe", Tier.OrganizationManagement, w => new UpdateTeamMemberCapacityCommand(w.Team.Id, "boss", 20, "actor")),
        ("criar etiqueta", Tier.OrganizationManagement, w => new CreateTagCommand("Nova etiqueta", "#112233", "actor")),
        ("excluir etiqueta", Tier.OrganizationManagement, w => new DeleteTagCommand(w.Tag.Id, "actor")),
        ("criar tipo de tarefa", Tier.OrganizationManagement, w => new CreateTaskTypeCommand("Novo tipo", "#112233", "actor")),
        ("criar cliente", Tier.OrganizationManagement, w => new CreateClientCommand("Novo cliente", "actor")),
        ("convidar membro", Tier.OrganizationManagement, w => new InviteOrganizationMemberCommand("novo@example.test", OrganizationRoleEnum.TeamMember, 7, "actor")),

        ("editar organização", Tier.Administration, w => new UpdateOrganizationCommand("Org", "pt-BR", "America/Sao_Paulo", DayOfWeek.Monday, "actor")),
        ("conceder permissão", Tier.Administration, w => new SetPermissionGrantCommand("other", PermissionScope.Organization, null, PlatformPermission.Delete, true, "actor"))
    ];

    /// <summary>Vínculo com o projeto: nenhum, por equipe, um papel explícito ou dono.</summary>
    public enum Link { None, Team, Viewer, Member, Admin, Owner }

    public static TheoryData<OrganizationRoleEnum, Link> Combinations()
    {
        var data = new TheoryData<OrganizationRoleEnum, Link>();
        foreach (var role in new[] { OrganizationRoleEnum.Administrator, OrganizationRoleEnum.Manager, OrganizationRoleEnum.TeamMember,
            OrganizationRoleEnum.Developer, OrganizationRoleEnum.ExternalRequester, OrganizationRoleEnum.Client, OrganizationRoleEnum.Viewer })
            foreach (var link in Enum.GetValues<Link>()) data.Add(role, link);
        return data;
    }

    [Theory]
    [MemberData(nameof(Combinations))]
    public async Task Acao_segue_o_perfil_geral_e_o_papel_no_projeto(OrganizationRoleEnum role, Link link)
    {
        var wrong = new List<string>();
        foreach (var (name, tier, create) in Actions)
        {
            await using var world = await World.CreateAsync(role, link);
            var allowed = await world.IsAllowedAsync(create(world));
            if (allowed != Expected(role, link, tier)) wrong.Add($"{name}: {(allowed ? "permitiu" : "recusou")}");
        }
        Assert.True(wrong.Count == 0, $"{role}/{link}: {string.Join("; ", wrong)}");
    }

    private static bool Expected(OrganizationRoleEnum role, Link link, Tier tier)
    {
        if (role == OrganizationRoleEnum.Administrator) return true;
        if (tier == Tier.Administration) return false;
        if (tier == Tier.OrganizationManagement) return role == OrganizationRoleEnum.Manager;
        // Papel que o vínculo dá; o Gestor sem papel explícito alcança tudo.
        var unlimited = link is Link.Admin or Link.Owner
            || role == OrganizationRoleEnum.Manager && link is Link.None or Link.Team;
        if (link == Link.None && role != OrganizationRoleEnum.Manager) return false;
        var works = link != Link.Viewer;
        return (role, tier) switch
        {
            (OrganizationRoleEnum.ExternalRequester, _) => false,
            (_, Tier.View) => true,
            (OrganizationRoleEnum.Viewer, _) => false,
            (_, Tier.Comment) => works,
            (OrganizationRoleEnum.Client, _) => false,
            (_, Tier.Work) => works,
            (_, Tier.ProjectManagement) => role == OrganizationRoleEnum.Manager && unlimited,
            _ => false
        };
    }

    /// <summary>Todos os perfis, inclusive os antigos, e todos os papéis, inclusive 3 e 4.</summary>
    [Fact]
    public async Task Papel_no_projeto_nunca_amplia_o_geral_e_o_geral_nunca_passa_do_papel()
    {
        var wrong = new List<string>();
        foreach (var role in Enum.GetValues<OrganizationRoleEnum>())
        {
            var general = new Dictionary<string, bool>();
            foreach (var (name, _, create) in Actions)
            {
                // O teto geral é o que o perfil faz sem limite de projeto: como dono.
                await using var world = await World.CreateAsync(role, Link.Owner);
                general[name] = await world.IsAllowedAsync(create(world));
            }
            foreach (var projectRole in Enum.GetValues<ProjectRole>())
                foreach (var (name, tier, create) in Actions)
                {
                    await using var world = await World.CreateAsync(role, Link.Member, projectRole);
                    var allowed = await world.IsAllowedAsync(create(world));
                    if (allowed && !general[name]) wrong.Add($"{role}/{projectRole} ampliou: {name}");
                    if (allowed && role != OrganizationRoleEnum.Administrator && projectRole == ProjectRole.Viewer
                        && tier is Tier.Comment or Tier.Work or Tier.ProjectManagement)
                        wrong.Add($"{role}/{projectRole} passou do papel: {name}");
                }
        }
        Assert.True(wrong.Count == 0, string.Join("; ", wrong));
    }

    [Fact]
    public async Task Excecao_permitir_amplia_o_geral_mas_nao_passa_do_papel_e_negar_vence()
    {
        var assign = Actions.Single(x => x.Name == "atribuir").Create;
        foreach (var (link, expected) in new[] { (Link.Admin, true), (Link.Member, false), (Link.Viewer, false) })
        {
            await using var world = await World.CreateAsync(OrganizationRoleEnum.TeamMember, link);
            await world.GrantAsync(PlatformPermission.Assign, true);
            Assert.Equal(expected, await world.IsAllowedAsync(assign(world)));
        }
        await using var denied = await World.CreateAsync(OrganizationRoleEnum.Manager, Link.None);
        await denied.GrantAsync(PlatformPermission.Assign, true);
        await denied.GrantAsync(PlatformPermission.Assign, false, denied.Project.Id);
        Assert.False(await denied.IsAllowedAsync(assign(denied)));
        // Permitir Editar na organização libera gestão só onde o papel é Gestor.
        var edit = Actions.Single(x => x.Name == "editar projeto").Create;
        foreach (var (link, expected) in new[] { (Link.Admin, true), (Link.Member, false) })
        {
            await using var world = await World.CreateAsync(OrganizationRoleEnum.TeamMember, link);
            await world.GrantAsync(PlatformPermission.Edit, true);
            Assert.Equal(expected, await world.IsAllowedAsync(edit(world)));
        }
    }

    [Theory]
    [InlineData(OrganizationRoleEnum.TeamMember, Link.Member)]
    [InlineData(OrganizationRoleEnum.TeamMember, Link.Viewer)]
    [InlineData(OrganizationRoleEnum.Viewer, Link.Team)]
    [InlineData(OrganizationRoleEnum.Client, Link.Team)]
    [InlineData(OrganizationRoleEnum.Manager, Link.Member)]
    [InlineData(OrganizationRoleEnum.Manager, Link.None)]
    [InlineData(OrganizationRoleEnum.ScrumMaster, Link.Team)]
    [InlineData(OrganizationRoleEnum.Administrator, Link.Viewer)]
    public async Task Tela_recebe_a_mesma_decisao_da_api(OrganizationRoleEnum role, Link link)
    {
        await using var world = await World.CreateAsync(role, link);
        var access = world.Get<IProjectAccessService>();
        var caps = await new GetProjectCapabilitiesQueryHandler(access, world.Get<IPermissionService>())
            .Handle(new GetProjectCapabilitiesQuery(world.Project.Id, "actor"), default);
        foreach (var (shown, action) in new[]
        {
            (caps.CanCreateTasks, "criar tarefa"), (caps.CanEditTasks, "editar tarefa"), (caps.CanMoveTasks, "mover tarefa"),
            (caps.CanComment, "comentar"), (caps.CanLogTime, "cronômetro"), (caps.CanAssign, "atribuir"),
            (caps.CanDeleteTasks, "arquivar tarefa"), (caps.CanEditWiki, "criar página da wiki"),
            (caps.CanAnswerRequests, "triar solicitação"), (caps.CanScheduleSprint, "planejar sprint"),
            (caps.CanPlanBacklog, "ordenar backlog"), (caps.CanManageSprint, "criar sprint"),
            (caps.CanManageProject, "editar projeto"), (caps.CanArchiveProject, "arquivar projeto"),
            (caps.CanManageBoards, "criar coluna"), (caps.CanDeleteBoards, "excluir quadro"),
            (caps.CanCreateReports, "relatório do projeto")
        })
        {
            await using var fresh = await World.CreateAsync(role, link);
            Assert.True(shown == await fresh.IsAllowedAsync(Actions.Single(x => x.Name == action).Create(fresh)), action);
        }
    }

    [Fact]
    public async Task Copia_de_quem_nao_atribui_nao_leva_outros_responsaveis()
    {
        await using var world = await World.CreateAsync(OrganizationRoleEnum.TeamMember, Link.Member);
        var id = (Guid)(await world.SendAsync(new DuplicateWorkItemCommand(world.Item.Id, "actor")))!;
        var copy = await world.Db.WorkItems.AsNoTracking().Include(x => x.Assignees).SingleAsync(x => x.Id == id);
        Assert.Null(copy.ResponsibleId);
        Assert.Empty(copy.Assignees);
    }

    [Theory]
    [InlineData(OrganizationRoleEnum.TeamMember, false)]
    [InlineData(OrganizationRoleEnum.Manager, true)]
    public async Task Relatorio_de_horas_do_projeto_mostra_so_os_proprios_dados_a_quem_nao_ve_relatorio(
        OrganizationRoleEnum role, bool seesOthers)
    {
        await using var world = await World.CreateAsync(role, role == OrganizationRoleEnum.Manager ? Link.None : Link.Member);
        world.Db.AddRange(TimeEntry.Manual(world.Item.Id, "actor", world.Now.AddHours(-2), world.Now.AddHours(-1), null),
            TimeEntry.Manual(world.Item.Id, "other", world.Now.AddHours(-4), world.Now.AddHours(-3), null));
        await world.Db.SaveChangesAsync();
        var report = (TimeReportDto)(await world.SendAsync(new GetTimeReportQuery(world.Project.Id, null, null, null, null, "actor")))!;
        Assert.Equal(seesOthers ? ["actor", "other"] : ["actor"], report.Entries.Select(x => x.UserId).Distinct().Order().ToArray());
        if (!seesOthers)
            await Assert.ThrowsAsync<AcessoNegadoException>(() => world.SendAsync(
                new GetTimeReportQuery(world.Project.Id, null, null, null, "other", "actor")));
    }

    [Fact]
    public async Task Externo_vinculado_por_engano_nao_ve_o_projeto_na_lista()
    {
        foreach (var (role, visible) in new[] { (OrganizationRoleEnum.ExternalRequester, false), (OrganizationRoleEnum.TeamMember, true) })
        {
            await using var world = await World.CreateAsync(role, Link.Team);
            var projects = (IReadOnlyList<ProjectDto>)(await world.SendAsync(new GetProjectsQuery("actor")))!;
            Assert.Equal(visible, projects.Any(x => x.Id == world.Project.Id));
        }
    }

    [Theory]
    [InlineData(OrganizationRoleEnum.Administrator, true)]
    [InlineData(OrganizationRoleEnum.Manager, true)]
    [InlineData(OrganizationRoleEnum.TeamMember, true)]
    [InlineData(OrganizationRoleEnum.ExternalRequester, true)]
    [InlineData(OrganizationRoleEnum.ProjectManager, false)]
    [InlineData(OrganizationRoleEnum.ScrumMaster, false)]
    [InlineData(OrganizationRoleEnum.ProductOwner, false)]
    [InlineData(OrganizationRoleEnum.Developer, false)]
    [InlineData(OrganizationRoleEnum.Client, false)]
    [InlineData(OrganizationRoleEnum.Viewer, false)]
    public async Task Perfil_antigo_nao_e_atribuido_de_novo(OrganizationRoleEnum role, bool accepted)
    {
        await using var world = await World.CreateAsync(OrganizationRoleEnum.Administrator, Link.None);
        Assert.Equal(accepted, await SucceedsAsync(world, new InviteOrganizationMemberCommand("novo@example.test", role, 7, "actor")));
        Assert.Equal(accepted, await SucceedsAsync(world, new UpdateOrganizationMemberCommand("other", role, true, null, "actor")));
    }

    [Fact]
    public async Task Quem_ja_tem_perfil_antigo_continua_editavel_e_pode_ser_trocado()
    {
        await using var world = await World.CreateAsync(OrganizationRoleEnum.Administrator, Link.None);
        var member = await world.Db.OrganizationMembers.SingleAsync(x => x.UserId == "other");
        member.Configure(OrganizationRoleEnum.Viewer, true);
        await world.Db.SaveChangesAsync();
        Assert.True(await SucceedsAsync(world, new UpdateOrganizationMemberCommand("other", OrganizationRoleEnum.Viewer, false, "Nome novo", "actor")));
        Assert.True(await SucceedsAsync(world, new UpdateOrganizationMemberCommand("other", OrganizationRoleEnum.TeamMember, true, null, "actor")));
        Assert.False(await SucceedsAsync(world, new UpdateOrganizationMemberCommand("other", OrganizationRoleEnum.Viewer, true, null, "actor")));
    }

    [Fact]
    public async Task Convite_antigo_pendente_continua_aceitavel()
    {
        await using var world = await World.CreateAsync(OrganizationRoleEnum.Administrator, Link.None);
        const string code = "codigo-de-teste";
        world.Db.Users.Add(new IdentityUser { Id = "novo", UserName = "novo", Email = "novo@example.test" });
        world.Db.OrganizationInvitations.Add(new OrganizationInvitation
        {
            Id = Guid.NewGuid(), OrganizationId = world.Org, Email = "novo@example.test", Role = OrganizationRoleEnum.Developer,
            TokenHash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(code))).ToLowerInvariant(),
            InvitedBy = "boss", ExpiresAt = world.Now.AddDays(1), CreatedAt = world.Now
        });
        await world.Db.SaveChangesAsync();
        await world.SendAsync(new AcceptOrganizationInvitationCommand(code, "novo"));
        Assert.Equal(OrganizationRoleEnum.Developer, (await world.Db.OrganizationMembers.AsNoTracking().SingleAsync(x => x.UserId == "novo")).Role);
    }

    [Theory]
    [InlineData(ProjectRole.Viewer, true)]
    [InlineData(ProjectRole.Member, true)]
    [InlineData(ProjectRole.ProjectAdmin, true)]
    [InlineData(ProjectRole.ScrumMaster, false)]
    [InlineData(ProjectRole.ProductOwner, false)]
    public async Task Papel_antigo_no_projeto_nao_e_atribuido_de_novo_mas_pode_ser_mantido(ProjectRole role, bool accepted)
    {
        await using var world = await World.CreateAsync(OrganizationRoleEnum.Administrator, Link.None);
        Assert.Equal(accepted, await SucceedsAsync(world, new AddProjectMemberCommand(world.Project.Id, "other", role, "actor")));
        (await world.Db.ProjectMembers.SingleAsync(x => x.UserId == "other")).Role = role;
        await world.Db.SaveChangesAsync();
        Assert.True(await SucceedsAsync(world, new AddProjectMemberCommand(world.Project.Id, "other", role, "actor")));
    }

    private static async Task<bool> SucceedsAsync(World world, IBaseRequest request)
    {
        try { await world.SendAsync(request); return true; }
        catch (Prisma.Workspace.Domain.Exceptions.DomainException) { return false; }
    }

    /// <summary>Um projeto completo, com dublê só para o que não é repositório nem permissão.</summary>
    internal sealed class World : IAsyncDisposable
    {
        private static readonly Dictionary<Type, Type> HandlerTypes = typeof(AcessoNegadoException).Assembly.GetTypes()
            .Where(x => x is { IsClass: true, IsAbstract: false })
            .SelectMany(x => x.GetInterfaces().Where(i => i.IsGenericType && i.Name.StartsWith("IRequestHandler`"))
                .Select(i => (Request: i.GetGenericArguments()[0], Handler: x)))
            .GroupBy(x => x.Request).ToDictionary(x => x.Key, x => x.First().Handler);
        private ServiceProvider _services = null!;
        public Guid Org { get; } = Guid.NewGuid();
        public DateTimeOffset Now { get; } = DateTimeOffset.UtcNow;
        public DateOnly Today => DateOnly.FromDateTime(Now.UtcDateTime);
        public AppDbContext Db { get; private set; } = null!;
        public Project Project { get; private set; } = null!;
        public Team Team { get; private set; } = null!;
        public Board Board { get; private set; } = null!;
        public Board OtherBoard { get; private set; } = null!;
        public Stage Stage { get; private set; } = null!;
        public Stage OtherStage { get; private set; } = null!;
        public Stage OtherBoardStage { get; private set; } = null!;
        public WorkflowStatus Status { get; private set; } = null!;
        public WorkItem Item { get; private set; } = null!;
        public WorkItem OtherItem { get; private set; } = null!;
        public Sprint Sprint { get; private set; } = null!;
        public WikiPage Wiki { get; private set; } = null!;
        public Approval Approval { get; private set; } = null!;
        public ExternalRequest Request { get; private set; } = null!;
        public Tag Tag { get; private set; } = null!;

        public T Get<T>() where T : notnull => _services.GetRequiredService<T>();

        public UpdateWorkItemCommand Update(string? responsibleId, Guid? stageId) => new(
            Item.Id, Item.Title, null, Item.Kind, stageId, Item.Priority, responsibleId, null, Item.Origin,
            null, null, null, null, null, null, null, null, null, "actor", "Ator");

        public BulkWorkItemsCommand Bulk(BulkActionType action, string? target, Priority? priority = null)
            => new(Board.Id, [Item.Id], action, target, priority, "actor");

        public ApplyExternalRequestTriageCommand Triage(ExternalRequestTriageAction action) => new(
            Request.Protocol, action, null, null, null, null, null, null, null, null, null, null, null, "actor", "Ator");

        public async Task GrantAsync(PlatformPermission permission, bool allowed, Guid? projectId = null)
        {
            Db.PermissionGrants.Add(new PermissionGrant { Id = Guid.NewGuid(), OrganizationId = Org, UserId = "actor",
                Permission = permission, IsAllowed = allowed, ScopeId = projectId,
                Scope = projectId is null ? PermissionScope.Organization : PermissionScope.Project });
            await Db.SaveChangesAsync();
        }

        /// <summary>Recusado é acesso negado ou recurso escondido; qualquer outro desfecho passou da checagem.</summary>
        public async Task<bool> IsAllowedAsync(IBaseRequest request)
        {
            try { await SendAsync(request); return true; }
            catch (Exception error) when (error is AcessoNegadoException or NaoEncontradoException) { return false; }
            catch (Exception) { return true; }
        }

        public async Task<object?> SendAsync(IBaseRequest request)
        {
            var type = HandlerTypes[request.GetType()];
            var handler = ActivatorUtilities.CreateInstance(_services, type);
            var method = type.GetMethod("Handle", [request.GetType(), typeof(CancellationToken)])!;
            var task = (Task)method.Invoke(handler, [request, CancellationToken.None])!;
            await task;
            return task.GetType().IsGenericType ? task.GetType().GetProperty("Result")!.GetValue(task) : null;
        }

        public static async Task<World> CreateAsync(OrganizationRoleEnum role, Link link, ProjectRole? projectRole = null)
        {
            var w = new World();
            var tenant = new ProjectAccessBatchTests.Tenant(w.Org);
            w.Db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString())
                .ConfigureWarnings(x => x.Ignore(Microsoft.EntityFrameworkCore.Diagnostics.InMemoryEventId.TransactionIgnoredWarning)).Options, tenant);
            w.Seed(role, link, projectRole);
            await w.Db.SaveChangesAsync();
            w.Db.ChangeTracker.Clear();

            var services = new ServiceCollection().AddSingleton(w.Db).AddSingleton<IOrganizationContext>(tenant)
                .AddScoped<IPermissionService>(_ => new PermissionService(w.Db, tenant))
                .AddScoped<IProjectAccessService>(sp => new ProjectAccessService(w.Db, sp.GetRequiredService<IPermissionService>()))
                .AddScoped<IWorkItemAccessService, WorkItemAccessService>().AddScoped<IBoardAccessService, BoardAccessService>()
                .AddScoped<IUserDirectory>(_ => new UserDirectory(w.Db, tenant));
            foreach (var type in typeof(ProjectRepository).Assembly.GetTypes().Where(x => x is { IsClass: true, IsAbstract: false }
                && x.Namespace == typeof(ProjectRepository).Namespace))
                foreach (var contract in type.GetInterfaces().Where(x => x.Namespace?.StartsWith("Prisma.Workspace.Application") == true))
                    if (contract.Name != nameof(IPlatformNotificationPublisher)) services.AddScoped(contract, type);
            foreach (var contract in new[] { typeof(IFileStorage), typeof(IPortalEmailSender), typeof(IHtmlSanitizer) })
                services.AddSingleton(contract, Stub.Of(contract));
            w._services = services.BuildServiceProvider();
            return w;
        }

        private void Seed(OrganizationRoleEnum role, Link link, ProjectRole? projectRole)
        {
            foreach (var id in new[] { "actor", "boss", "other" })
                Db.Users.Add(new IdentityUser { Id = id, UserName = id, Email = id + "@example.test" });
            Db.Organizations.Add(new Organization { Id = Org, Name = "Oficina", Slug = Org.ToString("N"), Locale = "pt-BR", TimeZone = "America/Sao_Paulo", IsActive = true });
            Db.OrganizationMembers.AddRange(OrganizationMember.Create(Org, "actor", role),
                OrganizationMember.Create(Org, "boss", OrganizationRoleEnum.Administrator),
                OrganizationMember.Create(Org, "other", OrganizationRoleEnum.TeamMember));
            Project = Project.Criar("P", "Projeto", link == Link.Owner ? "actor" : "boss", WorkNature.Project, WorkType.Development);
            Project.OrganizationId = Org;
            Project.WorkflowInheritanceMode = WorkflowInheritanceMode.Custom;
            Project.Members.Add(new ProjectMember { ProjectId = Project.Id, UserId = "other", Role = ProjectRole.Member });
            var explicitRole = projectRole ?? link switch
            {
                Link.Viewer => ProjectRole.Viewer, Link.Member => ProjectRole.Member, Link.Admin => ProjectRole.ProjectAdmin, _ => (ProjectRole?)null
            };
            foreach (var mine in Project.Members.Where(x => x.UserId == "actor").ToList()) Project.Members.Remove(mine);
            if (explicitRole is { } value) Project.Members.Add(new ProjectMember { ProjectId = Project.Id, UserId = "actor", Role = value });
            Team = Team.Criar("Equipe"); Team.OrganizationId = Org;
            Team.AdicionarMembro("boss", 40);
            if (link == Link.Team) Team.AdicionarMembro("actor", 40);
            Project.Teams.Add(new ProjectTeam { ProjectId = Project.Id, TeamId = Team.Id, Team = Team });
            Status = WorkflowStatus.Create(Project.Id, "Fazer", "#64748B", 1, StageCategory.Ready, false, false);
            Board = NewBoard("Quadro"); OtherBoard = NewBoard("Outro");
            Stage = NewStage(Board, "Fazer", 100); OtherStage = NewStage(Board, "Fazendo", 200); OtherBoardStage = NewStage(OtherBoard, "Fazer", 100);
            Item = NewItem(1000); OtherItem = NewItem(1001);
            Item.ResponsibleId = "boss";
            Item.Assignees.Add(new WorkItemAssignee { WorkItemId = Item.Id, UserId = "boss", AssignedAt = Now });
            Sprint = Sprint.Criar(Project.Id, Team.Id, "Sprint", Today, Today.AddDays(5), null);
            Wiki = WikiPage.Create(Project.Id, null, "Início", "boss", 10);
            Approval = Approval.Solicitar(Item.Id, "boss", "actor");
            Tag = Tag.Criar("Etiqueta", "#112233"); Tag.OrganizationId = Org;
            var portal = new ExternalPortal { Id = Guid.NewGuid(), OrganizationId = Org, ProjectId = Project.Id, Project = Project, BoardId = Board.Id,
                Board = Board, PublicSlug = "portal-p", IsEnabled = true, AccessModes = ExternalPortalAccessMode.Invitation };
            Request = new ExternalRequest { Id = Guid.NewGuid(), ExternalPortalId = portal.Id, ExternalPortal = portal, WorkItemId = Item.Id,
                WorkItem = Item, Protocol = "PROT-1", RequesterEmail = "cliente@example.test", CreatedAt = Now, UpdatedAt = Now };
            Db.AddRange(Project, Team, Status, Board, OtherBoard, Stage, OtherStage, OtherBoardStage, Item, OtherItem, Sprint, Wiki, Approval, Tag, portal, Request);
        }

        private Board NewBoard(string name) => new() { Id = Guid.NewGuid(), OrganizationId = Org, ProjectId = Project.Id, Project = Project, OwnerId = "boss", Name = name, CreatedAt = Now };
        private Stage NewStage(Board board, string name, double position) => new() { Id = Guid.NewGuid(), ProjectId = Project.Id, BoardId = board.Id, Name = name,
            Position = position, Category = StageCategory.Ready, WorkflowStatusId = Status.Id, CreatedAt = Now };
        private WorkItem NewItem(long number) => new() { Id = Guid.NewGuid(), BoardId = Board.Id, Board = Board, StageId = Stage.Id, Number = number,
            Title = "Tarefa " + number, Kind = WorkItemKind.Task, CreatedAt = Now, UpdatedAt = Now };

        public async ValueTask DisposeAsync() { await Db.DisposeAsync(); await _services.DisposeAsync(); }
    }

    /// <summary>Dublê que responde vazio: anexo, e-mail e limpeza de HTML não entram na decisão.</summary>
    public class Stub : DispatchProxy
    {
        public static object Of(Type contract) => typeof(DispatchProxy).GetMethods().Single(x => x.Name == "Create" && x.GetGenericArguments().Length == 2)
            .MakeGenericMethod(contract, typeof(Stub)).Invoke(null, null)!;

        protected override object? Invoke(MethodInfo? method, object?[]? args)
        {
            var type = method!.ReturnType;
            if (type == typeof(Task)) return Task.CompletedTask;
            if (type.IsGenericType && type.GetGenericTypeDefinition() == typeof(Task<>))
                return typeof(Task).GetMethod(nameof(Task.FromResult))!.MakeGenericMethod(type.GetGenericArguments()[0])
                    .Invoke(null, [Default(type.GetGenericArguments()[0])]);
            return type == typeof(void) ? null : Default(type);
        }

        private static object? Default(Type type) => type == typeof(string) ? string.Empty
            : type.IsValueType ? RuntimeHelpers.GetUninitializedObject(type) : null;
    }
}

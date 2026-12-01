using Prisma.Workspace.Application.Common.Exceptions;
using Prisma.Workspace.Application.Features.Organizations;
using Prisma.Workspace.Application.Features.Reports;
using Prisma.Workspace.Application.Features.Users;
using Prisma.Workspace.Application.Features.WorkItems.Commands;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Entities;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Domain.Exceptions;
using Prisma.Workspace.Infrastructure.Identity;
using Prisma.Workspace.Infrastructure.Repositories;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Prisma.Workspace.Tests;

/// <summary>
/// O acesso ao projeto vale em todas as portas de entrada, não só nas telas do projeto.
/// Na fixture, o ator alcança P0 (dono), P3 (membro) e P4 (equipe ativa); P1 foi negado,
/// P2 não tem vínculo e P5 só tem equipe inativa.
/// </summary>
public class ProjectScopeAccessTests
{
    private static readonly int[] Reachable = [0, 3, 4];

    [Theory]
    [InlineData(OrganizationRole.TeamMember)]
    [InlineData(OrganizationRole.Viewer)]
    public async Task Lista_de_projetos_inclui_acesso_por_equipe_ativa(OrganizationRole role)
    {
        await using var f = await ProjectAccessBatchTests.Fixture.CreateAsync(role);
        var ids = (await new ProjectRepository(f.Db).GetForUserAsync("actor")).Select(x => x.Id).ToHashSet();
        Assert.Contains(f.Projects[4].Id, ids);
        Assert.DoesNotContain(f.Projects[2].Id, ids);
        Assert.DoesNotContain(f.Projects[5].Id, ids);
    }

    [Theory]
    [InlineData(OrganizationRole.TeamMember)]
    [InlineData(OrganizationRole.Client)]
    [InlineData(OrganizationRole.Viewer)]
    public async Task Busca_mostra_so_projetos_tarefas_sprints_wiki_e_solicitacoes_acessiveis(OrganizationRole role)
    {
        await using var f = await ProjectAccessBatchTests.Fixture.CreateAsync(role);
        await SeedAsync(f);
        var search = new GlobalSearchRepository(f.Db, new ProjectAccessBatchTests.Tenant(f.Org), Access(f));
        var hits = await search.SearchAsync("alvo", 50, "actor");
        var expected = Reachable.Select(i => "alvo " + i).ToHashSet();
        foreach (var group in new[] { "tasks", "sprints", "wiki", "requests" })
            Assert.True(expected.SetEquals(hits.Where(x => x.Kind == group).Select(x => x.Title)), group);
        var projects = await search.SearchAsync("Projeto", 50, "actor");
        Assert.True(Reachable.Select(i => "Projeto " + i).ToHashSet()
            .SetEquals(projects.Where(x => x.Kind == "projects").Select(x => x.Title)));
    }

    [Fact]
    public async Task Busca_do_administrador_continua_vendo_tudo_menos_o_negado()
    {
        await using var f = await ProjectAccessBatchTests.Fixture.CreateAsync(OrganizationRole.Administrator);
        await SeedAsync(f);
        var hits = await new GlobalSearchRepository(f.Db, new ProjectAccessBatchTests.Tenant(f.Org), Access(f))
            .SearchAsync("alvo", 50, "actor");
        Assert.True(new[] { 0, 2, 3, 4, 5 }.Select(i => "alvo " + i).ToHashSet()
            .SetEquals(hits.Where(x => x.Kind == "tasks").Select(x => x.Title)));
    }

    [Fact]
    public async Task Relatorios_sem_projeto_somam_so_o_que_o_ator_alcanca()
    {
        await using var f = await ProjectAccessBatchTests.Fixture.CreateAsync(OrganizationRole.Viewer);
        await SeedAsync(f);
        var analytics = new AnalyticsRepository(f.Db);
        var projects = new ProjectRepository(f.Db);
        var prepared = await PreparedAsync(f);
        Assert.Equal(Reachable.Length, prepared.Tasks.Total);
        Assert.Equal(Reachable.Length, prepared.ExternalRequests.Total);
        Assert.True(Reachable.Select(i => f.Projects[i].Id.ToString()).ToHashSet()
            .SetEquals(prepared.TasksByProject.Select(x => x.Key)));

        var runner = new RunAdHocReportQueryHandler(new ReportExecutor(analytics, Users(f), projects),
            f.Permissions, Access(f), projects, analytics);
        foreach (var (source, column) in new[] { (ReportDataSource.WorkItems, "title"),
            (ReportDataSource.Projects, "project"), (ReportDataSource.Sprints, "sprint"),
            (ReportDataSource.ExternalRequests, "title") })
        {
            var result = await runner.Handle(new RunAdHocReportQuery(null, source, ReportVisualization.Table,
                new([column], [], [], null, null, false, null, null), "actor"), default);
            Assert.Equal(Reachable.Length, result.Rows.Count);
        }
        // Três apontamentos do ator e um de outra pessoa em P3; o de P2 fica de fora.
        var time = await runner.Handle(new RunAdHocReportQuery(null, ReportDataSource.TimeEntries,
            ReportVisualization.Table, new(["task"], [], [], null, null, false, null, null), "actor"), default);
        Assert.Equal(4, time.Rows.Count);
        // Equipes e pessoas também ficam restritas aos projetos alcançados.
        var teams = await runner.Handle(new RunAdHocReportQuery(null, ReportDataSource.Teams,
            ReportVisualization.Table, new(["team"], [], [], null, null, false, null, null), "actor"), default);
        Assert.Equal("Equipe 4", Assert.Single(teams.Rows)["team"]);
    }

    [Fact]
    public async Task Relatorio_do_administrador_sem_negacao_nao_e_restringido()
    {
        await using var f = await ProjectAccessBatchTests.Fixture.CreateAsync(OrganizationRole.Administrator);
        await SeedAsync(f);
        f.Db.PermissionGrants.RemoveRange(f.Db.PermissionGrants);
        await f.Db.SaveChangesAsync();
        Assert.Equal(6, (await PreparedAsync(f)).Tasks.Total);
    }

    [Fact]
    public async Task Negar_Visualizar_relatorio_de_um_projeto_vence_no_relatorio_geral()
    {
        await using var f = await ProjectAccessBatchTests.Fixture.CreateAsync(OrganizationRole.Viewer);
        await SeedAsync(f);
        f.Db.PermissionGrants.Add(new PermissionGrant { Id = Guid.NewGuid(), OrganizationId = f.Org, UserId = "actor",
            Permission = PlatformPermission.ViewReport, Scope = PermissionScope.Report,
            ScopeId = f.Projects[3].Id, IsAllowed = false });
        await f.Db.SaveChangesAsync();
        Assert.Equal(2, (await PreparedAsync(f)).Tasks.Total);
    }

    [Theory]
    [InlineData(OrganizationRole.TeamMember, false)]
    [InlineData(OrganizationRole.Viewer, true)]
    [InlineData(OrganizationRole.ScrumMaster, true)]
    public async Task Horas_respeitam_projeto_e_perfil(OrganizationRole role, bool seesOthers)
    {
        await using var f = await ProjectAccessBatchTests.Fixture.CreateAsync(role);
        await SeedAsync(f);
        var report = await new GetOrganizationHoursReportQueryHandler(
                new ReportRepository(f.Db), Users(f), f.Permissions, Access(f))
            .Handle(new GetOrganizationHoursReportQuery(null, null, null, null, "actor"), default);
        Assert.Equal(seesOthers ? ["actor", "other"] : ["actor"],
            report.ByResponsible.Select(x => x.UserId).Order().ToArray());
        Assert.True(Reachable.Select(i => "P" + i).ToHashSet().SetEquals(
            report.ByResponsible.SelectMany(x => x.Projects).Select(x => x.ProjectKey)));
    }

    [Fact]
    public async Task Mover_exige_acesso_ao_projeto_da_tarefa()
    {
        await using var f = await ProjectAccessBatchTests.Fixture.CreateAsync(OrganizationRole.TeamMember);
        var items = await SeedAsync(f);
        var handler = new MoveWorkItemCommandHandler(new WorkItemRepository(f.Db), new StageRepository(f.Db),
            new TaskFeedRepository(f.Db), permissions: f.Permissions, projectAccess: Access(f));
        await Assert.ThrowsAsync<NaoEncontradoException>(() => handler.Handle(
            new MoveWorkItemCommand(items[2].Id, items[2].StageId, 10, "actor", "Ator", null), default));
        await handler.Handle(new MoveWorkItemCommand(items[3].Id, items[3].StageId, 10, "actor", "Ator", null), default);
    }

    [Fact]
    public async Task Criar_exige_acesso_e_membro_assume_o_proprio_card_mas_nao_indica_outra_pessoa()
    {
        await using var f = await ProjectAccessBatchTests.Fixture.CreateAsync(OrganizationRole.TeamMember);
        var items = await SeedAsync(f);
        var handler = new CreateWorkItemCommandHandler(new WorkItemRepository(f.Db), new BoardRepository(f.Db),
            new StageRepository(f.Db), new ProjectRepository(f.Db), new TeamRepository(f.Db), Users(f), Access(f),
            f.Permissions);
        await Assert.ThrowsAsync<NaoEncontradoException>(() => handler.Handle(New(items[2], "actor"), default));
        await Assert.ThrowsAsync<AcessoNegadoException>(() => handler.Handle(New(items[3], "other"), default));
        var id = await handler.Handle(New(items[3], "actor"), default);
        Assert.Equal("actor", (await f.Db.WorkItems.SingleAsync(x => x.Id == id)).ResponsibleId);

        static CreateWorkItemCommand New(WorkItem near, string responsible) => new(near.BoardId, near.StageId, null,
            "Novo card", null, null, Priority.Medium, null, null, 100, "actor", ResponsibleId: responsible);
    }

    [Fact]
    public async Task Lista_para_criacao_devolve_so_o_proprio_membro_sem_Atribuir()
    {
        await using var f = await ProjectAccessBatchTests.Fixture.CreateAsync(OrganizationRole.TeamMember);
        await SeedAsync(f);
        var handler = new GetAssignableUsersQueryHandler(Users(f), f.Permissions, Access(f));
        var people = await handler.Handle(new GetAssignableUsersQuery("actor", f.Projects[3].Id, true), default);
        Assert.Equal("actor", Assert.Single(people).Id);
        await Assert.ThrowsAsync<AcessoNegadoException>(() =>
            handler.Handle(new GetAssignableUsersQuery("actor", f.Projects[3].Id), default));
        await Assert.ThrowsAsync<NaoEncontradoException>(() =>
            handler.Handle(new GetAssignableUsersQuery("actor", f.Projects[2].Id, true), default));
    }

    [Theory]
    [InlineData(OrganizationRole.Manager, "actor", OrganizationRole.Administrator, false)]
    [InlineData(OrganizationRole.Manager, "actor", OrganizationRole.TeamMember, false)]
    [InlineData(OrganizationRole.Manager, "other", OrganizationRole.Administrator, false)]
    [InlineData(OrganizationRole.Manager, "other", OrganizationRole.Manager, true)]
    [InlineData(OrganizationRole.Manager, "boss", OrganizationRole.TeamMember, false)]
    [InlineData(OrganizationRole.Administrator, "other", OrganizationRole.Administrator, true)]
    [InlineData(OrganizationRole.Administrator, "boss", OrganizationRole.TeamMember, true)]
    public async Task Ninguem_concede_perfil_com_mais_autoridade(
        OrganizationRole actor, string target, OrganizationRole newRole, bool allowed)
    {
        await using var f = await ProjectAccessBatchTests.Fixture.CreateAsync(actor);
        f.Db.OrganizationMembers.AddRange(
            OrganizationMember.Create(f.Org, "other", OrganizationRole.TeamMember),
            OrganizationMember.Create(f.Org, "boss", OrganizationRole.Administrator),
            OrganizationMember.Create(f.Org, "boss2", OrganizationRole.Administrator));
        await f.Db.SaveChangesAsync();
        var handler = new UpdateOrganizationMemberCommandHandler(
            new ProjectAccessBatchTests.Tenant(f.Org), new OrganizationRepository(f.Db), f.Permissions);
        var act = () => handler.Handle(new UpdateOrganizationMemberCommand(target, newRole, true, null, "actor"), default);
        if (allowed) await act(); else await Assert.ThrowsAsync<DomainException>(act);
        Assert.Equal(allowed,
            (await f.Db.OrganizationMembers.AsNoTracking().SingleAsync(x => x.UserId == target)).Role == newRole);
    }

    [Theory]
    [InlineData(OrganizationRole.Manager, OrganizationRole.Administrator, false)]
    [InlineData(OrganizationRole.Manager, OrganizationRole.Manager, true)]
    [InlineData(OrganizationRole.Administrator, OrganizationRole.Administrator, true)]
    public async Task Convite_nao_concede_perfil_acima_de_quem_convida(
        OrganizationRole actor, OrganizationRole role, bool allowed)
    {
        await using var f = await ProjectAccessBatchTests.Fixture.CreateAsync(actor);
        var handler = new InviteOrganizationMemberCommandHandler(
            new ProjectAccessBatchTests.Tenant(f.Org), new OrganizationRepository(f.Db), f.Permissions);
        var act = () => handler.Handle(new InviteOrganizationMemberCommand("nova@example.test", role, 7, "actor"), default);
        if (allowed) Assert.Equal(role, (await act()).Role); else await Assert.ThrowsAsync<DomainException>(act);
    }

    private static Task<PreparedReportsDto> PreparedAsync(ProjectAccessBatchTests.Fixture f)
        => new GetPreparedReportsQueryHandler(new AnalyticsRepository(f.Db), Users(f), f.Permissions, Access(f))
            .Handle(new GetPreparedReportsQuery(new(null, null, null, null, null, null, null), "actor"), default);

    private static ProjectAccessService Access(ProjectAccessBatchTests.Fixture f) => new(f.Db, f.Permissions);

    private static UserDirectory Users(ProjectAccessBatchTests.Fixture f)
        => new(f.Db, new ProjectAccessBatchTests.Tenant(f.Org));

    /// <summary>Um conjunto igual de dados em cada projeto, com o índice do projeto no título.</summary>
    private static async Task<List<WorkItem>> SeedAsync(ProjectAccessBatchTests.Fixture f)
    {
        var now = DateTimeOffset.UtcNow;
        f.Db.Users.Add(new IdentityUser { Id = "actor", UserName = "actor", Email = "actor@example.test" });
        f.Db.Users.Add(new IdentityUser { Id = "other", UserName = "other", Email = "other@example.test" });
        f.Db.OrganizationMembers.Add(OrganizationMember.Create(f.Org, "other", OrganizationRole.TeamMember));
        var items = new List<WorkItem>();
        for (var i = 0; i < f.Projects.Count; i++)
        {
            var project = f.Projects[i];
            var board = new Board { Id = Guid.NewGuid(), OrganizationId = f.Org, ProjectId = project.Id,
                Project = project, OwnerId = "other", Name = "Quadro " + i, CreatedAt = now };
            var stage = new Stage { Id = Guid.NewGuid(), ProjectId = project.Id, BoardId = board.Id, Name = "Fazer",
                Position = 100, Category = StageCategory.Ready, CreatedAt = now };
            var item = new WorkItem { Id = Guid.NewGuid(), BoardId = board.Id, Board = board, StageId = stage.Id,
                Number = 100 + i, Title = "alvo " + i, CreatedAt = now, UpdatedAt = now };
            var team = Team.Criar("Equipe da sprint " + i);
            team.OrganizationId = f.Org;
            var sprint = Sprint.Criar(project.Id, team.Id, "alvo " + i, DateOnly.FromDateTime(now.UtcDateTime),
                DateOnly.FromDateTime(now.UtcDateTime).AddDays(10), null);
            sprint.Team = team;
            var portal = new ExternalPortal { Id = Guid.NewGuid(), ProjectId = project.Id, Project = project,
                BoardId = board.Id, PublicSlug = "portal-" + i };
            f.Db.AddRange(team, board, stage, item, sprint, portal,
                WikiPage.Create(project.Id, null, "alvo " + i, "other", 10),
                new ExternalRequest { Id = Guid.NewGuid(), ExternalPortalId = portal.Id, ExternalPortal = portal,
                    WorkItemId = item.Id, WorkItem = item, Protocol = "PROT-" + i,
                    RequesterEmail = "cliente@example.test", CreatedAt = now, UpdatedAt = now },
                TimeEntry.Manual(item.Id, "actor", now.AddHours(-2), now.AddHours(-1), null));
            if (i is 2 or 3)
                f.Db.Add(TimeEntry.Manual(item.Id, "other", now.AddHours(-4), now.AddHours(-3), null));
            items.Add(item);
        }
        await f.Db.SaveChangesAsync();
        return items;
    }
}

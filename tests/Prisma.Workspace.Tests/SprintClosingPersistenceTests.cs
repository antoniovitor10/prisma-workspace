using Microsoft.EntityFrameworkCore;
using Prisma.Workspace.Application.Features.Sprints;
using Prisma.Workspace.Domain.Entities;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Infrastructure.Identity;
using Prisma.Workspace.Infrastructure.Repositories;

namespace Prisma.Workspace.Tests;

public class SprintClosingPersistenceTests
{
    [Theory]
    [InlineData(SprintStatus.Closed, -20, -6)]
    [InlineData(SprintStatus.Closed, -2, 10)]
    [InlineData(SprintStatus.Cancelled, -20, -6)]
    public async Task Encerrar_sprint_com_itens_grava_o_historico_e_libera_os_abertos(SprintStatus status, int start, int end)
    {
        await using var f = await ProjectAccessBatchTests.Fixture.CreateAsync(OrganizationRole.Administrator);
        var project = f.Projects[0];
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var now = DateTimeOffset.UtcNow;
        var team = Team.Criar("Equipe");
        team.OrganizationId = f.Org;
        var sprint = Sprint.Criar(project.Id, team.Id, "Sprint", today.AddDays(start), today.AddDays(end), null);
        var board = new Board { Id = Guid.NewGuid(), OrganizationId = f.Org, ProjectId = project.Id, OwnerId = "actor",
            Name = "Quadro", CreatedAt = now };
        var open = new WorkItem { Id = Guid.NewGuid(), BoardId = board.Id, Number = 1, Title = "Aberta",
            SprintId = sprint.Id, CreatedAt = now, UpdatedAt = now };
        var done = new WorkItem { Id = Guid.NewGuid(), BoardId = board.Id, Number = 2, Title = "Concluída",
            SprintId = sprint.Id, CreatedAt = now, UpdatedAt = now, CompletedAt = now };
        f.Db.AddRange(team, sprint, board, open, done);
        await f.Db.SaveChangesAsync();
        // Como numa requisição nova: a sprint vem do banco, não do rastreamento do cadastro.
        f.Db.ChangeTracker.Clear();

        await new ChangeSprintStatusCommandHandler(
                new SprintRepository(f.Db), new ProjectAccessService(f.Db, f.Permissions), null, f.Permissions)
            .Handle(new ChangeSprintStatusCommand(sprint.Id, status, "actor"), default);

        f.Db.ChangeTracker.Clear();
        var saved = await f.Db.Sprints.Include(x => x.ItemSnapshots).SingleAsync(x => x.Id == sprint.Id);
        Assert.Equal(status, saved.StatusEm(today));
        Assert.Equal([open.Id, done.Id], saved.ItemSnapshots.OrderBy(x => x.WorkItemNumber).Select(x => x.WorkItemId));
        Assert.All(saved.ItemSnapshots, snapshot => Assert.NotEqual(Guid.Empty, snapshot.Id));
        Assert.Null((await f.Db.WorkItems.SingleAsync(x => x.Id == open.Id)).SprintId);
        Assert.Equal(sprint.Id, (await f.Db.WorkItems.SingleAsync(x => x.Id == done.Id)).SprintId);
    }
}

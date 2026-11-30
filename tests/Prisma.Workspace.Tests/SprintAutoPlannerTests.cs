using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Prisma.Workspace.Application.Features.MethodGit.Contracts;
using Prisma.Workspace.Application.Features.Productivity;
using Prisma.Workspace.Application.Features.WorkItems.Commands;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Entities;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Infrastructure.Persistence;
using Prisma.Workspace.Infrastructure.Repositories;
using Prisma.Workspace.Infrastructure.Services;
using Prisma.Workspace.Infrastructure.Services.MethodSecurity;
using GuardFixture = Prisma.Workspace.Tests.MethodGenericWriteGuardTests.GuardFixture;

namespace Prisma.Workspace.Tests;

/// <summary>ADR-0107: sair do backlog leva o card à única sprint ativa do projeto.</summary>
public class SprintAutoPlannerTests
{
    private static DateOnly Today => DateOnly.FromDateTime(DateTimeOffset.UtcNow.UtcDateTime);

    [Fact]
    public async Task LeavingTheBacklogColumnEntersTheOnlyActiveSprint()
    {
        await using var f = await Fixture.CreateAsync();
        var sprint = await f.SprintAsync();

        await f.MoveAsync(f.Item, f.Doing);

        Assert.Equal(sprint.Id, (await f.StoredAsync(f.Item)).SprintId);
    }

    [Fact]
    public async Task ActiveSubtasksFollowTheCard()
    {
        await using var f = await Fixture.CreateAsync();
        var sprint = await f.SprintAsync();
        var child = await f.ItemAsync(WorkItemKind.Subtask, f.Item);
        var grandchild = await f.ItemAsync(WorkItemKind.Subtask, child);
        var archived = await f.ItemAsync(WorkItemKind.Subtask, f.Item, archived: true);

        await f.MoveAsync(f.Item, f.Doing);

        Assert.Equal(sprint.Id, (await f.StoredAsync(child)).SprintId);
        Assert.Equal(sprint.Id, (await f.StoredAsync(grandchild)).SprintId);
        Assert.Null((await f.StoredAsync(archived)).SprintId);
    }

    [Fact]
    public async Task WithoutActiveSprintTheCardStaysUnplanned()
    {
        await using var f = await Fixture.CreateAsync();
        await f.SprintAsync(Today.AddDays(-20), Today.AddDays(-1));
        await f.SprintAsync(Today.AddDays(1), Today.AddDays(20));
        await f.SprintAsync(cancelled: true);

        await f.MoveAsync(f.Item, f.Doing);

        Assert.Null((await f.StoredAsync(f.Item)).SprintId);
    }

    [Fact]
    public async Task WithTwoActiveSprintsTheCardStaysUnplanned()
    {
        await using var f = await Fixture.CreateAsync();
        await f.SprintAsync();
        await f.SprintAsync();

        await f.MoveAsync(f.Item, f.Doing);

        Assert.Null((await f.StoredAsync(f.Item)).SprintId);
    }

    [Fact]
    public async Task SprintOfAnotherProjectDoesNotCount()
    {
        await using var f = await Fixture.CreateAsync();
        await f.SprintAsync(projectId: f.OtherProject);

        await f.MoveAsync(f.Item, f.Doing);

        Assert.Null((await f.StoredAsync(f.Item)).SprintId);
    }

    [Fact]
    public async Task TheSprintAlreadyChosenIsKept()
    {
        await using var f = await Fixture.CreateAsync();
        var future = await f.SprintAsync(Today.AddDays(10), Today.AddDays(20));
        await f.SprintAsync();
        f.Item.SprintId = future.Id;
        await f.Db.SaveChangesAsync();

        await f.MoveAsync(f.Item, f.Doing);

        Assert.Equal(future.Id, (await f.StoredAsync(f.Item)).SprintId);
    }

    [Fact]
    public async Task MovingBetweenBacklogColumnsOrAfterTheBacklogChangesNothing()
    {
        await using var f = await Fixture.CreateAsync();
        await f.SprintAsync();

        await f.MoveAsync(f.Item, f.Ideas);
        Assert.Null((await f.StoredAsync(f.Item)).SprintId);

        f.Item.StageId = f.Doing.Id;
        await f.Db.SaveChangesAsync();
        await f.MoveAsync(f.Item, f.Done);
        Assert.Null((await f.StoredAsync(f.Item)).SprintId);
    }

    [Theory]
    [InlineData(WorkItemKind.Epic)]
    [InlineData(WorkItemKind.Feature)]
    [InlineData(WorkItemKind.UserStory)]
    public async Task PlanningItemsDoNotEnterByThemselves(WorkItemKind kind)
    {
        await using var f = await Fixture.CreateAsync();
        await f.SprintAsync();
        var item = await f.ItemAsync(kind);

        await f.MoveAsync(item, f.Doing);

        Assert.Null((await f.StoredAsync(item)).SprintId);
    }

    [Fact]
    public async Task SubtaskMovedAloneStaysWithItsParent()
    {
        await using var f = await Fixture.CreateAsync();
        await f.SprintAsync();
        var child = await f.ItemAsync(WorkItemKind.Subtask, f.Item);

        await f.MoveAsync(child, f.Doing);

        Assert.Null((await f.StoredAsync(child)).SprintId);
    }

    [Fact]
    public async Task BulkMoveEntersTheSprintToo()
    {
        await using var f = await Fixture.CreateAsync();
        var sprint = await f.SprintAsync();
        var second = await f.ItemAsync(WorkItemKind.Task);

        await new BulkWorkItemsCommandHandler(new ProductivityRepository(f.Db), new AccessFake(), new PermissionFake(),
                null!, new WorkflowRepository(f.Db), sprintPlanner: new SprintAutoPlanner(f.Db))
            .Handle(new(f.Item.BoardId, [f.Item.Id, second.Id], BulkActionType.Move, f.Doing.Id.ToString(), null, "actor"),
                default);

        Assert.Equal(sprint.Id, (await f.StoredAsync(f.Item)).SprintId);
        Assert.Equal(sprint.Id, (await f.StoredAsync(second)).SprintId);
    }

    /// <summary>O token só muda status: gravar a sprint junto exigiria Editar e recusaria o movimento.</summary>
    [Theory]
    [InlineData("ui", true)]
    [InlineData("agente", false)]
    public async Task MethodMoveEntersTheSprintOnlyForPeople(string role, bool planned)
    {
        await using var f = await GuardFixture.CreateAsync();
        // A fixture deixa todas as colunas como backlog: a autorização humana não entra na sprint.
        await f.MoveAsync(f.Ui, MethodStatusCodes.InDevelopment);
        var destination = await f.Seed.Db.Stages.SingleAsync(x => x.Id == f.Stages[MethodStatusCodes.Blocked]);
        destination.Category = StageCategory.InProgress;
        var sprint = Sprint.Criar(f.Seed.ProjectId, null, "Atual", Today, Today, null);
        f.Seed.Db.Sprints.Add(sprint);
        await f.Seed.Db.SaveChangesAsync();
        var actor = role == "ui" ? f.Ui : await f.TokenAsync(role);
        await using var scope = f.Scope(actor);

        await new MethodMoveService(scope.Db, scope.Access, scope.Store, new WorkflowRepository(scope.Db), scope.Permissions,
                new SilentRealtime(), NullLogger<MethodMoveService>.Instance, f.Seed.Clock)
            .MoveAsync(new(f.ItemId, destination.Id, "Dependência indisponível.", 100));

        var stored = await f.StoredAsync();
        Assert.Equal(destination.Id, stored.StageId);
        Assert.Equal(planned ? sprint.Id : null, stored.SprintId);
    }

    private sealed class Fixture : IAsyncDisposable
    {
        public AppDbContext Db { get; private set; } = null!;
        public WorkItem Item { get; private set; } = null!;
        public Stage Ideas { get; private set; } = null!;
        public Stage Doing { get; private set; } = null!;
        public Stage Done { get; private set; } = null!;
        public Guid OtherProject { get; private set; }
        private Stage _todo = null!;
        private Board _board = null!;

        public static async Task<Fixture> CreateAsync()
        {
            var org = Guid.NewGuid();
            var f = new Fixture
            {
                Db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
                    .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options, new Tenant(org)),
            };
            var project = Project.Criar("QA", "Oficina", "actor", WorkNature.Project, WorkType.Development);
            var other = Project.Criar("OUT", "Outro", "actor", WorkNature.Project, WorkType.Development);
            project.OrganizationId = other.OrganizationId = org;
            f.OtherProject = other.Id;
            f._board = new Board { Id = Guid.NewGuid(), OrganizationId = org, ProjectId = project.Id, Project = project,
                OwnerId = "actor", Name = "Quadro", CreatedAt = DateTimeOffset.UtcNow };
            Stage Stage(string name, StageCategory category) => new() { Id = Guid.NewGuid(), ProjectId = project.Id,
                BoardId = f._board.Id, Name = name, Category = category, CreatedAt = DateTimeOffset.UtcNow };
            (f._todo, f.Ideas, f.Doing, f.Done) = (Stage("A fazer", StageCategory.Backlog),
                Stage("Ideias", StageCategory.Backlog), Stage("Em andamento", StageCategory.InProgress),
                Stage("Concluído", StageCategory.Done));
            f.Db.AddRange(new Organization { Id = org, Name = "Oficina", Slug = org.ToString("N") },
                project, other, f._board, f._todo, f.Ideas, f.Doing, f.Done);
            await f.Db.SaveChangesAsync();
            f.Item = await f.ItemAsync(WorkItemKind.Task);
            return f;
        }

        public async Task<WorkItem> ItemAsync(WorkItemKind kind, WorkItem? parent = null, bool archived = false)
        {
            var item = new WorkItem { Id = Guid.NewGuid(), BoardId = _board.Id, Board = _board, StageId = _todo.Id,
                Kind = kind, ParentId = parent?.Id, IsArchived = archived, Title = kind.ToString(),
                CreatedAt = DateTimeOffset.UtcNow, UpdatedAt = DateTimeOffset.UtcNow };
            Db.Add(item);
            await Db.SaveChangesAsync();
            return item;
        }

        public async Task<Sprint> SprintAsync(DateOnly? start = null, DateOnly? end = null, Guid? projectId = null,
            bool cancelled = false)
        {
            var sprint = Sprint.Criar(projectId ?? _board.ProjectId, null, "Sprint", start ?? Today.AddDays(-1),
                end ?? Today, null);
            if (cancelled) sprint.CancelledAt = DateTimeOffset.UtcNow;
            Db.Add(sprint);
            await Db.SaveChangesAsync();
            return sprint;
        }

        public Task MoveAsync(WorkItem item, Stage destination) =>
            new MoveWorkItemCommandHandler(new WorkItemRepository(Db), new StageRepository(Db), new TaskFeedRepository(Db),
                    sprintPlanner: new SprintAutoPlanner(Db))
                .Handle(new(item.Id, destination.Id, 100, "actor", "Pessoa", null), default);

        public Task<WorkItem> StoredAsync(WorkItem item)
            => Db.WorkItems.AsNoTracking().SingleAsync(x => x.Id == item.Id);

        public ValueTask DisposeAsync() => Db.DisposeAsync();
    }

    private sealed class AccessFake : IProjectAccessService
    {
        public Task<ProjectRole?> GetRoleAsync(Guid projectId, string userId, CancellationToken cancellationToken = default)
            => Task.FromResult<ProjectRole?>(ProjectRole.Member);
        public Task EnsureAtLeastAsync(Guid projectId, string userId, ProjectRole minimumRole,
            CancellationToken cancellationToken = default) => Task.CompletedTask;
    }

    private sealed class PermissionFake : IPermissionService
    {
        public Task<bool> HasAsync(string userId, PlatformPermission permission,
            PermissionScope scope = PermissionScope.Organization, Guid? scopeId = null,
            CancellationToken cancellationToken = default) => Task.FromResult(true);
        public Task EnsureAsync(string userId, PlatformPermission permission,
            PermissionScope scope = PermissionScope.Organization, Guid? scopeId = null,
            CancellationToken cancellationToken = default) => Task.CompletedTask;
    }

    private sealed class SilentRealtime : IBoardRealtimeNotifier
    {
        public Task BoardChangedAsync(Guid boardId, string changeType, Guid? workItemId = null, CancellationToken ct = default)
            => Task.CompletedTask;
    }

    private sealed class Tenant(Guid id) : IOrganizationContext { public Guid? OrganizationId => id; }
}

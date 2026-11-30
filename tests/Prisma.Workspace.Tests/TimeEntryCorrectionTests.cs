using Microsoft.EntityFrameworkCore;
using Prisma.Workspace.Application.Common.Exceptions;
using Prisma.Workspace.Application.Features.MeTime.Queries;
using Prisma.Workspace.Application.Features.TimeEntries.Commands;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Entities;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Domain.Exceptions;
using Prisma.Workspace.Infrastructure.Persistence;
using Prisma.Workspace.Infrastructure.Repositories;

namespace Prisma.Workspace.Tests;

/// <summary>
/// Corrigir e excluir o próprio apontamento (time-tracking.md, "Alteração, exclusão e aprovação").
/// </summary>
public class TimeEntryCorrectionTests
{
    private static readonly DateTimeOffset Nine = DateTimeOffset.Parse("2026-10-16T09:00:00-03:00");

    [Fact]
    public async Task OwnerReducesTheHoursOfTheDay()
    {
        await using var f = await Fixture.CreateAsync();
        var daily = new GetMyDailyByTaskQueryHandler(f.Entries);
        var before = Assert.Single(await daily.Handle(new("actor", new(2026, 10, 16)), default));
        Assert.Equal(6 * 3600, before.Seconds);
        Assert.Equal(f.EntryId, Assert.Single(before.Entries).Id);

        await f.Update().Handle(new(f.EntryId, "actor", Nine, Nine.AddHours(2), "Corrigido"), default);

        f.Db.ChangeTracker.Clear();
        var after = Assert.Single(await daily.Handle(new("actor", new(2026, 10, 16)), default));
        Assert.Equal(2 * 3600, after.Seconds);
        Assert.Equal("Corrigido", Assert.Single(after.Entries).Note);
    }

    [Fact]
    public async Task OwnerDeletesOnlyTheChosenEntry()
    {
        await using var f = await Fixture.CreateAsync();
        await f.Delete().Handle(new(f.EntryId, "actor"), default);
        var left = Assert.Single(await f.Db.TimeEntries.ToListAsync());
        Assert.Equal("other", left.UserId);
    }

    [Fact]
    public async Task EntryOfAnotherPersonAnswersNotFoundAndStaysIntact()
    {
        await using var f = await Fixture.CreateAsync();
        await Assert.ThrowsAsync<NaoEncontradoException>(() =>
            f.Update().Handle(new(f.OtherEntryId, "actor", Nine, Nine.AddHours(1), null), default));
        await Assert.ThrowsAsync<NaoEncontradoException>(() => f.Delete().Handle(new(f.OtherEntryId, "actor"), default));
        var other = await f.Db.TimeEntries.SingleAsync(x => x.Id == f.OtherEntryId);
        Assert.Equal(4 * 3600, other.DurationSeconds);
    }

    [Fact]
    public async Task LosingAccessToTheProjectBlocksCorrectionAndDeletion()
    {
        await using var f = await Fixture.CreateAsync();
        f.Access.Allowed = false;
        await Assert.ThrowsAsync<NaoEncontradoException>(() =>
            f.Update().Handle(new(f.EntryId, "actor", Nine, Nine.AddHours(1), null), default));
        await Assert.ThrowsAsync<NaoEncontradoException>(() => f.Delete().Handle(new(f.EntryId, "actor"), default));
        Assert.Equal(2, await f.Db.TimeEntries.CountAsync());
    }

    [Fact]
    public async Task RunningTimerIsNeitherCorrectedNorDeleted()
    {
        await using var f = await Fixture.CreateAsync();
        var running = TimeEntry.IniciarAgora(f.ItemId, "actor", null);
        await f.Entries.AddAsync(running);
        await Assert.ThrowsAsync<DomainException>(() =>
            f.Update().Handle(new(running.Id, "actor", Nine, Nine.AddHours(1), null), default));
        await Assert.ThrowsAsync<DomainException>(() => f.Delete().Handle(new(running.Id, "actor"), default));
        Assert.True(running.EstaAberto);
    }

    [Fact]
    public async Task EndMustBeAfterStart()
    {
        await using var f = await Fixture.CreateAsync();
        Assert.False(new UpdateTimeEntryCommandValidator().Validate(
            new UpdateTimeEntryCommand(f.EntryId, "actor", Nine, Nine, null)).IsValid);
        await Assert.ThrowsAsync<DomainException>(() =>
            f.Update().Handle(new(f.EntryId, "actor", Nine, Nine, null), default));
    }

    private sealed class Fixture : IAsyncDisposable
    {
        public AppDbContext Db { get; private set; } = null!;
        public Guid EntryId { get; private set; }
        public Guid OtherEntryId { get; private set; }
        public Guid ItemId { get; private set; }
        public AccessFake Access { get; } = new();
        public TimeEntryRepository Entries => new(Db);

        public UpdateTimeEntryCommandHandler Update() =>
            new(Entries, new WorkItemRepository(Db), Access, new PermissionFake());
        public DeleteTimeEntryCommandHandler Delete() =>
            new(Entries, new WorkItemRepository(Db), Access, new PermissionFake());

        public static async Task<Fixture> CreateAsync()
        {
            var org = Guid.NewGuid();
            var f = new Fixture
            {
                Db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
                    .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options, new Tenant(org)),
            };
            var project = Project.Criar("QA", "Oficina", "actor", WorkNature.Project, WorkType.Development);
            project.OrganizationId = org;
            var board = new Board { Id = Guid.NewGuid(), OrganizationId = org, ProjectId = project.Id,
                Project = project, OwnerId = "actor", Name = "Quadro", CreatedAt = DateTimeOffset.UtcNow };
            var item = new WorkItem { Id = Guid.NewGuid(), BoardId = board.Id, Board = board, Title = "Tarefa",
                CreatedAt = DateTimeOffset.UtcNow, UpdatedAt = DateTimeOffset.UtcNow };
            var entry = TimeEntry.Manual(item.Id, "actor", Nine, Nine.AddHours(6), "Ajuste manual");
            var other = TimeEntry.Manual(item.Id, "other", Nine, Nine.AddHours(4), null);
            entry.WorkItem = item;
            other.WorkItem = item;
            f.Db.AddRange(new Organization { Id = org, Name = "Oficina", Slug = org.ToString("N") },
                project, board, item, entry, other);
            await f.Db.SaveChangesAsync();
            f.Db.ChangeTracker.Clear();
            (f.EntryId, f.OtherEntryId, f.ItemId) = (entry.Id, other.Id, item.Id);
            return f;
        }

        public ValueTask DisposeAsync() => Db.DisposeAsync();
    }

    private sealed class AccessFake : IProjectAccessService
    {
        public bool Allowed { get; set; } = true;
        public Task<ProjectRole?> GetRoleAsync(Guid projectId, string userId, CancellationToken cancellationToken = default)
            => Task.FromResult<ProjectRole?>(Allowed ? ProjectRole.Member : null);
        public Task EnsureAtLeastAsync(Guid projectId, string userId, ProjectRole minimumRole,
            CancellationToken cancellationToken = default)
            => Allowed ? Task.CompletedTask : throw new NaoEncontradoException("Projeto");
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

    private sealed class Tenant(Guid id) : IOrganizationContext { public Guid? OrganizationId => id; }
}

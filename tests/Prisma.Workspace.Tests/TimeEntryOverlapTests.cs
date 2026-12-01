using Microsoft.EntityFrameworkCore;
using Prisma.Workspace.Application.Common.Exceptions;
using Prisma.Workspace.Application.Features.TimeEntries.Commands;
using Prisma.Workspace.Application.Features.TimeEntries.Dtos;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Entities;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Domain.Exceptions;
using Prisma.Workspace.Infrastructure.Persistence;
using Prisma.Workspace.Infrastructure.Repositories;

namespace Prisma.Workspace.Tests;

/// <summary>
/// A pessoa não tem períodos sobrepostos (time-tracking.md, "Sobreposição e limite diário").
/// </summary>
public class TimeEntryOverlapTests
{
    private static readonly DateTimeOffset Nine = At("09:00");

    [Theory]
    [InlineData("09:30", "10:30")] // atravessa o fim
    [InlineData("08:30", "09:30")] // atravessa o início
    [InlineData("09:10", "09:20")] // por dentro
    [InlineData("08:00", "11:00")] // por fora
    [InlineData("09:00", "10:00")] // idêntico
    public async Task ManualEntryOverAnotherIsRefusedAndNothingIsSaved(string start, string end)
    {
        await using var f = await Fixture.CreateAsync();
        await f.ManualAsync("09:00", "10:00");

        var error = await Assert.ThrowsAsync<DomainException>(() => f.ManualAsync(start, end));

        Assert.Equal("Este período se sobrepõe ao seu apontamento na tarefa \"Tarefa A\", de 16/10/2026 09:00 às 10:00. "
            + "Escolha outro horário ou corrija esse apontamento.", error.Message);
        Assert.Equal(3600, Assert.Single(await f.SavedAsync()).DurationSeconds);
    }

    [Fact]
    public async Task EndEqualToTheStartOfTheNextIsAllowed()
    {
        await using var f = await Fixture.CreateAsync();
        await f.ManualAsync("09:00", "10:00");
        await f.ManualAsync("10:00", "11:00");
        await f.ManualAsync("08:00", "09:00");
        Assert.Equal(3 * 3600, (await f.SavedAsync()).Sum(entry => entry.DurationSeconds));
    }

    [Fact]
    public async Task OffsetsAreComparedAsInstantsAndShownInBrasilia()
    {
        await using var f = await Fixture.CreateAsync();
        await f.ManualAsync("09:00", "10:00:30");

        var error = await Assert.ThrowsAsync<DomainException>(() => f.ManualAsync(
            DateTimeOffset.Parse("2026-10-16T21:30:00+09:00"), DateTimeOffset.Parse("2026-10-16T12:45:00Z")));
        Assert.Contains("de 16/10/2026 09:00 às 10:00:30.", error.Message);
        // 09:00 em UTC são 06:00 em Brasília: mesmo relógio, outro instante.
        await f.ManualAsync(DateTimeOffset.Parse("2026-10-16T09:00:00Z"), DateTimeOffset.Parse("2026-10-16T10:00:00Z"));
    }

    [Fact]
    public async Task PeriodCrossingMidnightConflictsOnTheNextDay()
    {
        await using var f = await Fixture.CreateAsync();
        await f.ManualAsync(At("23:30"), At("23:30").AddHours(1));
        var error = await Assert.ThrowsAsync<DomainException>(() =>
            f.ManualAsync(At("23:30").AddMinutes(45), At("23:30").AddHours(2)));
        Assert.Contains("de 16/10/2026 23:30 a 17/10/2026 00:30.", error.Message);
    }

    [Fact]
    public async Task AnotherProjectOfTheOrganizationConflictsButAnotherPersonDoesNot()
    {
        await using var f = await Fixture.CreateAsync();
        await f.ManualAsync("09:00", "10:00");
        await Assert.ThrowsAsync<DomainException>(() => f.ManualAsync("09:30", "10:30", f.ItemB));
        await f.Create().Handle(new(f.ItemA, "other", Nine, Nine.AddHours(1), null), default);
        Assert.Equal(2, (await f.SavedAsync()).Count);
    }

    [Fact]
    public async Task ArchivedProjectStillCountsAsWorkedTime()
    {
        await using var f = await Fixture.CreateAsync();
        await f.ManualAsync("09:00", "10:00", f.ItemB);
        (await f.Db.Projects.SingleAsync(x => x.Id == f.ProjectB)).IsArchived = true;
        await f.Db.SaveChangesAsync();
        await Assert.ThrowsAsync<DomainException>(() => f.ManualAsync("09:30", "10:30"));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task TaskAndTimeAreHiddenFromWhoCannotSeeTheTask(bool byProject)
    {
        await using var f = await Fixture.CreateAsync();
        await f.ManualAsync("09:00", "10:00", f.ItemB);
        if (byProject) f.Access.Denied.Add(f.ProjectB);
        else f.Permissions.Denied.Add(f.ItemB);

        var error = await Assert.ThrowsAsync<DomainException>(() => f.ManualAsync("09:30", "10:30"));
        Assert.Equal("Este período se sobrepõe a outro apontamento seu. Escolha outro horário.", error.Message);
    }

    [Fact]
    public async Task EditingDoesNotConflictWithItselfButConflictsWithOthers()
    {
        await using var f = await Fixture.CreateAsync();
        var entry = await f.ManualAsync("09:00", "10:00");
        await f.ManualAsync("11:00", "12:00", f.ItemB);

        await f.UpdateAsync(entry.Id, "09:30", "11:00");
        foreach (var (start, end) in new[] { ("09:30", "11:01"), ("10:30", "12:30"), ("11:10", "11:20"), ("11:59", "13:00") })
        {
            f.Db.ChangeTracker.Clear();
            var error = await Assert.ThrowsAsync<DomainException>(() => f.UpdateAsync(entry.Id, start, end));
            Assert.Contains("\"Tarefa B\", de 16/10/2026 11:00 às 12:00.", error.Message);
        }

        var saved = (await f.SavedAsync()).Single(x => x.Id == entry.Id);
        Assert.Equal((At("09:30"), At("11:00")), (saved.StartedAt, saved.EndedAt!.Value));
    }

    [Fact]
    public async Task EntriesThatAlreadyOverlapCanShrinkButNotGrowTheOverlap()
    {
        await using var f = await Fixture.CreateAsync();
        var old = await f.SeedAsync("09:00", "11:00");
        await f.SeedAsync("10:00", "12:00");

        await f.UpdateAsync(old, "09:00", "11:00", "Só a observação");
        await f.UpdateAsync(old, "09:00", "10:30");
        await Assert.ThrowsAsync<DomainException>(() => f.UpdateAsync(old, "09:00", "10:31"));
        f.Db.ChangeTracker.Clear();
        await f.UpdateAsync(old, "08:00", "10:00");
        await Assert.ThrowsAsync<DomainException>(() => f.UpdateAsync(old, "08:00", "10:30"));
        Assert.Equal(2, (await f.SavedAsync()).Count);
    }

    [Fact]
    public async Task RunningTimerBlocksFromItsStartOnwards()
    {
        await using var f = await Fixture.CreateAsync();
        var start = DateTimeOffset.UtcNow.AddHours(-1);
        await f.SeedTimerAsync(start);

        foreach (var from in new[] { start.AddMinutes(-1), start.AddMinutes(10), start.AddDays(1) })
        {
            var error = await Assert.ThrowsAsync<DomainException>(() => f.ManualAsync(from, from.AddMinutes(5)));
            Assert.Contains("cronômetro em andamento na tarefa \"Tarefa A\"", error.Message);
            Assert.Contains("Pare o cronômetro", error.Message);
        }

        await f.ManualAsync(start.AddHours(-1), start);
        Assert.Equal(2, (await f.SavedAsync()).Count);
    }

    [Fact]
    public async Task SwitchingTasksClosesThePreviousTimerAtTheSameInstant()
    {
        await using var f = await Fixture.CreateAsync();
        var previous = await f.SeedTimerAsync(DateTimeOffset.UtcNow.AddHours(-1));

        var current = await f.Start().Handle(new(f.ItemB, "actor", null), default);

        var saved = await f.SavedAsync();
        Assert.Equal(current.StartedAt, saved.Single(x => x.Id == previous).EndedAt);
        Assert.Equal(current.Id, Assert.Single(saved, x => x.EstaAberto).Id);
        Assert.Equal(current.Id, (await f.Start().Handle(new(f.ItemB, "actor", null), default)).Id);
    }

    [Fact]
    public async Task TimerDoesNotStartInsideAnEntryAndThePreviousKeepsRunning()
    {
        await using var f = await Fixture.CreateAsync();
        var now = DateTimeOffset.UtcNow;
        await f.SeedAsync(now.AddMinutes(-5), now.AddHours(1));
        var previous = await f.SeedTimerAsync(now.AddHours(-1));

        var error = await Assert.ThrowsAsync<DomainException>(() => f.Start().Handle(new(f.ItemB, "actor", null), default));

        Assert.StartsWith("O horário atual se sobrepõe ao seu apontamento na tarefa \"Tarefa A\"", error.Message);
        Assert.Equal(previous, Assert.Single(await f.SavedAsync(), x => x.EstaAberto).Id);
    }

    [Fact]
    public async Task StoppingKeepsOnlyTheFreePartsAndLosesNoTime()
    {
        await using var f = await Fixture.CreateAsync();
        var start = DateTimeOffset.UtcNow.AddHours(-4);
        var timer = await f.SeedTimerAsync(start, "Suporte");
        await f.SeedAsync(start.AddHours(1), start.AddHours(2));
        await f.SeedAsync(start.AddMinutes(90), start.AddMinutes(150)); // sobreposto ao anterior
        await f.SeedAsync(start.AddHours(3), start.AddHours(3.5), "other");

        var stopped = await f.Stop().Handle(new(null, "actor", null), default);

        Assert.Equal(timer, stopped.Id);
        var parts = (await f.SavedAsync()).Where(x => x.Note == "Suporte").OrderBy(x => x.StartedAt).ToList();
        Assert.Equal(2, parts.Count);
        Assert.Equal((timer, start, start.AddHours(1)), (parts[0].Id, parts[0].StartedAt, parts[0].EndedAt!.Value));
        Assert.Equal(start.AddMinutes(150), parts[1].StartedAt);
        Assert.InRange(parts[1].EndedAt!.Value, start.AddHours(4), start.AddHours(4).AddMinutes(1));
        Assert.All(parts, part => Assert.False(part.IsManual || part.EstaAberto || part.WorkItemId != f.ItemA));
    }

    [Fact]
    public async Task StoppingATimerFullyCoveredClosesItWithoutCountingTwice()
    {
        await using var f = await Fixture.CreateAsync();
        var now = DateTimeOffset.UtcNow;
        await f.SeedTimerAsync(now.AddMinutes(-30));
        await f.SeedAsync(now.AddHours(-1), now.AddHours(1));

        var stopped = await f.Stop().Handle(new(null, "actor", "Nota"), default);

        Assert.Equal(0, stopped.DurationSeconds);
        Assert.Equal("Nota", stopped.Note);
        Assert.DoesNotContain(await f.SavedAsync(), x => x.EstaAberto);
    }

    [Fact]
    public async Task StoppingWithoutConflictKeepsTheWholeInterval()
    {
        await using var f = await Fixture.CreateAsync();
        var start = DateTimeOffset.UtcNow.AddHours(-1);
        await f.SeedAsync(start.AddHours(-1), start);
        await f.SeedTimerAsync(start);
        var stopped = await f.Stop().Handle(new(f.ItemA, "actor", null), default);
        Assert.Equal(start, stopped.StartedAt);
        Assert.InRange(stopped.DurationSeconds!.Value, 3600, 3660);
        Assert.Equal(2, (await f.SavedAsync()).Count);
    }

    private static DateTimeOffset At(string time) => DateTimeOffset.Parse($"2026-10-16T{time}-03:00");

    private sealed class Fixture : IAsyncDisposable
    {
        public AppDbContext Db { get; private set; } = null!;
        public Guid ItemA { get; private set; }
        public Guid ItemB { get; private set; }
        public Guid ProjectB { get; private set; }
        public AccessFake Access { get; } = new();
        public PermissionFake Permissions { get; } = new();
        private TimeEntryRepository Entries => new(Db);
        private WorkItemRepository Items => new(Db);

        public CreateManualTimeEntryCommandHandler Create() => new(Entries, Items, Access, Permissions);
        public StartTimerCommandHandler Start() => new(Entries, Items, Access, Permissions);
        public StopTimerCommandHandler Stop() => new(Entries);

        public Task<TimeEntryDto> ManualAsync(string start, string end, Guid? item = null) =>
            ManualAsync(At(start), At(end), item);
        public Task<TimeEntryDto> ManualAsync(DateTimeOffset start, DateTimeOffset end, Guid? item = null) =>
            Create().Handle(new(item ?? ItemA, "actor", start, end, null), default);
        public Task<TimeEntryDto> UpdateAsync(Guid id, string start, string end, string? note = null) =>
            new UpdateTimeEntryCommandHandler(Entries, Items, Access, Permissions)
                .Handle(new(id, "actor", At(start), At(end), note), default);

        /// <summary>Grava direto, como os dados anteriores à regra.</summary>
        public Task<Guid> SeedAsync(string start, string end) => SeedAsync(At(start), At(end));
        public Task<Guid> SeedAsync(DateTimeOffset start, DateTimeOffset end, string user = "actor") =>
            SeedAsync(TimeEntry.Manual(ItemA, user, start, end, null));
        public Task<Guid> SeedTimerAsync(DateTimeOffset start, string? note = null) =>
            SeedAsync(TimeEntry.IniciarAgora(ItemA, "actor", note, start));
        private async Task<Guid> SeedAsync(TimeEntry entry)
        {
            Db.TimeEntries.Add(entry);
            await Db.SaveChangesAsync();
            Db.ChangeTracker.Clear();
            return entry.Id;
        }

        public Task<List<TimeEntry>> SavedAsync() => Db.TimeEntries.AsNoTracking().ToListAsync();

        public static async Task<Fixture> CreateAsync()
        {
            var org = Guid.NewGuid();
            var f = new Fixture
            {
                Db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
                    .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options, new Tenant(org)),
            };
            f.Db.Add(new Organization { Id = org, Name = "Oficina", Slug = org.ToString("N") });
            (f.ItemA, _) = f.AddTask(org, "QA", "Tarefa A");
            (f.ItemB, f.ProjectB) = f.AddTask(org, "QB", "Tarefa B");
            await f.Db.SaveChangesAsync();
            f.Db.ChangeTracker.Clear();
            return f;
        }

        private (Guid Item, Guid Project) AddTask(Guid org, string key, string title)
        {
            var project = Project.Criar(key, key, "actor", WorkNature.Project, WorkType.Development);
            project.OrganizationId = org;
            var board = new Board { Id = Guid.NewGuid(), OrganizationId = org, ProjectId = project.Id,
                Project = project, OwnerId = "actor", Name = "Quadro", CreatedAt = DateTimeOffset.UtcNow };
            var item = new WorkItem { Id = Guid.NewGuid(), BoardId = board.Id, Board = board, Title = title,
                CreatedAt = DateTimeOffset.UtcNow, UpdatedAt = DateTimeOffset.UtcNow };
            Db.AddRange(project, board, item);
            return (item.Id, project.Id);
        }

        public ValueTask DisposeAsync() => Db.DisposeAsync();
    }

    private sealed class AccessFake : IProjectAccessService
    {
        public HashSet<Guid> Denied { get; } = [];
        public Task<ProjectRole?> GetRoleAsync(Guid projectId, string userId, CancellationToken cancellationToken = default)
            => Task.FromResult<ProjectRole?>(Denied.Contains(projectId) ? null : ProjectRole.Member);
        public Task EnsureAtLeastAsync(Guid projectId, string userId, ProjectRole minimumRole,
            CancellationToken cancellationToken = default)
            => Denied.Contains(projectId) ? throw new NaoEncontradoException("Projeto") : Task.CompletedTask;
    }

    private sealed class PermissionFake : IPermissionService
    {
        public HashSet<Guid> Denied { get; } = [];
        public Task<bool> HasAsync(string userId, PlatformPermission permission,
            PermissionScope scope = PermissionScope.Organization, Guid? scopeId = null,
            CancellationToken cancellationToken = default) => Task.FromResult(!Denied.Contains(scopeId ?? Guid.Empty));
        public Task EnsureAsync(string userId, PlatformPermission permission,
            PermissionScope scope = PermissionScope.Organization, Guid? scopeId = null,
            CancellationToken cancellationToken = default) => Task.CompletedTask;
    }

    private sealed class Tenant(Guid id) : IOrganizationContext { public Guid? OrganizationId => id; }
}

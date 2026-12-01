using System.Data;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Entities;
using Prisma.Workspace.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Prisma.Workspace.Infrastructure.Repositories;

/// <summary>
/// Implementacao do repositorio de lancamentos de tempo usando EF Core.
/// </summary>
public class TimeEntryRepository : ITimeEntryRepository
{
    private readonly AppDbContext _context;

    public TimeEntryRepository(AppDbContext context)
    {
        _context = context;
    }

    public async Task<T> ExecuteExclusiveAsync<T>(
        string userId,
        Func<CancellationToken, Task<T>> action,
        CancellationToken cancellationToken = default)
    {
        // O provider em memória serve somente aos testes de regras, sem garantia de concorrência.
        if (!_context.Database.IsRelational()) return await action(cancellationToken);

        return await _context.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            _context.ChangeTracker.Clear();
            await using var transaction = await _context.Database.BeginTransactionAsync(
                IsolationLevel.ReadCommitted, cancellationToken);
            // Trava a linha da pessoa: serializa só as horas dela, mesmo quando ainda não há apontamento.
            await _context.Users.FromSqlInterpolated(
                    $"SELECT * FROM [AspNetUsers] WITH (UPDLOCK, HOLDLOCK) WHERE [Id] = {userId}")
                .AsNoTracking().SingleOrDefaultAsync(cancellationToken);

            var result = await action(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return result;
        });
    }

    public async Task<IReadOnlyList<TimeEntry>> GetOverlappingAsync(
        string userId,
        DateTimeOffset from,
        DateTimeOffset to,
        CancellationToken cancellationToken = default)
    {
        return await _context.TimeEntries
            .AsNoTracking()
            .Include(t => t.WorkItem).ThenInclude(w => w.Board)
            .Where(t => t.UserId == userId && t.StartedAt < to
                && (t.EndedAt == null || (t.EndedAt > from && t.EndedAt > t.StartedAt)))
            .OrderBy(t => t.StartedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<TimeEntry?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return await _context.TimeEntries
            .FirstOrDefaultAsync(t => t.Id == id, cancellationToken);
    }

    public async Task<TimeEntry?> GetRunningByUserAsync(
        string userId,
        CancellationToken cancellationToken = default)
    {
        return await _context.TimeEntries
            .AsNoTracking()
            .Where(t => t.UserId == userId && t.EndedAt == null)
            .OrderByDescending(t => t.StartedAt)
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<TimeEntry>> GetByWorkItemIdAsync(
        Guid workItemId,
        CancellationToken cancellationToken = default)
    {
        return await _context.TimeEntries
            .AsNoTracking()
            .Where(t => t.WorkItemId == workItemId)
            .OrderByDescending(t => t.StartedAt)
            .ToListAsync(cancellationToken);
    }

    public async Task<TimeEntry> AddAsync(TimeEntry timeEntry, CancellationToken cancellationToken = default)
    {
        await _context.TimeEntries.AddAsync(timeEntry, cancellationToken);
        await _context.SaveChangesAsync(cancellationToken);
        return timeEntry;
    }

    public async Task UpdateAsync(TimeEntry timeEntry, CancellationToken cancellationToken = default)
    {
        _context.TimeEntries.Update(timeEntry);
        await _context.SaveChangesAsync(cancellationToken);
    }

    public async Task DeleteAsync(TimeEntry timeEntry, CancellationToken cancellationToken = default)
    {
        _context.TimeEntries.Remove(timeEntry);
        await _context.SaveChangesAsync(cancellationToken);
    }

    public async Task<int> GetTotalSecondsByWorkItemIdAsync(
        Guid workItemId,
        CancellationToken cancellationToken = default)
    {
        var entries = await _context.TimeEntries
            .AsNoTracking()
            .Where(t => t.WorkItemId == workItemId)
            .ToListAsync(cancellationToken);

        return SumDurations(entries);
    }

    public async Task<int> GetTotalSecondsByUserIdAsync(
        string userId,
        CancellationToken cancellationToken = default)
    {
        var entries = await _context.TimeEntries
            .AsNoTracking()
            .Where(t => t.UserId == userId && !t.WorkItem.Board.Project.IsArchived)
            .ToListAsync(cancellationToken);

        return SumDurations(entries);
    }

    public async Task<int> GetTotalSecondsByBoardIdAsync(
        Guid boardId,
        CancellationToken cancellationToken = default)
    {
        var entries = await _context.TimeEntries
            .AsNoTracking()
            .Where(t => t.WorkItem.BoardId == boardId)
            .ToListAsync(cancellationToken);

        return SumDurations(entries);
    }

    public async Task<IReadOnlyList<TimeEntry>> GetByUserInRangeAsync(
        string userId,
        DateTimeOffset fromInclusive,
        DateTimeOffset toExclusive,
        CancellationToken cancellationToken = default)
    {
        return await _context.TimeEntries
            .AsNoTracking()
            .Where(t => t.UserId == userId && t.StartedAt < toExclusive && (t.EndedAt == null || t.EndedAt > fromInclusive)
                && !t.WorkItem.Board.Project.IsArchived)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<TimeEntry>> GetByUserInRangeWithWorkItemAsync(
        string userId,
        DateTimeOffset fromInclusive,
        DateTimeOffset toExclusive,
        CancellationToken cancellationToken = default)
    {
        return await _context.TimeEntries
            .AsNoTracking()
            .Include(t => t.WorkItem)
            .Where(t => t.UserId == userId && t.StartedAt < toExclusive && (t.EndedAt == null || t.EndedAt > fromInclusive)
                && !t.WorkItem.Board.Project.IsArchived)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<TimeEntry>> GetByUsersInRangeAsync(
        IReadOnlyCollection<string> userIds,
        DateTimeOffset fromInclusive,
        DateTimeOffset toExclusive,
        CancellationToken cancellationToken = default)
    {
        return await _context.TimeEntries
            .AsNoTracking()
            .Where(t => userIds.Contains(t.UserId) && t.StartedAt >= fromInclusive && t.StartedAt < toExclusive
                && !t.WorkItem.Board.Project.IsArchived)
            .ToListAsync(cancellationToken);
    }

    private static int SumDurations(IEnumerable<TimeEntry> entries)
    {
        var now = DateTimeOffset.UtcNow;
        return entries.Sum(entry =>
        {
            var endedAt = entry.EndedAt ?? now;
            return Math.Max(0, (int)(endedAt - entry.StartedAt).TotalSeconds);
        });
    }
}

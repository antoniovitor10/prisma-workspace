using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Entities;

namespace Prisma.Workspace.Application.Features.TimeEntries;

/// <summary>Fecha o cronômetro sem contar duas vezes o que a pessoa já apontou no mesmo período.</summary>
internal static class RunningTimerCloser
{
    public static async Task CloseAsync(
        TimeEntry timer,
        DateTimeOffset now,
        string? note,
        ITimeEntryRepository timeEntries,
        CancellationToken cancellationToken)
    {
        var overlapping = await timeEntries.GetOverlappingAsync(timer.UserId, timer.StartedAt, now, cancellationToken);
        var occupied = overlapping.Where(entry => !entry.EstaAberto)
            .Select(entry => (entry.StartedAt, entry.EndedAt!.Value));

        var remaining = timer.Encerrar(now, occupied, note);
        await timeEntries.UpdateAsync(timer, cancellationToken);
        foreach (var entry in remaining) await timeEntries.AddAsync(entry, cancellationToken);
    }
}

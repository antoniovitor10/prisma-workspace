using System.Globalization;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Authorization;
using Prisma.Workspace.Domain.Entities;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Domain.Exceptions;

namespace Prisma.Workspace.Application.Features.TimeEntries;

/// <summary>
/// A pessoa não tem dois períodos de trabalho no mesmo instante, em nenhum projeto da organização.
/// Fim igual ao início do próximo não é sobreposição. Chamar dentro de
/// <see cref="ITimeEntryRepository.ExecuteExclusiveAsync{T}"/>.
/// </summary>
internal static class TimeEntryOverlapGuard
{
    /// <summary>Recusa o período que ocupa tempo de outro apontamento ou do cronômetro em andamento da pessoa.</summary>
    public static async Task EnsureFreeAsync(
        string userId,
        DateTimeOffset from,
        DateTimeOffset to,
        Guid? ignoredEntryId,
        ITimeEntryRepository timeEntries,
        IProjectAccessService projectAccess,
        IPermissionService permissions,
        CancellationToken cancellationToken)
    {
        var overlapping = await timeEntries.GetOverlappingAsync(userId, from, to, cancellationToken);
        await RejectAsync("Este período", userId, overlapping.Where(entry => entry.Id != ignoredEntryId).ToList(),
            projectAccess, permissions, cancellationToken);
    }

    /// <summary>
    /// Recusa iniciar o cronômetro dentro de um apontamento já lançado. O cronômetro anterior não conta:
    /// trocar de tarefa o encerra no mesmo instante.
    /// </summary>
    public static async Task EnsureTimerCanStartAsync(
        string userId,
        DateTimeOffset now,
        ITimeEntryRepository timeEntries,
        IProjectAccessService projectAccess,
        IPermissionService permissions,
        CancellationToken cancellationToken)
    {
        var overlapping = await timeEntries.GetOverlappingAsync(userId, now, now.AddTicks(1), cancellationToken);
        await RejectAsync("O horário atual", userId, overlapping.Where(entry => !entry.EstaAberto).ToList(),
            projectAccess, permissions, cancellationToken);
    }

    private static async Task RejectAsync(
        string subject,
        string userId,
        IReadOnlyList<TimeEntry> conflicts,
        IProjectAccessService projectAccess,
        IPermissionService permissions,
        CancellationToken cancellationToken)
    {
        if (conflicts.Count == 0) return;

        // A tarefa e o horário só aparecem para quem ainda pode ver a tarefa.
        foreach (var conflict in conflicts)
        {
            if (!await CanViewAsync(conflict, userId, projectAccess, permissions, cancellationToken)) continue;
            throw new DomainException(conflict.EstaAberto
                ? $"{subject} se sobrepõe ao seu cronômetro em andamento na tarefa \"{conflict.WorkItem.Title}\", "
                    + $"iniciado em {Moment(conflict.StartedAt)}. Pare o cronômetro ou escolha um horário anterior."
                : $"{subject} se sobrepõe ao seu apontamento na tarefa \"{conflict.WorkItem.Title}\", "
                    + $"de {Period(conflict.StartedAt, conflict.EndedAt!.Value)}. "
                    + "Escolha outro horário ou corrija esse apontamento.");
        }

        throw new DomainException($"{subject} se sobrepõe a outro apontamento seu. Escolha outro horário.");
    }

    private static async Task<bool> CanViewAsync(
        TimeEntry entry,
        string userId,
        IProjectAccessService projectAccess,
        IPermissionService permissions,
        CancellationToken cancellationToken) =>
        await projectAccess.GetRoleAsync(entry.WorkItem.Board.ProjectId, userId, cancellationToken) is not null
        && await permissions.HasAsync(
            userId, PlatformPermission.View, PermissionScope.WorkItem, entry.WorkItemId, cancellationToken);

    private static string Period(DateTimeOffset startedAt, DateTimeOffset endedAt) =>
        TimeTrackingDay.Date(startedAt) == TimeTrackingDay.Date(endedAt)
            ? $"{Moment(startedAt)} às {Time(endedAt)}"
            : $"{Moment(startedAt)} a {Moment(endedAt)}";

    private static string Moment(DateTimeOffset instant) =>
        TimeTrackingDay.Local(instant).ToString("dd/MM/yyyy", CultureInfo.InvariantCulture) + " " + Time(instant);

    /// <summary>Com os segundos quando existem: o cronômetro os grava e eles explicam o conflito na borda.</summary>
    private static string Time(DateTimeOffset instant)
    {
        var local = TimeTrackingDay.Local(instant);
        return local.ToString(local.Second == 0 ? "HH:mm" : "HH:mm:ss", CultureInfo.InvariantCulture);
    }
}

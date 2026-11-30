using Prisma.Workspace.Application.Common.Exceptions;
using Prisma.Workspace.Application.Features.WorkItems;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Authorization;
using Prisma.Workspace.Domain.Entities;
using Prisma.Workspace.Domain.Enums;

namespace Prisma.Workspace.Application.Features.TimeEntries;

/// <summary>
/// Só o dono altera ou exclui o lançamento, e com o mesmo acesso exigido para lançar.
/// Lançamento de outra pessoa responde como inexistente.
/// </summary>
internal static class OwnTimeEntryGuard
{
    public static async Task<TimeEntry> GetAsync(
        Guid id,
        string userId,
        ITimeEntryRepository timeEntries,
        IWorkItemRepository workItems,
        IProjectAccessService projectAccess,
        IPermissionService permissions,
        CancellationToken cancellationToken)
    {
        var entry = await timeEntries.GetByIdAsync(id, cancellationToken);
        if (entry is null || entry.UserId != userId) throw new NaoEncontradoException("Lançamento");

        var item = await workItems.GetByIdAsync(entry.WorkItemId, cancellationToken)
            ?? throw new NaoEncontradoException("Tarefa");
        await WorkItemAccessGuard.EnsureAsync(
            item, userId, ProjectRole.Member, PlatformPermission.Edit,
            projectAccess, permissions, cancellationToken);
        return entry;
    }
}

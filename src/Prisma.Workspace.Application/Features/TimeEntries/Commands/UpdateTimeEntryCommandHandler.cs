using Prisma.Workspace.Application.Features.TimeEntries.Dtos;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Entities;
using MediatR;

namespace Prisma.Workspace.Application.Features.TimeEntries.Commands;

public class UpdateTimeEntryCommandHandler : IRequestHandler<UpdateTimeEntryCommand, TimeEntryDto>
{
    private readonly ITimeEntryRepository _timeEntries;
    private readonly IWorkItemRepository _workItems;
    private readonly IProjectAccessService _projectAccess;
    private readonly IPermissionService _permissions;

    public UpdateTimeEntryCommandHandler(
        ITimeEntryRepository timeEntries,
        IWorkItemRepository workItems,
        IProjectAccessService projectAccess,
        IPermissionService permissions)
    {
        _timeEntries = timeEntries;
        _workItems = workItems;
        _projectAccess = projectAccess;
        _permissions = permissions;
    }

    public Task<TimeEntryDto> Handle(UpdateTimeEntryCommand request, CancellationToken cancellationToken) =>
        _timeEntries.ExecuteExclusiveAsync(request.UserId, async ct =>
        {
            var entry = await OwnTimeEntryGuard.GetAsync(
                request.Id, request.UserId, _timeEntries, _workItems, _projectAccess, _permissions, ct);

            // Só o tempo acrescentado é verificado: um apontamento antigo já sobreposto continua
            // editável para diminuir a sobreposição ou mudar a observação, mas nunca para aumentá-la.
            foreach (var (from, to) in AddedTime(entry, request))
                await TimeEntryOverlapGuard.EnsureFreeAsync(
                    request.UserId, from, to, entry.Id, _timeEntries, _projectAccess, _permissions, ct);

            entry.Corrigir(request.StartedAt, request.EndedAt, request.Note);
            await _timeEntries.UpdateAsync(entry, ct);
            return entry.ToDto();
        }, cancellationToken);

    /// <summary>Trechos do período novo que o apontamento ainda não ocupava (antes do início e depois do fim).</summary>
    private static IEnumerable<(DateTimeOffset From, DateTimeOffset To)> AddedTime(
        TimeEntry entry, UpdateTimeEntryCommand request)
    {
        if (entry.EndedAt is not { } endedAt) yield break;
        var before = request.EndedAt < entry.StartedAt ? request.EndedAt : entry.StartedAt;
        if (request.StartedAt < before) yield return (request.StartedAt, before);
        var after = request.StartedAt > endedAt ? request.StartedAt : endedAt;
        if (after < request.EndedAt) yield return (after, request.EndedAt);
    }
}

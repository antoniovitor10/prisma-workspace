using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Exceptions;
using MediatR;

namespace Prisma.Workspace.Application.Features.TimeEntries.Commands;

public class DeleteTimeEntryCommandHandler : IRequestHandler<DeleteTimeEntryCommand>
{
    private readonly ITimeEntryRepository _timeEntries;
    private readonly IWorkItemRepository _workItems;
    private readonly IProjectAccessService _projectAccess;
    private readonly IPermissionService _permissions;

    public DeleteTimeEntryCommandHandler(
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

    public async Task Handle(DeleteTimeEntryCommand request, CancellationToken cancellationToken)
    {
        var entry = await OwnTimeEntryGuard.GetAsync(
            request.Id, request.UserId, _timeEntries, _workItems, _projectAccess, _permissions, cancellationToken);

        DomainException.Garantir(!entry.EstaAberto, "Pare o cronômetro antes de excluir este lançamento.");
        await _timeEntries.DeleteAsync(entry, cancellationToken);
    }
}

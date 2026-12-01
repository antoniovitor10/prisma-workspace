using Prisma.Workspace.Application.Features.TimeEntries.Dtos;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Exceptions;
using MediatR;

namespace Prisma.Workspace.Application.Features.TimeEntries.Commands;

public class StopTimerCommandHandler : IRequestHandler<StopTimerCommand, TimeEntryDto>
{
    private readonly ITimeEntryRepository _timeEntries;

    public StopTimerCommandHandler(ITimeEntryRepository timeEntries)
    {
        _timeEntries = timeEntries;
    }

    public Task<TimeEntryDto> Handle(StopTimerCommand request, CancellationToken cancellationToken) =>
        _timeEntries.ExecuteExclusiveAsync(request.UserId, async ct =>
        {
            var running = await _timeEntries.GetRunningByUserAsync(request.UserId, ct);
            DomainException.Garantir(running is not null, "Não existe timer em andamento.");
            DomainException.Garantir(
                !request.WorkItemId.HasValue || running!.WorkItemId == request.WorkItemId.Value,
                "O timer em andamento pertence a outro card.");

            var tracked = await _timeEntries.GetByIdAsync(running!.Id, ct);
            DomainException.Garantir(tracked is not null, "Timer em andamento não encontrado.");

            await RunningTimerCloser.CloseAsync(tracked!, DateTimeOffset.UtcNow, request.Note, _timeEntries, ct);
            return tracked!.ToDto();
        }, cancellationToken);
}

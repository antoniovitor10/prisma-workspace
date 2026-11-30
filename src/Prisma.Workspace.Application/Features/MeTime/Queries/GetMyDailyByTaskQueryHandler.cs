using Prisma.Workspace.Application.Features.MeTime.Dtos;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Application.Features.TimeEntries;
using MediatR;

namespace Prisma.Workspace.Application.Features.MeTime.Queries;

public class GetMyDailyByTaskQueryHandler
    : IRequestHandler<GetMyDailyByTaskQuery, IReadOnlyList<TaskDayTimeDto>>
{
    private readonly ITimeEntryRepository _timeEntries;

    public GetMyDailyByTaskQueryHandler(ITimeEntryRepository timeEntries)
    {
        _timeEntries = timeEntries;
    }

    public async Task<IReadOnlyList<TaskDayTimeDto>> Handle(
        GetMyDailyByTaskQuery request,
        CancellationToken cancellationToken)
    {
        var start = Prisma.Workspace.Application.Features.TimeEntries.TimeTrackingDay.Start(request.Date);
        var end = Prisma.Workspace.Application.Features.TimeEntries.TimeTrackingDay.Start(request.Date.AddDays(1));

        var entries = await _timeEntries.GetByUserInRangeWithWorkItemAsync(
            request.UserId, start, end, cancellationToken);

        var now = DateTimeOffset.UtcNow;
        return entries
            .GroupBy(e => new { e.WorkItemId, Title = e.WorkItem != null ? e.WorkItem.Title : "(tarefa)" })
            .Select(g => new TaskDayTimeDto
            {
                WorkItemId = g.Key.WorkItemId,
                Title = g.Key.Title,
                Seconds = g.Sum(e => Prisma.Workspace.Application.Features.TimeEntries.TimeTrackingDay.SecondsInRange(
                    e.StartedAt, e.EndedAt ?? now, start, end)),
                Entries = g.OrderBy(e => e.StartedAt).Select(e => e.ToDto()).ToList()
            })
            .OrderByDescending(x => x.Seconds)
            .ToList();
    }
}

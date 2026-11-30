using Microsoft.EntityFrameworkCore;
using Prisma.Workspace.Application.Features.MethodGit.Contracts;
using Prisma.Workspace.Application.Features.MethodSecurity;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Entities;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Domain.Services;
using Prisma.Workspace.Infrastructure.Persistence;

namespace Prisma.Workspace.Infrastructure.Services;

public sealed class SprintAutoPlanner(AppDbContext context, IMethodAccessContext? access = null) : ISprintAutoPlanner
{
    public async Task ApplyAsync(
        WorkItem item, Guid? previousStageId, Stage destination, CancellationToken cancellationToken = default)
    {
        // Token do método e integração Git só movem: mudar a sprint exigiria Editar e recusaria o movimento.
        if (access?.Current?.AuthenticationKind
            is MethodAuthenticationKind.MethodToken or MethodAuthenticationKind.IntegrationWorker) return;
        if (item.SprintId.HasValue || destination.Category == StageCategory.Backlog) return;
        // Sem coluna anterior, o item estava só no backlog.
        if (previousStageId.HasValue && !await context.Stages.AsNoTracking().AnyAsync(
                x => x.Id == previousStageId && x.Category == StageCategory.Backlog, cancellationToken)) return;
        if (!await IsBoardCardAsync(item, cancellationToken)) return;

        // O estado funcional vem das datas (D84); a coluna Status não é fonte.
        var today = DateOnly.FromDateTime(DateTimeOffset.UtcNow.UtcDateTime);
        var active = await context.Sprints.AsNoTracking()
            .Where(x => x.ProjectId == destination.ProjectId
                && x.CancelledAt == null && x.CompletedAt == null
                && x.StartDate <= today && x.EndDate >= today)
            .Select(x => x.Id).Take(2).ToListAsync(cancellationToken);
        if (active.Count != 1) return;

        item.SprintId = active[0];
        await PlanDescendantsAsync(item.Id, active[0], cancellationToken);
    }

    private async Task<bool> IsBoardCardAsync(WorkItem item, CancellationToken cancellationToken)
    {
        WorkItemKind? parentKind = item.ParentId is { } parentId
            ? await context.WorkItems.AsNoTracking().Where(x => x.Id == parentId)
                .Select(x => (WorkItemKind?)x.Kind).FirstOrDefaultAsync(cancellationToken)
            : null;
        return WorkItemBoardVisibility.IsBoardCard(item.Kind, parentKind);
    }

    /// <summary>As descendentes ativas acompanham o pai (sprints.md, regra 23).</summary>
    private async Task PlanDescendantsAsync(Guid rootId, Guid sprintId, CancellationToken cancellationToken)
    {
        var visited = new HashSet<Guid> { rootId };
        var level = new List<Guid> { rootId };
        while (level.Count > 0)
        {
            var parents = level;
            var children = await context.WorkItems
                .Where(x => x.ParentId != null && parents.Contains(x.ParentId.Value) && !x.IsArchived)
                .ToListAsync(cancellationToken);
            level = children.Where(x => visited.Add(x.Id)).Select(x => x.Id).ToList();
            foreach (var child in children.Where(x => x.SprintId is null)) child.SprintId = sprintId;
        }
    }
}

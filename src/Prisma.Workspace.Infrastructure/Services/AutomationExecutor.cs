using System.Text.Json;
using Prisma.Workspace.Application.Features.Workflow;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Entities;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Domain.Exceptions;
using Prisma.Workspace.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Prisma.Workspace.Application.Features.MethodGit.Contracts;
using Prisma.Workspace.Application.Features.MethodSecurity;

namespace Prisma.Workspace.Infrastructure.Services;

/// <summary>Executa automações de entrada em etapa com limite, fluxo, WIP e proteção contra ciclos.</summary>
public sealed class AutomationExecutor : IAutomationExecutor
{
    private const int MaxActions = 5;
    private readonly AppDbContext _context;
    private readonly IWorkflowRepository _workflow;
    private readonly IProjectAccessService _projectAccess;
    private readonly IMethodFeatureConfiguration? _methodFeature;
    private readonly IMethodTransitionPolicy? _methodPolicy;
    private readonly ISprintAutoPlanner? _sprintPlanner;

    public AutomationExecutor(AppDbContext context, IWorkflowRepository workflow, IProjectAccessService projectAccess,
        IMethodFeatureConfiguration? methodFeature = null, IMethodTransitionPolicy? methodPolicy = null,
        ISprintAutoPlanner? sprintPlanner = null)
        => (_context, _workflow, _projectAccess, _methodFeature, _methodPolicy, _sprintPlanner)
            = (context, workflow, projectAccess, methodFeature, methodPolicy, sprintPlanner);

    public async Task ExecuteStageEnteredAsync(
        Guid workItemId,
        Guid stageId,
        string actorId,
        CancellationToken ct = default)
    {
        var item = await _context.WorkItems
            .Include(x => x.Board)
            .Include(x => x.Assignees)
            .Include(x => x.WorkItemTags)
            .Include(x => x.StageHistories)
            .FirstOrDefaultAsync(x => x.Id == workItemId, ct);
        if (item is null) return;
        var methodSteps = _methodFeature?.Enabled == true && await _context.Set<MethodProjectSettings>()
            .AnyAsync(x => x.ProjectId == item.Board.ProjectId, ct);

        var currentStageId = stageId;
        var visitedRules = new HashSet<Guid>();
        var visitedStages = new HashSet<Guid> { stageId };
        var processed = 0;
        var hasChanges = false;

        while (processed < MaxActions)
        {
            var rules = await _context.AutomationRules.AsNoTracking()
                .Where(x => x.BoardId == item.BoardId
                    && x.TriggerStageId == currentStageId
                    && x.IsActive)
                .OrderBy(x => x.CreatedAt)
                .ToListAsync(ct);
            var moved = false;

            foreach (var rule in rules.Where(x => visitedRules.Add(x.Id)))
            {
                if (processed >= MaxActions) break;
                processed++;
                var outcome = await ApplyAsync(item, rule, visitedStages, methodSteps, ct);
                if (outcome.Changed)
                {
                    hasChanges = true;
                    _context.TaskEvents.Add(TaskEvent.Registrar(item.Id, actorId, "automation_executed",
                        JsonSerializer.Serialize(new
                        {
                            ruleId = rule.Id,
                            action = rule.ActionType.ToString(),
                            rule.ActionValue
                        })));
                }
                else
                {
                    _context.TaskEvents.Add(TaskEvent.Registrar(item.Id, actorId, "automation_skipped",
                        JsonSerializer.Serialize(new { ruleId = rule.Id, reason = outcome.Reason })));
                }

                // Cada passo passa pela mesma barreira e grava sua própria prova. Uma cadeia não esconde passos intermediários.
                if (methodSteps)
                {
                    if (outcome.Changed) item.UpdatedAt = DateTimeOffset.UtcNow;
                    await _context.SaveChangesAsync(ct);
                }

                if (!outcome.DestinationStageId.HasValue) continue;
                currentStageId = outcome.DestinationStageId.Value;
                moved = true;
                break;
            }

            if (!moved) break;
        }

        if (processed >= MaxActions)
            _context.TaskEvents.Add(TaskEvent.Registrar(item.Id, actorId, "automation_limit_reached",
                JsonSerializer.Serialize(new { maxActions = MaxActions })));
        if (hasChanges) item.UpdatedAt = DateTimeOffset.UtcNow;
        if (processed > 0) await _context.SaveChangesAsync(ct);
    }

    private async Task<AutomationOutcome> ApplyAsync(
        WorkItem item,
        AutomationRule rule,
        ISet<Guid> visitedStages,
        bool methodSteps,
        CancellationToken ct)
    {
        switch (rule.ActionType)
        {
            case AutomationActionType.AssignUser:
                if (item.Assignees.Any(x => x.UserId == rule.ActionValue))
                    return AutomationOutcome.Skip("already_assigned");
                var board = await _context.Boards.AsNoTracking()
                    .Where(x => x.Id == item.BoardId)
                    .Select(x => new { x.ProjectId, x.OrganizationId })
                    .SingleAsync(ct);
                var activeMember = await _context.OrganizationMembers.AsNoTracking().AnyAsync(
                    x => x.UserId == rule.ActionValue && x.OrganizationId == board.OrganizationId && x.IsActive, ct);
                if (!activeMember) return AutomationOutcome.Skip("user_not_found");
                if (await _projectAccess.GetRoleAsync(board.ProjectId, rule.ActionValue, ct) is null)
                    return AutomationOutcome.Skip("target_without_project_access");
                item.Assignees.Add(new WorkItemAssignee
                {
                    WorkItemId = item.Id,
                    UserId = rule.ActionValue,
                    AssignedAt = DateTimeOffset.UtcNow
                });
                return AutomationOutcome.Change();
            case AutomationActionType.SetPriority:
                if (!Enum.TryParse<Priority>(rule.ActionValue, true, out var priority))
                    return AutomationOutcome.Skip("invalid_priority");
                if (item.Priority == priority) return AutomationOutcome.Skip("no_change");
                item.Priority = priority;
                return AutomationOutcome.Change();
            case AutomationActionType.AddTag:
                if (!Guid.TryParse(rule.ActionValue, out var tagId))
                    return AutomationOutcome.Skip("invalid_tag");
                if (item.WorkItemTags.Any(x => x.TagId == tagId))
                    return AutomationOutcome.Skip("already_tagged");
                if (!await _context.Tags.AsNoTracking().AnyAsync(x => x.Id == tagId, ct))
                    return AutomationOutcome.Skip("tag_not_found");
                item.WorkItemTags.Add(new WorkItemTag { WorkItemId = item.Id, TagId = tagId });
                return AutomationOutcome.Change();
            case AutomationActionType.MoveToStage:
                return await MoveAsync(item, rule.ActionValue, visitedStages, methodSteps, ct);
            default:
                return AutomationOutcome.Skip("unsupported_action");
        }
    }

    private async Task<AutomationOutcome> MoveAsync(
        WorkItem item,
        string value,
        ISet<Guid> visitedStages,
        bool methodSteps,
        CancellationToken ct)
    {
        if (!Guid.TryParse(value, out var destinationId))
            return AutomationOutcome.Skip("invalid_stage");
        var destination = await _context.Stages.AsNoTracking()
            .FirstOrDefaultAsync(x => x.Id == destinationId && x.ProjectId == item.Board.ProjectId && x.BoardId == item.BoardId, ct);
        if (destination is null) return AutomationOutcome.Skip("stage_not_found");
        if (destination.Id == item.StageId) return AutomationOutcome.Skip("no_change");
        if (!visitedStages.Add(destination.Id)) return AutomationOutcome.Skip("runtime_cycle");

        try
        {
            await WorkflowMoveGuard.EnsureAllowedAsync(item, destination, _workflow, ct);
            if (methodSteps && _methodPolicy is not null)
            {
                var decision = await _methodPolicy.EvaluateAsync(new MethodMutation(item.Board.ProjectId, item.BoardId,
                    item.Id, item.StageId, destination.Id, "Movimentação por automação de entrada em coluna."), ct);
                if (!decision.Allowed) return AutomationOutcome.Skip(decision.Message);
            }
        }
        catch (DomainException exception)
        {
            return AutomationOutcome.Skip(exception.Message);
        }

        var now = DateTimeOffset.UtcNow;
        if (methodSteps)
            _context.TaskEvents.Add(TaskEvent.Registrar(item.Id, string.Empty, "stage_changed",
                JsonSerializer.Serialize(new { reason = "Movimentação por automação de entrada em coluna." })));
        foreach (var history in item.StageHistories.Where(x => x.LeftAt is null))
            history.LeftAt = now;
        item.StageHistories.Add(new StageHistory
        {
            WorkItemId = item.Id,
            StageId = destination.Id,
            EnteredAt = now
        });
        var previousStageId = item.StageId;
        item.StageId = destination.Id;
        item.WorkflowStatusId = destination.WorkflowStatusId;
        item.CompletedAt = destination.Category == StageCategory.Done
            ? item.CompletedAt ?? now
            : null;
        if (destination.Category == StageCategory.InProgress && item.StartDate is null)
            item.StartDate = DateOnly.FromDateTime(now.UtcDateTime);
        if (_sprintPlanner is not null)
            await _sprintPlanner.ApplyAsync(item, previousStageId, destination, ct);
        return AutomationOutcome.Change(destination.Id);
    }

    private sealed record AutomationOutcome(bool Changed, Guid? DestinationStageId, string? Reason)
    {
        public static AutomationOutcome Change(Guid? destinationStageId = null)
            => new(true, destinationStageId, null);
        public static AutomationOutcome Skip(string reason) => new(false, null, reason);
    }
}

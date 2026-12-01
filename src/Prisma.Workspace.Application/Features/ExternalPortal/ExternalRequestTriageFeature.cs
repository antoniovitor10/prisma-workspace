using Prisma.Workspace.Application.Common.Exceptions;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Authorization;
using Prisma.Workspace.Domain.Entities;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Domain.Exceptions;
using FluentValidation;
using MediatR;

namespace Prisma.Workspace.Application.Features.ExternalPortal;

public record ApplyExternalRequestTriageCommand(
    string Protocol,
    ExternalRequestTriageAction Action,
    string? Reason,
    string? Message,
    string? Category,
    Priority? Priority,
    string? ResponsibleId,
    Guid? TeamId,
    Guid? ProjectId,
    Guid? BoardId,
    Guid? StageId,
    Guid? RelatedWorkItemId,
    long? RelatedWorkItemNumber,
    string ActorId,
    string ActorName) : IRequest<ExternalRequestDto>;

public class ApplyExternalRequestTriageCommandValidator
    : AbstractValidator<ApplyExternalRequestTriageCommand>
{
    public ApplyExternalRequestTriageCommandValidator()
    {
        RuleFor(x => x.Protocol).NotEmpty().MaximumLength(32);
        RuleFor(x => x.Reason).MaximumLength(1000);
        RuleFor(x => x.Message).MaximumLength(4000);
        RuleFor(x => x.Category).MaximumLength(120);
    }
}

public class ApplyExternalRequestTriageCommandHandler
    : IRequestHandler<ApplyExternalRequestTriageCommand, ExternalRequestDto>
{
    private readonly IExternalPortalRepository _portals;
    private readonly IProjectRepository _projects;
    private readonly IProjectAccessService _access;
    private readonly IUserDirectory _users;
    private readonly IPortalEmailSender _emailSender;

    public ApplyExternalRequestTriageCommandHandler(
        IExternalPortalRepository portals,
        IProjectRepository projects,
        IProjectAccessService access,
        IUserDirectory users,
        IPortalEmailSender emailSender)
        => (_portals, _projects, _access, _users, _emailSender)
            = (portals, projects, access, users, emailSender);

    public async Task<ExternalRequestDto> Handle(
        ApplyExternalRequestTriageCommand request, CancellationToken ct)
    {
        DomainException.Garantir(request.Action != ExternalRequestTriageAction.Submitted,
            "A ação de envio é registrada automaticamente.");
        var externalRequest = await _portals.GetRequestByProtocolAsync(request.Protocol.Trim(), ct)
            ?? throw new NaoEncontradoException("Solicitação");
        var item = externalRequest.WorkItem;
        var currentProjectId = item.Board.ProjectId;
        await _access.EnsureCanAsync(currentProjectId, request.ActorId, ProjectCapability.AnswerRequests, ct);
        var currentProject = await _projects.GetByIdWithMembersAsync(currentProjectId, ct)
            ?? throw new NaoEncontradoException("Projeto");

        var description = await ApplyActionAsync(
            request, externalRequest, item, currentProject, ct);
        var now = DateTimeOffset.UtcNow;
        externalRequest.UpdatedAt = now;
        item.UpdatedAt = now;
        var eventData = ExternalFormSerialization.Serialize(new
        {
            request.Reason,
            request.Message,
            request.Category,
            request.Priority,
            request.ResponsibleId,
            request.TeamId,
            request.ProjectId,
            request.BoardId,
            request.StageId,
            request.RelatedWorkItemId,
            request.RelatedWorkItemNumber
        });
        var triageEvent = new ExternalRequestTriageEvent
        {
            Id = Guid.NewGuid(), ExternalRequestId = externalRequest.Id,
            Action = request.Action, ActorId = request.ActorId,
            ActorName = string.IsNullOrWhiteSpace(request.ActorName) ? "Atendente" : request.ActorName.Trim(),
            Description = description, DataJson = eventData, CreatedAt = now
        };
        _portals.AddTriageEvent(triageEvent);
        _portals.AddTaskEvent(TaskEvent.Registrar(
            item.Id, request.ActorId, $"external_request_{request.Action.ToString().ToLowerInvariant()}", eventData));
        await _portals.SaveAsync(ct);

        if (request.Action is ExternalRequestTriageAction.InformationRequested or ExternalRequestTriageAction.Rejected)
        {
            var trackingPath = $"/portal/{externalRequest.ExternalPortal.PublicSlug}/acompanhar?protocol={Uri.EscapeDataString(externalRequest.Protocol)}";
            try
            {
                if (request.Action == ExternalRequestTriageAction.Rejected)
                    await _emailSender.SendRequestRejectedAsync(
                        externalRequest.RequesterEmail, externalRequest.ExternalPortal.Project.Name,
                        externalRequest.Protocol, request.Reason!.Trim(), trackingPath, ct);
                else
                    await _emailSender.SendInformationRequestedAsync(
                        externalRequest.RequesterEmail, externalRequest.ExternalPortal.Project.Name,
                        externalRequest.Protocol, request.Message!, trackingPath, ct);
            }
            catch
            {
                // A auditoria e a mensagem pública já foram persistidas; SMTP não desfaz a ação.
            }
        }

        return ExternalPortalMapper.MapInternal(externalRequest);
    }

    private async Task<string> ApplyActionAsync(
        ApplyExternalRequestTriageCommand request,
        ExternalRequest externalRequest,
        WorkItem item,
        Project currentProject,
        CancellationToken ct)
    {
        switch (request.Action)
        {
            case ExternalRequestTriageAction.Accepted:
                externalRequest.TriageStatus = ExternalRequestTriageStatus.Accepted;
                if (item.IsArchived) item.Reactivate();
                return "Solicitação aceita na triagem.";

            case ExternalRequestTriageAction.Rejected:
                DomainException.Garantir(!string.IsNullOrWhiteSpace(request.Reason),
                    "Informe a justificativa da recusa.");
                externalRequest.TriageStatus = ExternalRequestTriageStatus.Rejected;
                // Só a justificativa escrita para o solicitante atravessa a fronteira pública (D28).
                _portals.AddMessage(AddExternalRequestReplyCommandHandler.NewMessage(
                    externalRequest, ExternalRequestMessageAuthor.Agent,
                    request.ActorName, request.ActorId,
                    $"Solicitação recusada. Justificativa: {request.Reason!.Trim()}"));
                item.Archive();
                return $"Solicitação recusada: {request.Reason!.Trim()}";

            case ExternalRequestTriageAction.InformationRequested:
                DomainException.Garantir(!string.IsNullOrWhiteSpace(request.Message),
                    "Escreva quais informações são necessárias.");
                externalRequest.TriageStatus = ExternalRequestTriageStatus.WaitingForInformation;
                var publicMessage = AddExternalRequestReplyCommandHandler.NewMessage(
                    externalRequest, ExternalRequestMessageAuthor.Agent,
                    request.ActorName, request.ActorId, request.Message!);
                _portals.AddMessage(publicMessage);
                return "Mais informações foram solicitadas ao solicitante.";

            case ExternalRequestTriageAction.CategoryChanged:
                DomainException.Garantir(!string.IsNullOrWhiteSpace(request.Category),
                    "Informe a nova categoria.");
                externalRequest.Category = request.Category!.Trim();
                return $"Categoria alterada para {externalRequest.Category}.";

            case ExternalRequestTriageAction.PriorityChanged:
                DomainException.Garantir(request.Priority.HasValue, "Informe a nova prioridade.");
                item.Priority = request.Priority!.Value;
                return $"Prioridade alterada para {item.Priority}.";

            case ExternalRequestTriageAction.ResponsibleChanged:
                if (!string.IsNullOrWhiteSpace(request.ResponsibleId))
                {
                    var responsibleRole = await _access.GetRoleAsync(currentProject.Id, request.ResponsibleId, ct);
                    DomainException.Garantir(responsibleRole is not null,
                        "O responsável precisa ser membro do projeto.");
                    DomainException.Garantir(await _users.GetByIdAsync(request.ResponsibleId, ct) is not null,
                        "Responsável não encontrado.");
                }
                item.ResponsibleId = string.IsNullOrWhiteSpace(request.ResponsibleId)
                    ? null : request.ResponsibleId;
                return item.ResponsibleId is null
                    ? "Responsável removido." : "Responsável definido na triagem.";

            case ExternalRequestTriageAction.TeamChanged:
                DomainException.Garantir(!request.TeamId.HasValue
                    || currentProject.Teams.Any(x => x.TeamId == request.TeamId),
                    "A equipe não pertence ao projeto.");
                item.TeamId = request.TeamId;
                return item.TeamId.HasValue ? "Equipe responsável alterada." : "Equipe responsável removida.";

            case ExternalRequestTriageAction.ProjectChanged:
                return await MoveToProjectAsync(request, externalRequest, item, ct);

            case ExternalRequestTriageAction.SentToBacklog:
                item.SprintId = null;
                item.Sprint = null;
                externalRequest.TriageStatus = ExternalRequestTriageStatus.Routed;
                return "Solicitação enviada ao Product Backlog.";

            case ExternalRequestTriageAction.SentToKanban:
                var stage = request.StageId.HasValue
                    ? currentProject.Stages.FirstOrDefault(x => x.Id == request.StageId && x.BoardId == item.BoardId)
                    : currentProject.Stages.Where(x => x.BoardId == item.BoardId).OrderBy(x => x.Position).FirstOrDefault();
                DomainException.Garantir(stage is not null, "Selecione uma coluna válida do Kanban.");
                await EnterStageAsync(request, item, stage!, ct);
                item.WorkflowStatus = currentProject.WorkflowStatuses.FirstOrDefault(x => x.Id == stage!.WorkflowStatusId);
                externalRequest.TriageStatus = ExternalRequestTriageStatus.Routed;
                return $"Solicitação enviada ao Kanban na coluna {stage!.Name}.";

            case ExternalRequestTriageAction.MarkedDuplicate:
                await AddLinkAsync(request, item, WorkItemLinkType.Duplicate, ct);
                externalRequest.TriageStatus = ExternalRequestTriageStatus.Duplicate;
                return "Solicitação marcada como duplicada e vinculada à tarefa informada.";

            case ExternalRequestTriageAction.LinkedWorkItem:
                await AddLinkAsync(request, item, WorkItemLinkType.Related, ct);
                return "Solicitação vinculada a outra tarefa.";

            default:
                throw new DomainException("Ação de triagem inválida.");
        }
    }

    private async Task<string> MoveToProjectAsync(
        ApplyExternalRequestTriageCommand request,
        ExternalRequest externalRequest,
        WorkItem item,
        CancellationToken ct)
    {
        DomainException.Garantir(request.ProjectId.HasValue && request.BoardId.HasValue,
            "Informe o projeto e o quadro de destino.");
        await _access.EnsureCanAsync(request.ProjectId!.Value, request.ActorId, ProjectCapability.AnswerRequests, ct);
        var project = await _projects.GetByIdWithMembersAsync(request.ProjectId.Value, ct)
            ?? throw new NaoEncontradoException("Projeto de destino");
        DomainException.Garantir(!project.IsArchived, "O projeto de destino está arquivado.");
        var board = project.Boards.FirstOrDefault(x => x.Id == request.BoardId)
            ?? throw new DomainException("O quadro de destino não pertence ao projeto.");
        DomainException.Garantir(request.StageId.HasValue, "Escolha a coluna do quadro de destino.");
        var destination = project.Stages.FirstOrDefault(x => x.Id == request.StageId && x.BoardId == board.Id)
            ?? throw new DomainException("A coluna de destino não pertence ao quadro.");

        item.BoardId = board.Id;
        item.Board = board;
        await EnterStageAsync(request, item, destination, ct);
        item.SprintId = null;
        item.Sprint = null;
        item.TeamId = board.TeamId;
        item.WorkflowStatus = destination.WorkflowStatus;
        item.ResponsibleId = null;
        externalRequest.TriageStatus = ExternalRequestTriageStatus.Routed;
        return $"Solicitação relacionada ao projeto {project.Key} — {project.Name}.";
    }

    /// <summary>Entrada em coluna com os mesmos efeitos dos outros movimentos: histórico, conclusão e início.</summary>
    private async Task EnterStageAsync(
        ApplyExternalRequestTriageCommand request, WorkItem item, Stage destination, CancellationToken ct)
    {
        var now = DateTimeOffset.UtcNow;
        if (item.StageId != destination.Id)
        {
            var names = await _users.GetDisplayNamesAsync([request.ActorId], ct);
            foreach (var history in item.StageHistories.Where(x => x.LeftAt is null))
                history.LeftAt = now;
            item.StageHistories.Add(new StageHistory
            {
                WorkItemId = item.Id,
                StageId = destination.Id,
                EnteredAt = now,
                ActorId = request.ActorId,
                ActorName = names.TryGetValue(request.ActorId, out var name) ? name : request.ActorName
            });
        }
        item.StageId = destination.Id;
        item.Stage = destination;
        item.WorkflowStatusId = destination.WorkflowStatusId;
        item.CompletedAt = destination.Category == StageCategory.Done ? item.CompletedAt ?? now : null;
        if (destination.Category == StageCategory.InProgress && item.StartDate is null)
            item.StartDate = DateOnly.FromDateTime(now.UtcDateTime);
    }

    private async Task AddLinkAsync(
        ApplyExternalRequestTriageCommand request,
        WorkItem source,
        WorkItemLinkType type,
        CancellationToken ct)
    {
        DomainException.Garantir(request.RelatedWorkItemId.HasValue || request.RelatedWorkItemNumber.HasValue,
            "Informe a tarefa que será vinculada.");
        var target = request.RelatedWorkItemId.HasValue
            ? await _portals.GetWorkItemAsync(request.RelatedWorkItemId.Value, ct)
            : await _portals.GetWorkItemByNumberAsync(request.RelatedWorkItemNumber!.Value, ct);
        target = target
            ?? throw new NaoEncontradoException("Tarefa relacionada");
        await _access.EnsureAtLeastAsync(target.Board.ProjectId,
            request.ActorId, ProjectRole.Viewer, ct);
        DomainException.Garantir(!await _portals.WorkItemLinkExistsAsync(
                source.Id, target.Id, type, ct),
            "Este vínculo já existe.");
        _portals.AddWorkItemLink(WorkItemLink.Create(source.Id, target.Id, type, request.ActorId));
    }
}

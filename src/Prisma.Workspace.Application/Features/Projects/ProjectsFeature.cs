using Prisma.Workspace.Application.Common.Exceptions;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Application.Features.Workflow;
using Prisma.Workspace.Domain.Authorization;
using Prisma.Workspace.Domain.Entities;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Domain.Exceptions;
using FluentValidation;
using MediatR;
using System.Globalization;
using System.Text;
using System.Text.Json;

namespace Prisma.Workspace.Application.Features.Projects;

public record ProjectBoardDto(Guid Id, string Name, Guid? TeamId);
public record ProjectTeamDto(Guid Id, string Name);
public record ProjectMemberDto(string UserId, ProjectRole Role);
public record ProjectTagDto(Guid Id, string Name, string Color);
public record ProjectCustomFieldDto(
    Guid Id, string Name, CustomFieldType Type, bool IsRequired,
    string? OptionsJson, double Position, bool IsActive);
public record ProjectDto(
    Guid Id, string Key, string Name, string? Description, Guid? ClientId,
    string OwnerId, DateOnly? StartDate, DateOnly? DueDate,
    ProjectStatus Status, ProjectMethodology Methodology, WorkNature Nature, WorkType WorkType, bool IsArchived,
    string? SettingsJson,
    DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt,
    IReadOnlyList<ProjectBoardDto> Boards, IReadOnlyList<ProjectTeamDto> Teams,
    IReadOnlyList<ProjectMemberDto>? Members = null,
    IReadOnlyList<ProjectTagDto>? Tags = null,
    IReadOnlyList<ProjectCustomFieldDto>? CustomFields = null,
    Guid? DefaultBoardId = null,
    bool CanCreateTasks = false,
    bool CanManageProject = false);

public record GetProjectsQuery(string UserId, bool IncludeArchived = false) : IRequest<IReadOnlyList<ProjectDto>>;

public class GetProjectsQueryHandler : IRequestHandler<GetProjectsQuery, IReadOnlyList<ProjectDto>>
{
    private readonly IProjectRepository _projects;
    private readonly IProjectAccessService _access;
    public GetProjectsQueryHandler(IProjectRepository projects, IProjectAccessService access)
        => (_projects, _access) = (projects, access);

    public async Task<IReadOnlyList<ProjectDto>> Handle(GetProjectsQuery request, CancellationToken ct)
    {
        // O vínculo não basta: o perfil geral também precisa permitir ver o projeto.
        var linked = await _projects.GetForUserAsync(request.UserId, request.IncludeArchived, ct);
        var visible = await _access.GetAccessibleProjectIdsAsync(linked.Select(x => x.Id), request.UserId, ct);
        var creatable = await _access.GetProjectIdsWithAsync(
            visible, request.UserId, ProjectCapability.CreateTasks, ct);
        var manageable = await _access.GetProjectIdsWithAsync(
            visible, request.UserId, ProjectCapability.ManageProject, ct);
        return linked.Where(x => visible.Contains(x.Id)).Select(x => Map(x) with
        {
            CanCreateTasks = creatable.Contains(x.Id),
            CanManageProject = manageable.Contains(x.Id)
        }).ToList();
    }

    internal static ProjectDto Map(Project p)
    {
        var orderedBoards = p.Boards.OrderBy(b => b.Name).ToList();
        return new(
            p.Id, p.Key, p.Name, p.Description, p.ClientId,
            p.OwnerId, p.StartDate, p.DueDate, p.Status, p.Methodology, p.Nature, p.WorkType, p.IsArchived,
            p.SettingsJson,
            p.CreatedAt, p.UpdatedAt,
            orderedBoards.Select(b => new ProjectBoardDto(b.Id, b.Name, b.TeamId)).ToList(),
            p.Teams.Where(t => t.Team.IsActive).OrderBy(t => t.Team.Name).Select(t => new ProjectTeamDto(t.TeamId, t.Team.Name)).ToList(),
            Tags: p.Tags.OrderBy(t => t.Tag.Name)
                .Select(t => new ProjectTagDto(t.TagId, t.Tag.Name, t.Tag.Color)).ToList(),
            CustomFields: p.CustomFields.OrderBy(x => x.Position)
                .Select(x => new ProjectCustomFieldDto(
                    x.Id, x.Name, x.Type, x.IsRequired, x.OptionsJson, x.Position, x.IsActive)).ToList(),
            DefaultBoardId: p.DefaultBoardId ?? orderedBoards.FirstOrDefault()?.Id);
    }
}

public record GetProjectQuery(Guid ProjectId, string UserId) : IRequest<ProjectDto>;

public class GetProjectQueryHandler : IRequestHandler<GetProjectQuery, ProjectDto>
{
    private readonly IProjectRepository _projects;
    private readonly IProjectAccessService _access;
    public GetProjectQueryHandler(IProjectRepository projects, IProjectAccessService access)
        => (_projects, _access) = (projects, access);

    public async Task<ProjectDto> Handle(GetProjectQuery request, CancellationToken ct)
    {
        await _access.EnsureAtLeastAsync(request.ProjectId, request.UserId, ProjectRole.Viewer, ct);
        var p = await _projects.GetByIdWithMembersAsync(request.ProjectId, ct)
            ?? throw new NaoEncontradoException("Projeto");
        var dto = GetProjectsQueryHandler.Map(p);
        return dto with { Members = p.Members.Select(m => new ProjectMemberDto(m.UserId, m.Role)).ToList() };
    }
}

/// <summary>O que a pessoa pode fazer neste projeto; a API confere de novo em cada ação.</summary>
public record ProjectCapabilitiesDto(
    bool CanManageSprint,
    bool CanCreateTasks = false,
    bool CanEditTasks = false,
    bool CanMoveTasks = false,
    bool CanComment = false,
    bool CanLogTime = false,
    bool CanAssign = false,
    bool CanDeleteTasks = false,
    bool CanEditWiki = false,
    bool CanAnswerRequests = false,
    bool CanScheduleSprint = false,
    bool CanPlanBacklog = false,
    bool CanViewReports = false,
    bool CanCreateReports = false,
    bool CanManageProject = false,
    bool CanArchiveProject = false,
    bool CanManageBoards = false,
    bool CanDeleteBoards = false);
public record GetProjectCapabilitiesQuery(Guid ProjectId, string UserId) : IRequest<ProjectCapabilitiesDto>;
public class GetProjectCapabilitiesQueryHandler : IRequestHandler<GetProjectCapabilitiesQuery, ProjectCapabilitiesDto>
{
    private readonly IProjectAccessService _access;
    private readonly IPermissionService _permissions;
    public GetProjectCapabilitiesQueryHandler(IProjectAccessService access, IPermissionService permissions)
        => (_access, _permissions) = (access, permissions);

    public async Task<ProjectCapabilitiesDto> Handle(GetProjectCapabilitiesQuery request, CancellationToken ct)
    {
        await _access.EnsureAtLeastAsync(request.ProjectId, request.UserId, ProjectRole.Viewer, ct);
        Task<bool> Can(ProjectCapability capability)
            => _access.CanAsync(request.ProjectId, request.UserId, capability, ct);
        var canViewReports = await _permissions.HasAsync(request.UserId, PlatformPermission.ViewReport,
            PermissionScope.Report, request.ProjectId, ct);
        var canManageSprint = await Can(ProjectCapability.ManageSprints)
            && await _permissions.HasAsync(request.UserId, PlatformPermission.ManageSprint,
                PermissionScope.Project, request.ProjectId, ct);
        return new ProjectCapabilitiesDto(
            canManageSprint,
            await Can(ProjectCapability.CreateTasks),
            await Can(ProjectCapability.EditTasks),
            await Can(ProjectCapability.MoveTasks),
            await Can(ProjectCapability.Comment),
            await Can(ProjectCapability.LogTime),
            await Can(ProjectCapability.AssignTasks),
            await Can(ProjectCapability.DeleteTasks),
            await Can(ProjectCapability.EditWiki),
            await Can(ProjectCapability.AnswerRequests),
            await Can(ProjectCapability.ScheduleSprint),
            await Can(ProjectCapability.OrderBacklog),
            canViewReports,
            await Can(ProjectCapability.CreateReports),
            await Can(ProjectCapability.ManageProject),
            await Can(ProjectCapability.ArchiveProject),
            await Can(ProjectCapability.ManageBoards),
            await Can(ProjectCapability.DeleteBoards));
    }
}

public record CreateProjectCommand(
    string? Key,
    string Name,
    string? Description,
    string OwnerId,
    WorkNature Nature,
    WorkType WorkType,
    ProjectMethodology Methodology = ProjectMethodology.Kanban,
    DateOnly? StartDate = null,
    DateOnly? DueDate = null,
    Guid? WorkflowTemplateId = null) : IRequest<Guid>;

public class CreateProjectCommandValidator : AbstractValidator<CreateProjectCommand>
{
    public CreateProjectCommandValidator()
    {
        // D56: Key legado é aceito por compatibilidade, mas não participa da validação funcional.
        RuleFor(x => x.Name).NotEmpty().MaximumLength(200);
        RuleFor(x => x.Description).MaximumLength(2000);
        RuleFor(x => x.Methodology).IsInEnum();
        RuleFor(x => x.Nature).IsInEnum().NotEqual(WorkNature.Unclassified);
        RuleFor(x => x.WorkType).IsInEnum().NotEqual(WorkType.Unclassified);
        RuleFor(x => x.DueDate)
            .GreaterThanOrEqualTo(x => x.StartDate!.Value)
            .When(x => x.StartDate.HasValue && x.DueDate.HasValue)
            .WithMessage("O prazo nao pode ser anterior a data de inicio.");
    }
}

public class CreateProjectCommandHandler : IRequestHandler<CreateProjectCommand, Guid>
{
    private readonly IProjectRepository _projects;
    private readonly IPermissionService? _permissions;
    private readonly IOrganizationWorkflowRepository? _organizationWorkflows;
    public CreateProjectCommandHandler(
        IProjectRepository projects, IPermissionService? permissions = null,
        IOrganizationWorkflowRepository? organizationWorkflows = null)
        => (_projects, _permissions, _organizationWorkflows) = (projects, permissions, organizationWorkflows);
    public async Task<Guid> Handle(CreateProjectCommand request, CancellationToken ct)
    {
        if (_permissions is not null)
        {
            // Gestão da organização: criar ou editar tarefa num projeto não autoriza criar projeto, e quem cria
            // passa a administrá-lo.
            await _permissions.EnsureAsync(request.OwnerId, PlatformPermission.Edit,
                PermissionScope.Organization, cancellationToken: ct);
            await _permissions.EnsureAsync(request.OwnerId, PlatformPermission.Create,
                PermissionScope.Organization, cancellationToken: ct);
        }
        // A chave técnica é sempre gerada no servidor; clientes legados não escolhem seu valor.
        var key = await GerarChaveDisponivelAsync(request.Name, ct);
        var project = Project.Criar(
            key, request.Name, request.OwnerId, request.Nature, request.WorkType, request.Description,
            request.Methodology, request.StartDate, request.DueDate);
        if (_organizationWorkflows is not null)
        {
            var template = request.WorkflowTemplateId.HasValue
                ? await _organizationWorkflows.GetCurrentTemplateAsync(request.WorkflowTemplateId.Value, ct)
                    ?? throw new NaoEncontradoException("Template de workflow")
                : await _organizationWorkflows.GetDefaultAsync(ct);
            if (template is not null)
                WorkflowTemplateProjection.ApplyToNewProject(project, template);
        }

        // Fluxo do projeto: colunas espelham status ativos do template (ou Backlog mínimo).
        // Criar quadro NÃO cria mais colunas (D83).
        // D89: as colunas nascem somente na criação explícita de um quadro.

        project.Events.Add(ProjectEvent.Register(
            project.Id, request.OwnerId, "created",
            JsonSerializer.Serialize(new { project.Name, project.Key, project.Methodology, project.Nature, project.WorkType })));
        await _projects.AddAsync(project, ct);
        return project.Id;
    }

    /// <summary>
    /// Gera uma chave curta e legível a partir do nome (iniciais das palavras significativas)
    /// e garante unicidade acrescentando um sufixo numérico quando necessário.
    /// Ex.: "Gestão de Infrações e Processos CNH" -> "GIPC".
    /// </summary>
    private async Task<string> GerarChaveDisponivelAsync(string nome, CancellationToken ct)
    {
        var stopwords = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
            { "de", "da", "do", "das", "dos", "e", "em", "para", "por", "a", "o", "as", "os", "com", "the", "of", "and" };

        static string SemAcentos(string valor)
        {
            var decomposto = valor.Normalize(NormalizationForm.FormD);
            var filtrado = new string(decomposto
                .Where(c => CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark)
                .ToArray());
            return filtrado.Normalize(NormalizationForm.FormC);
        }

        var palavras = SemAcentos(nome)
            .Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Where(p => !stopwords.Contains(p))
            .ToList();

        var iniciais = new string(palavras
            .Select(p => p.FirstOrDefault(char.IsLetterOrDigit))
            .Where(c => c != default)
            .Take(6)
            .ToArray()).ToUpperInvariant();

        // Nome de uma palavra só (ou iniciais curtas demais): usa as primeiras letras da palavra.
        if (iniciais.Length < 2 && palavras.Count > 0)
        {
            var letras = new string(palavras[0].Where(char.IsLetterOrDigit).Take(4).ToArray()).ToUpperInvariant();
            if (letras.Length >= iniciais.Length) iniciais = letras;
        }

        if (iniciais.Length == 0 || !char.IsLetter(iniciais[0])) iniciais = "PROJ";

        if (!await _projects.KeyExistsAsync(iniciais, ct)) return iniciais;
        for (var sufixo = 2; ; sufixo++)
        {
            var candidata = $"{iniciais}{sufixo}";
            if (!await _projects.KeyExistsAsync(candidata, ct)) return candidata;
        }
    }

    /// <summary>
    /// Garante colunas no projeto a partir dos status de workflow (ou um Backlog Ready mínimo).
    /// </summary>
    private static void EnsureProjectStages(Project project)
    {
        if (project.Stages.Count > 0) return;

        var statuses = project.WorkflowStatuses
            .Where(x => x.IsActive)
            .OrderBy(x => x.Position)
            .ToList();

        if (statuses.Count > 0)
        {
            foreach (var status in statuses)
            {
                project.Stages.Add(new Stage
                {
                    Id = Guid.NewGuid(),
                    ProjectId = project.Id,
                    WorkflowStatusId = status.Id,
                    Name = status.Name,
                    Position = status.Position,
                    Category = status.Category,
                    CreatedAt = DateTimeOffset.UtcNow
                });
            }
            return;
        }

        project.Stages.Add(new Stage
        {
            Id = Guid.NewGuid(),
            ProjectId = project.Id,
            Name = "Backlog",
            Position = 100,
            Category = StageCategory.Ready,
            CreatedAt = DateTimeOffset.UtcNow
        });
        project.Stages.Add(new Stage
        {
            Id = Guid.NewGuid(), ProjectId = project.Id,
            Name = "Em andamento", Position = 200,
            Category = StageCategory.InProgress, CreatedAt = DateTimeOffset.UtcNow
        });
        project.Stages.Add(new Stage
        {
            Id = Guid.NewGuid(), ProjectId = project.Id,
            Name = "Concluído", Position = 300,
            Category = StageCategory.Done, CreatedAt = DateTimeOffset.UtcNow
        });
    }
}

public record AddProjectMemberCommand(Guid ProjectId, string UserId, ProjectRole Role, string ActorId) : IRequest;
public class AddProjectMemberCommandValidator : AbstractValidator<AddProjectMemberCommand>
{
    public AddProjectMemberCommandValidator()
    {
        RuleFor(x => x.UserId).NotEmpty();
        RuleFor(x => x.Role).IsInEnum();
    }
}
public class AddProjectMemberCommandHandler : IRequestHandler<AddProjectMemberCommand>
{
    private readonly IProjectRepository _projects;
    private readonly IProjectAccessService _access;
    private readonly IOrganizationRepository _organizations;
    private readonly IOrganizationContext _organizationContext;
    public AddProjectMemberCommandHandler(
        IProjectRepository projects, IProjectAccessService access,
        IOrganizationRepository organizations, IOrganizationContext organizationContext)
        => (_projects, _access, _organizations, _organizationContext)
            = (projects, access, organizations, organizationContext);
    public async Task Handle(AddProjectMemberCommand request, CancellationToken ct)
    {
        await _access.EnsureCanAsync(request.ProjectId, request.ActorId, ProjectCapability.ManageProject, ct);
        var project = await _projects.GetByIdWithMembersAsync(request.ProjectId, ct)
            ?? throw new NaoEncontradoException("Projeto");
        var organizationMember = await _organizations.GetMemberAsync(
            _organizationContext.RequireOrganizationId(), request.UserId, ct);
        DomainException.Garantir(organizationMember?.IsActive == true,
            "Somente membros ativos da organização podem entrar no projeto.");
        DomainException.Garantir(project.OwnerId != request.UserId || request.Role == ProjectRole.ProjectAdmin,
            "O responsável principal deve permanecer como Administrador do projeto.");
        var current = project.Members.FirstOrDefault(x => x.UserId == request.UserId);
        DomainException.Garantir(ProjectRolePolicy.Assignable.Contains(request.Role) || current?.Role == request.Role,
            "Escolha um papel atual: Somente leitura, Membro ou Gestor.");
        if (current is null)
            project.Members.Add(new ProjectMember { ProjectId = project.Id, UserId = request.UserId, Role = request.Role, JoinedAt = DateTimeOffset.UtcNow });
        else current.Role = request.Role;
        _projects.AddEvent(ProjectEvent.Register(
            project.Id, request.ActorId, "member_updated",
            JsonSerializer.Serialize(new { request.UserId, request.Role })));
        await _projects.SaveAsync(ct);
    }
}

public record RemoveProjectTeamCommand(Guid ProjectId, Guid TeamId, string ActorId) : IRequest;
public class RemoveProjectTeamCommandHandler : IRequestHandler<RemoveProjectTeamCommand>
{
    private readonly IProjectRepository _projects;
    private readonly IProjectAccessService _access;
    public RemoveProjectTeamCommandHandler(IProjectRepository projects, IProjectAccessService access)
        => (_projects, _access) = (projects, access);

    public async Task Handle(RemoveProjectTeamCommand request, CancellationToken ct)
    {
        await _access.EnsureCanAsync(request.ProjectId, request.ActorId, ProjectCapability.ManageProject, ct);
        var project = await _projects.GetByIdAsync(request.ProjectId, ct)
            ?? throw new NaoEncontradoException("Projeto");
        var link = project.Teams.FirstOrDefault(x => x.TeamId == request.TeamId)
            ?? throw new NaoEncontradoException("Equipe do projeto");
        project.Teams.Remove(link);
        _projects.AddEvent(ProjectEvent.Register(
            project.Id, request.ActorId, "team_removed",
            JsonSerializer.Serialize(new { request.TeamId })));
        await _projects.SaveAsync(ct);
    }
}

public record AddProjectTeamCommand(Guid ProjectId, Guid TeamId, string ActorId) : IRequest;
public class AddProjectTeamCommandHandler : IRequestHandler<AddProjectTeamCommand>
{
    private readonly IProjectRepository _projects;
    private readonly IProjectAccessService _access;
    private readonly ITeamRepository _teams;
    public AddProjectTeamCommandHandler(IProjectRepository projects, IProjectAccessService access, ITeamRepository teams)
        => (_projects, _access, _teams) = (projects, access, teams);
    public async Task Handle(AddProjectTeamCommand request, CancellationToken ct)
    {
        await _access.EnsureCanAsync(request.ProjectId, request.ActorId, ProjectCapability.ManageProject, ct);
        var project = await _projects.GetByIdAsync(request.ProjectId, ct) ?? throw new NaoEncontradoException("Projeto");
        _ = await _teams.GetByIdAsync(request.TeamId, ct) ?? throw new NaoEncontradoException("Equipe");
        if (project.Teams.All(x => x.TeamId != request.TeamId))
        {
            project.Teams.Add(new ProjectTeam { ProjectId = project.Id, TeamId = request.TeamId, AddedAt = DateTimeOffset.UtcNow });
            _projects.AddEvent(ProjectEvent.Register(
                project.Id, request.ActorId, "team_added",
                JsonSerializer.Serialize(new { request.TeamId })));
            await _projects.SaveAsync(ct);
        }
    }
}

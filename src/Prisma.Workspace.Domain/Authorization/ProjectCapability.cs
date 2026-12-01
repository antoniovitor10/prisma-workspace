using Prisma.Workspace.Domain.Enums;

namespace Prisma.Workspace.Domain.Authorization;

/// <summary>O que se pode fazer dentro de um projeto, separando tarefa de gestão.</summary>
public enum ProjectCapability
{
    CreateTasks = 1,
    EditTasks,
    MoveTasks,
    Comment,
    LogTime,
    AssignTasks,
    DeleteTasks,
    EditWiki,
    AnswerRequests,
    ScheduleSprint,
    OrderBacklog,
    ManageSprints,
    CreateReports,
    ManageProject,
    ArchiveProject,
    CreateBoards,
    ManageBoards,
    ConfigureCards,
    DeleteBoards
}

/// <param name="Permission">Permissão exigida do perfil geral e do papel no projeto.</param>
/// <param name="Scope">Escopo em que o perfil geral é conferido dentro do projeto.</param>
/// <param name="MinimumRole">Papel efetivo mínimo no projeto.</param>
/// <param name="Management">Gestão: a permissão também precisa valer na organização.</param>
/// <param name="TokenMinimumRole">Papel mínimo do token do método, quando difere do exigido da pessoa.</param>
public sealed record ProjectCapabilityRule(
    PlatformPermission Permission,
    PermissionScope Scope,
    ProjectRole MinimumRole,
    bool Management = false,
    ProjectRole? TokenMinimumRole = null);

/// <summary>Fonte única das exigências de cada capacidade no projeto.</summary>
public static class ProjectCapabilityCatalog
{
    private static readonly IReadOnlyDictionary<ProjectCapability, ProjectCapabilityRule> Rules =
        new Dictionary<ProjectCapability, ProjectCapabilityRule>
        {
            [ProjectCapability.CreateTasks] = Task(PlatformPermission.Create, PermissionScope.Project),
            [ProjectCapability.EditTasks] = Task(PlatformPermission.Edit, PermissionScope.WorkItem),
            [ProjectCapability.MoveTasks] = Task(PlatformPermission.ChangeStatus, PermissionScope.WorkItem),
            // O Cliente antigo lê e comenta: o papel efetivo dele é de leitura; quem barra é o teto do papel.
            [ProjectCapability.Comment] = new(PlatformPermission.Comment, PermissionScope.WorkItem, ProjectRole.Viewer),
            [ProjectCapability.LogTime] = Task(PlatformPermission.Edit, PermissionScope.WorkItem),
            [ProjectCapability.AssignTasks] = Task(PlatformPermission.Assign, PermissionScope.WorkItem),
            [ProjectCapability.DeleteTasks] = Task(PlatformPermission.Delete, PermissionScope.WorkItem),
            [ProjectCapability.EditWiki] = Task(PlatformPermission.Edit, PermissionScope.Project),
            [ProjectCapability.AnswerRequests] = Task(PlatformPermission.RespondToRequester, PermissionScope.Project),
            [ProjectCapability.ScheduleSprint] = new(PlatformPermission.ManageSprint, PermissionScope.Project, ProjectRole.ScrumMaster),
            [ProjectCapability.OrderBacklog] = new(PlatformPermission.ManageSprint, PermissionScope.Project, ProjectRole.ProductOwner),
            [ProjectCapability.ManageSprints] = Task(PlatformPermission.ManageSprint, PermissionScope.Project),
            [ProjectCapability.CreateReports] = new(PlatformPermission.CreateReport, PermissionScope.Report, ProjectRole.ProductOwner),
            [ProjectCapability.ManageProject] = Management(PlatformPermission.Edit),
            [ProjectCapability.ArchiveProject] = Management(PlatformPermission.Delete),
            [ProjectCapability.CreateBoards] = Management(PlatformPermission.Create),
            [ProjectCapability.ManageBoards] = Management(PlatformPermission.Edit),
            [ProjectCapability.ConfigureCards] = Management(PlatformPermission.Edit) with { TokenMinimumRole = ProjectRole.Member },
            [ProjectCapability.DeleteBoards] = Management(PlatformPermission.Delete)
        };

    public static ProjectCapabilityRule Get(ProjectCapability capability) => Rules[capability];

    private static ProjectCapabilityRule Task(PlatformPermission permission, PermissionScope scope)
        => new(permission, scope, ProjectRole.Member);

    private static ProjectCapabilityRule Management(PlatformPermission permission)
        => new(permission, PermissionScope.Project, ProjectRole.ProjectAdmin, Management: true);
}

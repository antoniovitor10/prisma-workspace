using Prisma.Workspace.Domain.Enums;

namespace Prisma.Workspace.Domain.Authorization;

/// <summary>
/// Papel da pessoa no projeto. O papel só restringe o que o perfil geral já permite; nunca amplia.
/// </summary>
public static class ProjectRolePolicy
{
    public static readonly IReadOnlyList<ProjectRole> Assignable =
        [ProjectRole.Viewer, ProjectRole.Member, ProjectRole.ProjectAdmin];

    /// <summary>
    /// Papel vindo do vínculo. O Administrador nunca é limitado; o dono administra; o papel explícito
    /// vale antes do alcance do Gestor e do acesso por equipe.
    /// </summary>
    public static ProjectRole? Resolve(
        OrganizationRole organizationRole, bool isOwner, ProjectRole? explicitRole, bool hasTeamAccess)
    {
        if (organizationRole == OrganizationRole.Administrator || isOwner) return ProjectRole.ProjectAdmin;
        if (explicitRole is not null) return explicitRole;
        if (organizationRole is OrganizationRole.Manager or OrganizationRole.ProjectManager)
            return ProjectRole.ProjectAdmin;
        return hasTeamAccess ? ProjectRole.Member : null;
    }

    /// <summary>Teto do papel no projeto para cada permissão.</summary>
    public static bool Allows(ProjectRole role, PlatformPermission permission) => role switch
    {
        ProjectRole.ProjectAdmin => true,
        ProjectRole.ProductOwner => permission is PlatformPermission.CreateReport
            || Allows(ProjectRole.ScrumMaster, permission),
        ProjectRole.ScrumMaster => permission is PlatformPermission.Assign or PlatformPermission.ManageSprint
            || Allows(ProjectRole.Member, permission),
        ProjectRole.Member => permission is PlatformPermission.Create or PlatformPermission.Edit
                or PlatformPermission.ChangeStatus or PlatformPermission.Comment
            || Allows(ProjectRole.Viewer, permission),
        ProjectRole.Viewer => permission is PlatformPermission.View or PlatformPermission.ViewReport,
        _ => false
    };

    /// <summary>
    /// Maior papel que o perfil geral sustenta. Administrar o projeto exige Editar na organização:
    /// editar tarefa, que o Membro tem, não é gestão.
    /// </summary>
    public static ProjectRole Cap(ProjectRole role, Func<PlatformPermission, PermissionScope, bool> general)
    {
        if (role >= ProjectRole.ProjectAdmin
            && general(PlatformPermission.Edit, PermissionScope.Organization)
            && general(PlatformPermission.Edit, PermissionScope.Project))
            return ProjectRole.ProjectAdmin;
        if (role >= ProjectRole.ScrumMaster && general(PlatformPermission.ManageSprint, PermissionScope.Project))
            return role >= ProjectRole.ProductOwner ? ProjectRole.ProductOwner : ProjectRole.ScrumMaster;
        if (role >= ProjectRole.Member && general(PlatformPermission.Edit, PermissionScope.Project))
            return ProjectRole.Member;
        return ProjectRole.Viewer;
    }
}

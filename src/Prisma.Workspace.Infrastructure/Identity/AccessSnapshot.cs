using Microsoft.EntityFrameworkCore;
using Prisma.Workspace.Domain.Authorization;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Infrastructure.Persistence;

namespace Prisma.Workspace.Infrastructure.Identity;

/// <summary>
/// Perfil geral, exceções e papel no projeto de uma pessoa, lidos de uma vez. A permissão efetiva é
/// o que o geral permite e o papel no projeto também permite; deny vence e o Administrador da
/// organização não é limitado por projeto.
/// </summary>
internal sealed record AccessSnapshot(
    OrganizationRole? OrganizationRole,
    ProjectRole? ProjectRole,
    Guid? ProjectId,
    IReadOnlyList<AccessSnapshot.Grant> Grants)
{
    internal sealed record Grant(PlatformPermission Permission, PermissionScope Scope, Guid? ScopeId, bool IsAllowed);

    public static async Task<AccessSnapshot> LoadAsync(
        AppDbContext db, Guid organizationId, string userId, Guid? projectId, CancellationToken ct)
    {
        var role = await db.OrganizationMembers.AsNoTracking()
            .Where(x => x.OrganizationId == organizationId && x.UserId == userId && x.IsActive)
            .Select(x => (OrganizationRole?)x.Role).FirstOrDefaultAsync(ct);
        if (role is null) return new AccessSnapshot(null, null, projectId, []);
        var grants = await db.PermissionGrants.AsNoTracking()
            .Where(x => x.OrganizationId == organizationId && x.UserId == userId)
            .Select(x => new Grant(x.Permission, x.Scope, x.ScopeId, x.IsAllowed)).ToListAsync(ct);
        var projectRole = projectId is { } id ? await LoadProjectRoleAsync(db, id, userId, role.Value, ct) : null;
        return new AccessSnapshot(role, projectRole, projectId, grants);
    }

    /// <summary>O que o perfil geral e as exceções permitem, sem olhar o papel no projeto.</summary>
    public bool General(PlatformPermission permission, PermissionScope scope, Guid? scopeId)
    {
        if (OrganizationRole is not { } role) return false;
        var allowed = false;
        foreach (var grant in Grants.Where(x => x.Permission == permission))
        {
            var exact = grant.Scope == PermissionScope.Organization && grant.ScopeId is null
                || grant.Scope == scope && grant.ScopeId == scopeId;
            // Negar no projeto também vale para as tarefas e os relatórios dele.
            var inherited = !grant.IsAllowed && ProjectId is not null
                && grant.Scope == PermissionScope.Project && grant.ScopeId == ProjectId;
            if (!exact && !inherited) continue;
            if (!grant.IsAllowed) return false;
            allowed = true;
        }
        return allowed || RolePermissionCatalog.Allows(role, permission, scope);
    }

    /// <summary>Permissão efetiva: geral e papel no projeto.</summary>
    public bool Allows(PlatformPermission permission, PermissionScope scope, Guid? scopeId)
        => General(permission, scope, scopeId) && (ProjectId is null || CeilingAllows(permission));

    private bool CeilingAllows(PlatformPermission permission)
        => ProjectRole is { } role && ProjectRolePolicy.Allows(role, permission);

    /// <summary>Papel no projeto já limitado pelo perfil geral.</summary>
    public ProjectRole? EffectiveProjectRole()
        => ProjectRole is { } role
            ? ProjectRolePolicy.Cap(role, (permission, scope) =>
                General(permission, scope, scope == PermissionScope.Project ? ProjectId : null))
            : null;

    public bool Can(ProjectCapability capability)
    {
        var rule = ProjectCapabilityCatalog.Get(capability);
        return EffectiveProjectRole() is { } role && role >= rule.MinimumRole
            && Allows(rule.Permission, rule.Scope, rule.Scope == PermissionScope.WorkItem ? null : ProjectId)
            && (!rule.Management || General(rule.Permission, PermissionScope.Organization, null));
    }

    public static Task<bool> IsPlatformAdministratorAsync(AppDbContext db, string userId, CancellationToken ct)
        => (from userRole in db.UserRoles
            join role in db.Roles on userRole.RoleId equals role.Id
            where userRole.UserId == userId && (role.Name == "GlobalAdmin" || role.Name == "Administrator")
            select userRole.UserId).AnyAsync(ct);

    public static async Task<Dictionary<Guid, ProjectRole>> LoadProjectRolesAsync(
        AppDbContext db, IReadOnlyCollection<Guid> projectIds, string userId, OrganizationRole role, CancellationToken ct)
    {
        var platformAdministrator = await IsPlatformAdministratorAsync(db, userId, ct);
        var links = await db.Projects.AsNoTracking().Where(x => projectIds.Contains(x.Id))
            .Select(x => new
            {
                x.Id,
                x.OwnerId,
                Role = x.Members.Where(m => m.UserId == userId).Select(m => (ProjectRole?)m.Role).FirstOrDefault(),
                HasTeamAccess = x.Teams.Any(link => link.Team.IsActive
                    && link.Team.Members.Any(member => member.UserId == userId))
            }).ToListAsync(ct);
        var roles = new Dictionary<Guid, ProjectRole>();
        foreach (var link in links)
        {
            var resolved = platformAdministrator ? Domain.Enums.ProjectRole.ProjectAdmin
                : ProjectRolePolicy.Resolve(role, link.OwnerId == userId, link.Role, link.HasTeamAccess);
            if (resolved is { } value) roles[link.Id] = value;
        }
        return roles;
    }

    private static async Task<ProjectRole?> LoadProjectRoleAsync(
        AppDbContext db, Guid projectId, string userId, OrganizationRole role, CancellationToken ct)
        => (await LoadProjectRolesAsync(db, [projectId], userId, role, ct)).TryGetValue(projectId, out var value)
            ? value : null;
}

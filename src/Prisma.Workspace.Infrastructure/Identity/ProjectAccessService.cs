using Prisma.Workspace.Application.Common.Exceptions;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Prisma.Workspace.Infrastructure.Identity.MethodTokens;

namespace Prisma.Workspace.Infrastructure.Identity;

public class ProjectAccessService : IProjectAccessService
{
    private readonly AppDbContext _context;
    private readonly IPermissionService _permissions;
    private readonly IMethodAccessContext? _method;
    private readonly MethodPermissionEvaluator? _methodPermissions;
    public ProjectAccessService(AppDbContext context, IPermissionService permissions,
        IMethodAccessContext? method = null, MethodPermissionEvaluator? methodPermissions = null)
        => (_context, _permissions, _method, _methodPermissions) = (context, permissions, method, methodPermissions);

    public async Task<ProjectRole?> GetRoleAsync(Guid projectId, string userId, CancellationToken cancellationToken = default)
    {
        var targetMembershipOnly = false;
        if (_method?.Current is { AuthenticationKind: MethodAuthenticationKind.MethodToken or MethodAuthenticationKind.IntegrationWorker } actor)
        {
            if (actor.ProjectId != projectId || actor.OrganizationId is null || _methodPermissions is null
                || !await _methodPermissions.HasAsync(actor, PlatformPermission.View, PermissionScope.Project, projectId, cancellationToken))
                return null;
            if (userId == actor.ActorId)
            {
                if (actor.Role == MethodRole.Human && await _methodPermissions.HasAsync(actor,
                        PlatformPermission.ManagePermissions, PermissionScope.Project, projectId, cancellationToken))
                    return ProjectRole.ProjectAdmin;
                return await _methodPermissions.HasAsync(actor, PlatformPermission.Edit, PermissionScope.Project, projectId, cancellationToken)
                    || await _methodPermissions.HasAsync(actor, PlatformPermission.Create, PermissionScope.Project, projectId, cancellationToken)
                    || await _methodPermissions.HasAsync(actor, PlatformPermission.ChangeStatus, PermissionScope.Project, projectId, cancellationToken)
                    ? ProjectRole.Member : ProjectRole.Viewer;
            }
            // Leitura de elegibilidade de um participante não autoriza a operação em nome dele.
            targetMembershipOnly = await _methodPermissions.HasUserPermissionAsync(actor.OrganizationId.Value,
                projectId, userId, PlatformPermission.View, PermissionScope.Project, projectId, cancellationToken);
            if (!targetMembershipOnly) return null;
        }
        var globalAdmin = await (from userRole in _context.UserRoles
                                 join role in _context.Roles on userRole.RoleId equals role.Id
                                 where userRole.UserId == userId
                                     && (role.Name == "GlobalAdmin" || role.Name == "Administrator")
                                 select userRole.UserId).AnyAsync(cancellationToken);
        if (globalAdmin)
            return ProjectRole.ProjectAdmin;

        var project = await _context.Projects.AsNoTracking()
            .Where(x => x.Id == projectId)
            .Select(x => new { x.OrganizationId })
            .FirstOrDefaultAsync(cancellationToken);
        if (project is null) return null;
        var activeOrganizationMember = await _context.OrganizationMembers.AsNoTracking()
            .Where(x => x.OrganizationId == project.OrganizationId && x.UserId == userId && x.IsActive)
            .Select(x => (OrganizationRole?)x.Role)
            .FirstOrDefaultAsync(cancellationToken);
        if (activeOrganizationMember is null) return null;
        if (!targetMembershipOnly && !await _permissions.HasAsync(userId, PlatformPermission.View,
            PermissionScope.Project, projectId, cancellationToken))
            return null;

        if (activeOrganizationMember is OrganizationRole.Administrator
            or OrganizationRole.Manager
            or OrganizationRole.ProjectManager)
            return ProjectRole.ProjectAdmin;

        var projectMembership = await _context.Projects.AsNoTracking()
            .Where(x => x.Id == projectId)
            .Select(x => new
            {
                x.OwnerId,
                Role = x.Members.Where(m => m.UserId == userId).Select(m => (ProjectRole?)m.Role).FirstOrDefault(),
                HasTeamAccess = x.Teams.Any(link => link.Team.IsActive
                    && link.Team.Members.Any(member => member.UserId == userId))
            }).FirstOrDefaultAsync(cancellationToken);
        if (projectMembership is null) return null;
        if (projectMembership.OwnerId == userId) return ProjectRole.ProjectAdmin;
        if (projectMembership.Role is not null) return projectMembership.Role;
        return projectMembership.HasTeamAccess ? ProjectRole.Member : null;
    }

    public async Task EnsureAtLeastAsync(Guid projectId, string userId, ProjectRole minimumRole, CancellationToken cancellationToken = default)
    {
        if (_method?.Current is { AuthenticationKind: MethodAuthenticationKind.MethodToken or MethodAuthenticationKind.IntegrationWorker } actor
            && userId != actor.ActorId) throw new NaoEncontradoException("Projeto");
        var role = await GetRoleAsync(projectId, userId, cancellationToken);
        if (role is null || role.Value < minimumRole) throw new NaoEncontradoException("Projeto");
    }

    public async Task<IReadOnlySet<Guid>> GetAccessibleProjectIdsAsync(
        IEnumerable<Guid> projectIds,
        string userId,
        CancellationToken cancellationToken = default)
    {
        if (_method?.Current is { AuthenticationKind: MethodAuthenticationKind.MethodToken or MethodAuthenticationKind.IntegrationWorker } actor
            && userId != actor.ActorId) return new HashSet<Guid>();
        var ids = projectIds.Where(x => x != Guid.Empty).Distinct().ToArray();
        if (ids.Length == 0) return new HashSet<Guid>();

        if (_method?.Current is { AuthenticationKind: MethodAuthenticationKind.MethodToken or MethodAuthenticationKind.IntegrationWorker } methodActor)
        {
            // GetRoleAsync conserva a matriz do método; o escopo limita a consulta a um projeto.
            return methodActor.ProjectId is { } projectId && ids.Contains(projectId)
                && await GetRoleAsync(projectId, userId, cancellationToken) is not null
                ? new HashSet<Guid> { projectId } : new HashSet<Guid>();
        }
        var globalAdmin = await (from userRole in _context.UserRoles
                                 join role in _context.Roles on userRole.RoleId equals role.Id
                                 where userRole.UserId == userId && (role.Name == "GlobalAdmin" || role.Name == "Administrator")
                                 select userRole.UserId).AnyAsync(cancellationToken);
        if (globalAdmin) return ids.ToHashSet();

        var allowed = await _permissions.GetAllowedProjectIdsAsync(
            userId, PlatformPermission.View, ids, cancellationToken: cancellationToken);
        if (allowed.Count == 0) return new HashSet<Guid>();
        var candidates = allowed.ToArray();
        var projects = await _context.Projects.AsNoTracking()
            .Where(project => candidates.Contains(project.Id))
            .Select(project => new
            {
                project.Id,
                project.OwnerId,
                OrganizationRole = _context.OrganizationMembers
                    .Where(member => member.OrganizationId == project.OrganizationId && member.UserId == userId && member.IsActive)
                    .Select(member => (OrganizationRole?)member.Role).FirstOrDefault(),
                IsMember = project.Members.Any(member => member.UserId == userId),
                HasTeamAccess = project.Teams.Any(link => link.Team.IsActive && link.Team.Members.Any(member => member.UserId == userId))
            }).ToListAsync(cancellationToken);
        return projects.Where(project => project.OrganizationRole is not null
                && (project.OrganizationRole is OrganizationRole.Administrator or OrganizationRole.Manager or OrganizationRole.ProjectManager
                    || project.OwnerId == userId || project.IsMember || project.HasTeamAccess))
            .Select(project => project.Id).ToHashSet();
    }
}

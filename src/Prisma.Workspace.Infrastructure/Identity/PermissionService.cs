using Prisma.Workspace.Application.Common.Exceptions;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Authorization;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Prisma.Workspace.Application.Features.MethodSecurity;

namespace Prisma.Workspace.Infrastructure.Identity;

/// <summary>
/// Permissão efetiva da pessoa. Nos escopos de projeto, tarefa e relatório de projeto, combina o
/// perfil geral com o papel no projeto: o papel só restringe.
/// </summary>
public class PermissionService : IPermissionService
{
    private readonly AppDbContext _context;
    private readonly IOrganizationContext _organizationContext;
    private readonly IMethodAccessContext? _method;
    private readonly IMethodPermissionEvaluator? _methodPermissions;

    public PermissionService(AppDbContext context, IOrganizationContext organizationContext,
        IMethodAccessContext? method = null, IMethodPermissionEvaluator? methodPermissions = null)
        => (_context, _organizationContext, _method, _methodPermissions) = (context, organizationContext, method, methodPermissions);

    public async Task<bool> HasAsync(
        string userId,
        PlatformPermission permission,
        PermissionScope scope = PermissionScope.Organization,
        Guid? scopeId = null,
        CancellationToken cancellationToken = default)
    {
        // Também cobre token humano cujo ActorId é um usuário Identity real: nunca emprestar seu papel global.
        if (_method?.Current is { AuthenticationKind: MethodAuthenticationKind.MethodToken or MethodAuthenticationKind.IntegrationWorker } actor)
            return userId == actor.ActorId && _methodPermissions is not null
                && await _methodPermissions.HasAsync(actor, permission, scope, scopeId, cancellationToken);
        if (_organizationContext.OrganizationId is not { } organizationId)
            return false;

        var projectId = scopeId;
        if (scope == PermissionScope.WorkItem && scopeId is not null)
        {
            projectId = await _context.WorkItems.AsNoTracking().Where(x => x.Id == scopeId)
                .Select(x => (Guid?)x.Board.ProjectId).FirstOrDefaultAsync(cancellationToken);
            if (projectId is null) return false;
        }
        else if (!IsProjectScope(scope)) projectId = null;

        return (await AccessSnapshot.LoadAsync(_context, organizationId, userId, projectId, cancellationToken))
            .Allows(permission, scope, scopeId);
    }

    public async Task<IReadOnlySet<Guid>> GetAllowedProjectIdsAsync(
        string userId,
        PlatformPermission permission,
        IEnumerable<Guid> projectIds,
        PermissionScope scope = PermissionScope.Project,
        CancellationToken cancellationToken = default)
    {
        var ids = projectIds.Where(id => id != Guid.Empty).Distinct().ToArray();
        var allowed = new HashSet<Guid>();
        if (ids.Length == 0 || _organizationContext.OrganizationId is not { } organizationId)
            return allowed;
        if (_method?.Current is { AuthenticationKind: MethodAuthenticationKind.MethodToken or MethodAuthenticationKind.IntegrationWorker } actor)
        {
            // O token possui exatamente um projeto; nunca consultar permissões humanas de outros projetos.
            if (actor.ProjectId is { } projectId && ids.Contains(projectId) && await HasAsync(userId, permission,
                    scope, projectId, cancellationToken))
                allowed.Add(projectId);
            return allowed;
        }
        var general = await AccessSnapshot.LoadAsync(_context, organizationId, userId, null, cancellationToken);
        if (general.OrganizationRole is not { } role) return allowed;
        var roles = IsProjectScope(scope)
            ? await AccessSnapshot.LoadProjectRolesAsync(_context, ids, userId, role, cancellationToken)
            : [];
        foreach (var id in ids)
        {
            var snapshot = IsProjectScope(scope)
                ? general with { ProjectId = id, ProjectRole = roles.TryGetValue(id, out var value) ? value : null }
                : general;
            if (snapshot.Allows(permission, scope, id)) allowed.Add(id);
        }
        return allowed;
    }

    public async Task EnsureAsync(
        string userId,
        PlatformPermission permission,
        PermissionScope scope = PermissionScope.Organization,
        Guid? scopeId = null,
        CancellationToken cancellationToken = default)
    {
        if (!await HasAsync(userId, permission, scope, scopeId, cancellationToken))
            throw new AcessoNegadoException();
    }

    // O escopo de relatório usa o projeto como identificador.
    private static bool IsProjectScope(PermissionScope scope)
        => scope is PermissionScope.Project or PermissionScope.Report;
}

using Prisma.Workspace.Application.Common.Exceptions;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Authorization;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Prisma.Workspace.Infrastructure.Identity.MethodTokens;

namespace Prisma.Workspace.Infrastructure.Identity;

/// <summary>
/// Acesso da pessoa ao projeto. O papel devolvido já é o efetivo: o do vínculo, limitado pelo perfil geral.
/// </summary>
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
        if (await AccessSnapshot.IsPlatformAdministratorAsync(_context, userId, cancellationToken))
            return ProjectRole.ProjectAdmin;

        var snapshot = await LoadAsync(projectId, userId, cancellationToken);
        if (snapshot?.ProjectRole is null) return null;
        if (!targetMembershipOnly && !await _permissions.HasAsync(userId, PlatformPermission.View,
            PermissionScope.Project, projectId, cancellationToken))
            return null;
        return snapshot.EffectiveProjectRole();
    }

    public async Task EnsureAtLeastAsync(Guid projectId, string userId, ProjectRole minimumRole, CancellationToken cancellationToken = default)
    {
        if (_method?.Current is { AuthenticationKind: MethodAuthenticationKind.MethodToken or MethodAuthenticationKind.IntegrationWorker } actor
            && userId != actor.ActorId) throw new NaoEncontradoException("Projeto");
        var role = await GetRoleAsync(projectId, userId, cancellationToken);
        if (role is null || role.Value < minimumRole) throw new NaoEncontradoException("Projeto");
    }

    public async Task<bool> CanAsync(Guid projectId, string userId, ProjectCapability capability, CancellationToken cancellationToken = default)
    {
        var rule = ProjectCapabilityCatalog.Get(capability);
        if (_method?.Current is { AuthenticationKind: MethodAuthenticationKind.MethodToken or MethodAuthenticationKind.IntegrationWorker } actor)
            // O token conserva o papel que já tinha; o teto dele é conferido pelo avaliador do método.
            return userId == actor.ActorId
                && await GetRoleAsync(projectId, userId, cancellationToken) is { } tokenRole
                && tokenRole >= (rule.TokenMinimumRole ?? rule.MinimumRole);
        // Cobre vínculo, organização ativa e a visão do projeto.
        if (await GetRoleAsync(projectId, userId, cancellationToken) is null) return false;
        return await LoadAsync(projectId, userId, cancellationToken) is { } snapshot && snapshot.Can(capability);
    }

    public async Task<IReadOnlySet<Guid>> GetProjectIdsWithAsync(IEnumerable<Guid> projectIds, string userId,
        ProjectCapability capability, CancellationToken cancellationToken = default)
    {
        var allowed = new HashSet<Guid>();
        var accessible = await GetAccessibleProjectIdsAsync(projectIds, userId, cancellationToken);
        if (accessible.Count == 0) return allowed;
        if (_method?.Current is { AuthenticationKind: MethodAuthenticationKind.MethodToken or MethodAuthenticationKind.IntegrationWorker })
        {
            foreach (var id in accessible)
                if (await CanAsync(id, userId, capability, cancellationToken)) allowed.Add(id);
            return allowed;
        }
        // Os projetos alcançados são sempre do tenant ativo (filtro global).
        var organizationId = await _context.Projects.AsNoTracking().Where(x => accessible.Contains(x.Id))
            .Select(x => (Guid?)x.OrganizationId).FirstOrDefaultAsync(cancellationToken);
        if (organizationId is null) return allowed;
        var general = await AccessSnapshot.LoadAsync(_context, organizationId.Value, userId, null, cancellationToken);
        if (general.OrganizationRole is not { } organizationRole) return allowed;
        var roles = await AccessSnapshot.LoadProjectRolesAsync(
            _context, accessible.ToArray(), userId, organizationRole, cancellationToken);
        foreach (var (id, role) in roles)
            if ((general with { ProjectId = id, ProjectRole = role }).Can(capability)) allowed.Add(id);
        return allowed;
    }

    public async Task EnsureCanAsync(Guid projectId, string userId, ProjectCapability capability, CancellationToken cancellationToken = default)
    {
        // Papel insuficiente continua respondendo como projeto não encontrado; permissão que falta, como acesso negado.
        var rule = ProjectCapabilityCatalog.Get(capability);
        var token = _method?.Current is { AuthenticationKind: MethodAuthenticationKind.MethodToken or MethodAuthenticationKind.IntegrationWorker };
        await EnsureAtLeastAsync(projectId, userId, token ? rule.TokenMinimumRole ?? rule.MinimumRole : rule.MinimumRole, cancellationToken);
        if (!await CanAsync(projectId, userId, capability, cancellationToken)) throw new AcessoNegadoException();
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
        if (await AccessSnapshot.IsPlatformAdministratorAsync(_context, userId, cancellationToken)) return ids.ToHashSet();

        // A permissão efetiva de ver já exige vínculo com o projeto.
        return await _permissions.GetAllowedProjectIdsAsync(
            userId, PlatformPermission.View, ids, cancellationToken: cancellationToken);
    }

    private async Task<AccessSnapshot?> LoadAsync(Guid projectId, string userId, CancellationToken ct)
    {
        var organizationId = await _context.Projects.AsNoTracking().Where(x => x.Id == projectId)
            .Select(x => (Guid?)x.OrganizationId).FirstOrDefaultAsync(ct);
        return organizationId is null ? null
            : await AccessSnapshot.LoadAsync(_context, organizationId.Value, userId, projectId, ct);
    }
}

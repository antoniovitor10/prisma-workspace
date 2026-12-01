using Prisma.Workspace.Domain.Authorization;
using Prisma.Workspace.Domain.Enums;

namespace Prisma.Workspace.Application.Interfaces;

public interface IProjectAccessService
{
    Task<ProjectRole?> GetRoleAsync(Guid projectId, string userId, CancellationToken cancellationToken = default);
    async Task<IReadOnlySet<Guid>> GetAccessibleProjectIdsAsync(
        IEnumerable<Guid> projectIds,
        string userId,
        CancellationToken cancellationToken = default)
    {
        var accessible = new HashSet<Guid>();
        foreach (var projectId in projectIds.Distinct())
            if (await GetRoleAsync(projectId, userId, cancellationToken) is not null)
                accessible.Add(projectId);
        return accessible;
    }
    Task EnsureAtLeastAsync(Guid projectId, string userId, ProjectRole minimumRole, CancellationToken cancellationToken = default);

    /// <summary>
    /// Regra única das ações no projeto: perfil geral e papel no projeto precisam permitir. O corpo padrão
    /// confere só o papel e existe para dublês; a implementação da aplicação confere as duas partes.
    /// </summary>
    async Task<bool> CanAsync(Guid projectId, string userId, ProjectCapability capability, CancellationToken cancellationToken = default)
        => await GetRoleAsync(projectId, userId, cancellationToken) is { } role
            && role >= ProjectCapabilityCatalog.Get(capability).MinimumRole;

    /// <summary>Projetos da lista em que a pessoa tem a capacidade.</summary>
    async Task<IReadOnlySet<Guid>> GetProjectIdsWithAsync(
        IEnumerable<Guid> projectIds, string userId, ProjectCapability capability,
        CancellationToken cancellationToken = default)
    {
        var allowed = new HashSet<Guid>();
        foreach (var projectId in projectIds.Distinct())
            if (await CanAsync(projectId, userId, capability, cancellationToken))
                allowed.Add(projectId);
        return allowed;
    }

    Task EnsureCanAsync(Guid projectId, string userId, ProjectCapability capability, CancellationToken cancellationToken = default)
        => EnsureAtLeastAsync(projectId, userId, ProjectCapabilityCatalog.Get(capability).MinimumRole, cancellationToken);
}

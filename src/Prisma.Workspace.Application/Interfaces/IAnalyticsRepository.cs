using Prisma.Workspace.Domain.Entities;

namespace Prisma.Workspace.Application.Interfaces;

/// <remarks><c>projectIds</c> nulo não restringe; preenchido, limita aos projetos informados.</remarks>
public interface IAnalyticsRepository
{
    /// <summary>Projetos ativos da organização, para restringir as consultas ao acesso do ator.</summary>
    Task<IReadOnlyList<Guid>> GetProjectIdsAsync(CancellationToken cancellationToken = default);
    Task<IReadOnlyList<WorkItem>> GetWorkItemsAsync(
        Guid? projectId, IReadOnlyCollection<Guid>? projectIds = null, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<ExternalRequest>> GetExternalRequestsAsync(
        Guid? projectId, IReadOnlyCollection<Guid>? projectIds = null, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Project>> GetProjectsAsync(CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Team>> GetTeamsAsync(CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Sprint>> GetSprintsAsync(
        Guid? projectId, IReadOnlyCollection<Guid>? projectIds = null, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<TimeEntry>> GetTimeEntriesAsync(
        Guid? projectId, IReadOnlyCollection<Guid>? projectIds = null, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Comment>> GetCommentsForUserAsync(
        string userId, string? email, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<SavedReport>> GetSavedReportsAsync(
        string userId, Guid? projectId, CancellationToken cancellationToken = default);
    Task<SavedReport?> GetSavedReportAsync(
        Guid id, CancellationToken cancellationToken = default);
    void AddSavedReport(SavedReport report);
    void RemoveSavedReport(SavedReport report);
    Task SaveAsync(CancellationToken cancellationToken = default);
}

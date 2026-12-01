using Prisma.Workspace.Domain.Entities;

namespace Prisma.Workspace.Application.Interfaces;

/// <summary>
/// Repositorio de lancamentos de tempo.
/// </summary>
public interface ITimeEntryRepository
{
    /// <summary>
    /// Executa leitura, validação e gravação dos apontamentos da pessoa numa transação só, uma de cada vez por
    /// pessoa: duas gravações simultâneas não passam as duas pela verificação de sobreposição.
    /// </summary>
    Task<T> ExecuteExclusiveAsync<T>(string userId, Func<CancellationToken, Task<T>> action, CancellationToken cancellationToken = default);

    /// <summary>
    /// Apontamentos da pessoa que ocupam algum instante de [from, to), com tarefa e quadro, do mais antigo ao mais
    /// novo. Cronômetro em andamento ocupa do início em diante; projeto arquivado também conta.
    /// </summary>
    Task<IReadOnlyList<TimeEntry>> GetOverlappingAsync(string userId, DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken = default);

    Task<TimeEntry?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default);
    Task<TimeEntry?> GetRunningByUserAsync(string userId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<TimeEntry>> GetByWorkItemIdAsync(Guid workItemId, CancellationToken cancellationToken = default);
    Task<TimeEntry> AddAsync(TimeEntry timeEntry, CancellationToken cancellationToken = default);
    Task UpdateAsync(TimeEntry timeEntry, CancellationToken cancellationToken = default);
    Task DeleteAsync(TimeEntry timeEntry, CancellationToken cancellationToken = default);
    Task<int> GetTotalSecondsByWorkItemIdAsync(Guid workItemId, CancellationToken cancellationToken = default);
    Task<int> GetTotalSecondsByUserIdAsync(string userId, CancellationToken cancellationToken = default);
    Task<int> GetTotalSecondsByBoardIdAsync(Guid boardId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<TimeEntry>> GetByUserInRangeAsync(string userId, DateTimeOffset fromInclusive, DateTimeOffset toExclusive, CancellationToken cancellationToken = default);

    /// <summary>Mesma consulta acima, com o WorkItem carregado (para exibir títulos).</summary>
    Task<IReadOnlyList<TimeEntry>> GetByUserInRangeWithWorkItemAsync(string userId, DateTimeOffset fromInclusive, DateTimeOffset toExclusive, CancellationToken cancellationToken = default);

    /// <summary>Lançamentos de vários usuários no intervalo (visão de equipes).</summary>
    Task<IReadOnlyList<TimeEntry>> GetByUsersInRangeAsync(IReadOnlyCollection<string> userIds, DateTimeOffset fromInclusive, DateTimeOffset toExclusive, CancellationToken cancellationToken = default);
}

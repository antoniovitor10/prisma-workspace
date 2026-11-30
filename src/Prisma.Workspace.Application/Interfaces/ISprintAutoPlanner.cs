using Prisma.Workspace.Domain.Entities;

namespace Prisma.Workspace.Application.Interfaces;

/// <summary>
/// Entrada automática na sprint (ADR-0107): o card sem sprint que sai de uma coluna de backlog
/// entra na sprint ativa do projeto, quando existe exatamente uma.
/// </summary>
public interface ISprintAutoPlanner
{
    /// <summary>Só altera os itens rastreados; quem move o card é quem salva, na mesma unidade.</summary>
    Task ApplyAsync(
        WorkItem item, Guid? previousStageId, Stage destination, CancellationToken cancellationToken = default);
}

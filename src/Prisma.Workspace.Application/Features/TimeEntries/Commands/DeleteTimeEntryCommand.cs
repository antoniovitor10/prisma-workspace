using MediatR;

namespace Prisma.Workspace.Application.Features.TimeEntries.Commands;

/// <summary>Exclui um lançamento encerrado do próprio usuário.</summary>
public record DeleteTimeEntryCommand(Guid Id, string UserId) : IRequest;

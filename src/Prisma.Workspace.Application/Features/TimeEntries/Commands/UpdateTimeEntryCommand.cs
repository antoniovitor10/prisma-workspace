using Prisma.Workspace.Application.Features.TimeEntries.Dtos;
using MediatR;

namespace Prisma.Workspace.Application.Features.TimeEntries.Commands;

/// <summary>Corrige início, fim e observação de um lançamento do próprio usuário.</summary>
public record UpdateTimeEntryCommand(
    Guid Id,
    string UserId,
    DateTimeOffset StartedAt,
    DateTimeOffset EndedAt,
    string? Note) : IRequest<TimeEntryDto>;

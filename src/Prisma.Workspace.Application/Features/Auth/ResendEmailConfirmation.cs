using MediatR;
using Prisma.Workspace.Application.Interfaces;

namespace Prisma.Workspace.Application.Features.Auth;

/// <summary>Reenvia o e-mail de confirmação quando a conta existe e está pendente; nos demais casos não faz nada.</summary>
public sealed record ResendEmailConfirmationCommand(string Email) : IRequest
{
    public override string ToString() => nameof(ResendEmailConfirmationCommand);
}

public sealed class ResendEmailConfirmationCommandHandler(IEmailConfirmationService confirmations)
    : IRequestHandler<ResendEmailConfirmationCommand>
{
    public Task Handle(ResendEmailConfirmationCommand request, CancellationToken ct)
        => confirmations.ResendAsync(request.Email.Trim(), ct);
}

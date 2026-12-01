namespace Prisma.Workspace.Application.Interfaces;

public interface IEmailConfirmationService
{
    /// <summary>Envia um novo link só para conta existente e ainda não confirmada. Não confirma nada.</summary>
    Task ResendAsync(string email, CancellationToken ct);
}

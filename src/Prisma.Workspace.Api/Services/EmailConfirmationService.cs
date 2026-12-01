using Microsoft.AspNetCore.Identity;
using Prisma.Workspace.Application.Interfaces;

namespace Prisma.Workspace.Api.Services;

public sealed class EmailConfirmationService(
    UserManager<IdentityUser> users,
    IApplicationEmailSender emailSender,
    IConfiguration configuration,
    ILogger<EmailConfirmationService> logger) : IEmailConfirmationService
{
    public async Task ResendAsync(string email, CancellationToken ct)
    {
        var user = await users.FindByEmailAsync(email);
        if (user is null || user.EmailConfirmed) return;
        var token = await users.GenerateEmailConfirmationTokenAsync(user);
        if (await SendAsync(emailSender, configuration, user.Id, user.Email!, token, ct))
            logger.LogInformation("E-mail de confirmação reenviado para o usuário {UserId}.", user.Id);
        else
            logger.LogWarning("O e-mail de confirmação do usuário {UserId} não pôde ser reenviado.", user.Id);
    }

    public static Task<bool> SendAsync(IApplicationEmailSender emailSender, IConfiguration configuration,
        string userId, string email, string token, CancellationToken ct)
        => emailSender.SendAsync(email, "Confirme seu e-mail — Prisma WorkSpace",
            $"Confirme seu cadastro acessando: {EmailLinkToken.BuildLink(configuration, "confirm-email", userId, token)}", ct);
}

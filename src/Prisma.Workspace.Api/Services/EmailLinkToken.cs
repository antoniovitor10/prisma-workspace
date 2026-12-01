namespace Prisma.Workspace.Api.Services;

/// <summary>
/// Leva o código do Identity (base64) em links de e-mail sem os caracteres que leitores de e-mail costumam
/// reescrever na URL. Links já enviados, com o código original, continuam aceitos.
/// </summary>
public static class EmailLinkToken
{
    public static string Encode(string token) => token.TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public static string BuildLink(IConfiguration configuration, string mode, string userId, string token)
    {
        var baseUrl = (configuration["FrontendBaseUrl"] ?? "http://localhost:5173").TrimEnd('/');
        return $"{baseUrl}/auth?mode={mode}&userId={Uri.EscapeDataString(userId)}" +
            $"&token={Uri.EscapeDataString(Encode(token))}";
    }

    public static string Decode(string token)
    {
        var standard = token.Trim().Replace('-', '+').Replace('_', '/').Replace(' ', '+').TrimEnd('=');
        return standard.PadRight(standard.Length + (4 - standard.Length % 4) % 4, '=');
    }
}

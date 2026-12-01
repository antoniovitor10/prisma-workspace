using System.ComponentModel.DataAnnotations;
using Prisma.Workspace.Api.OpenApi;
using Prisma.Workspace.Api.Services;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Application.Features.Auth;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using MediatR;
using Prisma.Workspace.Application.Features.Organizations;

namespace Prisma.Workspace.Api.Controllers;

[ApiController]
[Route("api/auth")]
[AllowAnonymous]
[EnableRateLimiting("auth")]
[Tags("Autenticação")]
public sealed class AuthController : ControllerBase
{
    private readonly UserManager<IdentityUser> _userManager;
    private readonly SignInManager<IdentityUser> _signInManager;
    private readonly JwtTokenService _tokens;
    private readonly IRefreshTokenService _refreshTokens;
    private readonly IApplicationEmailSender _emailSender;
    private readonly IWebHostEnvironment _environment;
    private readonly IConfiguration _configuration;
    private readonly ILogger<AuthController> _logger;

    public AuthController(
        UserManager<IdentityUser> userManager,
        SignInManager<IdentityUser> signInManager,
        JwtTokenService tokens,
        IRefreshTokenService refreshTokens,
        IApplicationEmailSender emailSender,
        IWebHostEnvironment environment,
        IConfiguration configuration,
        ILogger<AuthController> logger)
        => (_userManager, _signInManager, _tokens, _refreshTokens, _emailSender,
            _environment, _configuration, _logger)
            = (userManager, signInManager, tokens, refreshTokens, emailSender,
                environment, configuration, logger);

    [HttpPost("register")]
    [ProducesResponseType(typeof(RegisterResponse), StatusCodes.Status202Accepted)]
    [ProducesResponseType(typeof(ValidationErrorResponse), StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> Register([FromBody] RegisterRequest request, [FromServices] IMediator mediator, CancellationToken ct)
    {
        var result = await mediator.Send(new RegisterUserCommand(request.FullName, request.Email, request.Password), ct);
        if (!result.Succeeded) return IdentityValidation(IdentityResult.Failed(result.Errors
            .Select(error => new IdentityError { Code = error.Code, Description = error.Description }).ToArray()));
        var token = result.ConfirmationToken!;
        var link = BuildFrontendLink("confirm-email", result.UserId!, token);
        var emailSent = await _emailSender.SendAsync(request.Email.Trim(), "Confirme seu e-mail — Prisma WorkSpace",
            $"Confirme seu cadastro acessando: {link}", ct);
        if (!emailSent)
            _logger.LogWarning("Cadastro do usuário {UserId} criado, mas o e-mail de confirmação não pôde ser enviado.", result.UserId!);
        else
            _logger.LogInformation("Cadastro criado para o usuário {UserId}; confirmação pendente.", result.UserId!);
        return Accepted(new RegisterResponse(true, result.UserId!,
            _emailSender.CanExposeLocalToken ? token : null));
    }

    [HttpPost("invitation/preview")]
    public async Task<IActionResult> PreviewInvitation([FromBody] InvitationTokenRequest request,
        [FromServices] IMediator mediator, CancellationToken ct)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await mediator.Send(new PreviewInvitationQuery(request.Token), ct));
    }

    [HttpPost("invitation/complete")]
    public async Task<IActionResult> CompleteInvitation([FromBody] InvitationAccountRequest request,
        [FromServices] IMediator mediator, CancellationToken ct)
    {
        var completed = await mediator.Send(new CompleteInvitationCommand(request.Token,
            request.Password, request.CreateAccount, request.FullName, request.ConfirmPassword), ct);
        var user = (await _userManager.FindByIdAsync(completed.UserId))!;
        var refresh = await _refreshTokens.IssueAsync(user.Id, ClientIp(), ct);
        SetRefreshCookie(refresh);
        Response.Headers.CacheControl = "no-store";
        var auth = CreateAccessResponse(user);
        return Ok(new { auth.AccessToken, completed.OrganizationId });
    }

    [HttpPost("confirm-email")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> ConfirmEmail([FromBody] ConfirmEmailRequest request)
    {
        var user = await _userManager.FindByIdAsync(request.UserId);
        if (user is null)
            return BadRequest(ApiErrors.Validation(new Dictionary<string, string[]>
                { ["token"] = ["Código de confirmação inválido."] }, HttpContext.TraceIdentifier));
        var result = await _userManager.ConfirmEmailAsync(user, EmailLinkToken.Decode(request.Token));
        if (!result.Succeeded) return IdentityValidation(result, "token");
        _logger.LogInformation("E-mail confirmado para o usuário {UserId}.", user.Id);
        return NoContent();
    }

    [HttpPost("login")]
    [ProducesResponseType(typeof(AuthResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status423Locked)]
    public async Task<IActionResult> Login([FromBody] LoginRequest request, CancellationToken ct)
    {
        var user = await _userManager.FindByEmailAsync(request.Email.Trim());
        if (user is null)
        {
            _logger.LogWarning("Falha de autenticação para usuário inexistente a partir de {IpAddress}.", ClientIp());
            return Unauthorized(ApiErrors.Problem(401, "invalid_credentials", "Falha de autenticação",
                "E-mail ou senha inválidos.", HttpContext.TraceIdentifier));
        }

        var result = await _signInManager.CheckPasswordSignInAsync(user, request.Password, lockoutOnFailure: true);
        if (result.IsLockedOut)
        {
            _logger.LogWarning("Usuário {UserId} bloqueado após tentativas inválidas.", user.Id);
            return StatusCode(StatusCodes.Status423Locked,
                ApiErrors.Problem(423, "account_locked", "Conta temporariamente bloqueada",
                    "Aguarde alguns minutos antes de tentar novamente.", HttpContext.TraceIdentifier));
        }
        if (result.IsNotAllowed)
            return Unauthorized(ApiErrors.Problem(401, "email_not_confirmed", "Confirmação pendente",
                "Confirme seu e-mail antes de entrar.", HttpContext.TraceIdentifier));
        if (!result.Succeeded)
        {
            _logger.LogWarning("Falha de autenticação para o usuário {UserId}.", user.Id);
            return Unauthorized(ApiErrors.Problem(401, "invalid_credentials", "Falha de autenticação",
                "E-mail ou senha inválidos.", HttpContext.TraceIdentifier));
        }

        var refresh = await _refreshTokens.IssueAsync(user.Id, ClientIp(), ct);
        SetRefreshCookie(refresh);
        _logger.LogInformation("Autenticação concluída para o usuário {UserId}.", user.Id);
        return Ok(CreateAccessResponse(user));
    }

    [HttpPost("refresh")]
    [ProducesResponseType(typeof(AuthResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> Refresh(CancellationToken ct)
    {
        if (!TryReadRefreshCookie(out var current))
            return Unauthorized(ApiErrors.Problem(401, "invalid_refresh_token", "Sessão expirada",
                "Entre novamente para continuar.", HttpContext.TraceIdentifier));
        var rotated = await _refreshTokens.RotateAsync(current, ClientIp(), ct);
        if (rotated is null)
        {
            ClearRefreshCookie();
            _logger.LogWarning("Refresh token inválido ou reutilizado a partir de {IpAddress}.", ClientIp());
            return Unauthorized(ApiErrors.Problem(401, "invalid_refresh_token", "Sessão expirada",
                "Entre novamente para continuar.", HttpContext.TraceIdentifier));
        }
        var user = await _userManager.FindByIdAsync(rotated.UserId);
        if (user is null || !user.EmailConfirmed || user.LockoutEnd > DateTimeOffset.UtcNow)
        {
            await _refreshTokens.RevokeFamilyAsync(rotated.Token, ClientIp(), ct);
            ClearRefreshCookie();
            return Unauthorized(ApiErrors.Problem(401, "invalid_refresh_token", "Sessão expirada",
                "Entre novamente para continuar.", HttpContext.TraceIdentifier));
        }
        SetRefreshCookie(rotated);
        return Ok(CreateAccessResponse(user));
    }

    [HttpPost("logout")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> Logout(CancellationToken ct)
    {
        if (TryReadRefreshCookie(out var token))
            await _refreshTokens.RevokeFamilyAsync(token, ClientIp(), ct);
        ClearRefreshCookie();
        return NoContent();
    }

    [HttpPost("forgot-password")]
    [ProducesResponseType(typeof(RecoveryAcceptedResponse), StatusCodes.Status202Accepted)]
    public async Task<IActionResult> ForgotPassword([FromBody] ForgotPasswordRequest request, CancellationToken ct)
    {
        var user = await _userManager.FindByEmailAsync(request.Email.Trim());
        // SPEC-AUTH-001: usuário não confirmado pode solicitar recuperação.
        // O e-mail de reset prova a posse da caixa; o login continua bloqueado
        // até a confirmação (ou até o aceite de um convite válido).
        if (user is null) return Accepted(new RecoveryAcceptedResponse());
        var token = await _userManager.GeneratePasswordResetTokenAsync(user);
        var link = BuildFrontendLink("reset-password", user.Id, token);
        await _emailSender.SendAsync(user.Email!, "Recuperação de senha — Prisma WorkSpace",
            $"Redefina sua senha acessando: {link}", ct);
        _logger.LogInformation("Recuperação de senha solicitada para o usuário {UserId}.", user.Id);
        return Accepted(new RecoveryAcceptedResponse(
            _emailSender.CanExposeLocalToken ? user.Id : null,
            _emailSender.CanExposeLocalToken ? token : null));
    }

    [HttpPost("reset-password")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> ResetPassword([FromBody] ResetPasswordRequest request, CancellationToken ct)
    {
        var user = await _userManager.FindByIdAsync(request.UserId);
        // Mesma resposta para conta inexistente e código inválido: o link não revela se a conta existe.
        if (user is null) return InvalidRecoveryLink();
        var result = await _userManager.ResetPasswordAsync(
            user, EmailLinkToken.Decode(request.Token), request.NewPassword);
        if (result.Errors.Any(error => error.Code == nameof(IdentityErrorDescriber.InvalidToken)))
            return InvalidRecoveryLink();
        if (!result.Succeeded) return IdentityValidation(result, "newPassword");
        await _refreshTokens.RevokeAllForUserAsync(user.Id, ClientIp(), ct);
        await ClearAutomaticLockoutAsync(user);
        _logger.LogInformation("Senha redefinida e sessões revogadas para o usuário {UserId}.", user.Id);
        return NoContent();
    }

    /// <summary>
    /// Quem provou a posse da caixa de e-mail sai do bloqueio por tentativas erradas. Um bloqueio mais longo
    /// que o automático não é desfeito aqui.
    /// </summary>
    private async Task ClearAutomaticLockoutAsync(IdentityUser user)
    {
        if (user.LockoutEnd > DateTimeOffset.UtcNow.Add(_userManager.Options.Lockout.DefaultLockoutTimeSpan)) return;
        if (user.LockoutEnd is not null) await _userManager.SetLockoutEndDateAsync(user, null);
        await _userManager.ResetAccessFailedCountAsync(user);
    }

    private IActionResult InvalidRecoveryLink()
        => BadRequest(ApiErrors.Validation(new Dictionary<string, string[]>
            { ["token"] = ["Este link é inválido ou já expirou. Peça um novo link para redefinir a senha."] },
            HttpContext.TraceIdentifier));

    private AuthResponse CreateAccessResponse(IdentityUser user)
    {
        var (accessToken, expiresIn) = _tokens.GenerateFor(user);
        return new AuthResponse(accessToken, "Bearer", expiresIn);
    }

    private IActionResult IdentityValidation(IdentityResult result, string field = "password")
        => BadRequest(ApiErrors.Validation(new Dictionary<string, string[]>
        {
            [field] = result.Errors.Select(x => x.Description).Distinct().ToArray()
        }, HttpContext.TraceIdentifier));

    private string BuildFrontendLink(string mode, string userId, string token)
    {
        var baseUrl = (_configuration["FrontendBaseUrl"] ?? "http://localhost:5173").TrimEnd('/');
        return $"{baseUrl}/auth?mode={mode}&userId={Uri.EscapeDataString(userId)}" +
            $"&token={Uri.EscapeDataString(EmailLinkToken.Encode(token))}";
    }

    private bool IsDev => _environment.IsDevelopment();

    private string RefreshCookieName => AuthRefreshCookie.EmitName(IsDev);

    private bool TryReadRefreshCookie(out string token)
        => AuthRefreshCookie.TryRead(Request.Cookies, IsDev, out token);

    private void SetRefreshCookie(RefreshTokenIssue refresh)
    {
        // Emite só o nome novo; remove o legado para migrar a sessão sem derrubá-la.
        Response.Cookies.Delete(AuthRefreshCookie.LegacyName(IsDev), CookieClearOptions());
        Response.Cookies.Append(RefreshCookieName, refresh.Token, new CookieOptions
        {
            HttpOnly = true,
            Secure = !IsDev,
            SameSite = SameSiteMode.Strict,
            Path = "/",
            Expires = refresh.ExpiresAt,
            IsEssential = true
        });
    }

    private void ClearRefreshCookie()
    {
        foreach (var name in AuthRefreshCookie.ReadableNames(IsDev))
            Response.Cookies.Delete(name, CookieClearOptions());
    }

    private CookieOptions CookieClearOptions() => new()
    {
        HttpOnly = true,
        Secure = !IsDev,
        SameSite = SameSiteMode.Strict,
        Path = "/"
    };

    private string? ClientIp() => HttpContext.Connection.RemoteIpAddress?.ToString();
}

public sealed record RegisterRequest(
    [Required(ErrorMessage = "Informe seu nome e sobrenome."), StringLength(200, MinimumLength = 2, ErrorMessage = "O nome completo deve ter entre 2 e 200 caracteres.")] string FullName,
    [Required, EmailAddress, StringLength(320)] string Email,
    [Required, StringLength(128, MinimumLength = 10)] string Password);
public sealed record InvitationTokenRequest([Required, StringLength(512)] string Token);
public sealed record InvitationAccountRequest(
    [Required, StringLength(512)] string Token,
    [Required, StringLength(128)] string Password,
    bool CreateAccount,
    [StringLength(200)] string? FullName,
    [StringLength(128)] string? ConfirmPassword);
public sealed record LoginRequest(
    [Required, EmailAddress, StringLength(320)] string Email,
    [Required, StringLength(128)] string Password);
public sealed record ConfirmEmailRequest(
    [Required] string UserId,
    [Required] string Token);
public sealed record ForgotPasswordRequest(
    [Required(ErrorMessage = "Informe o e-mail."), EmailAddress(ErrorMessage = "Informe um e-mail válido."),
        StringLength(320, ErrorMessage = "Informe um e-mail válido.")] string Email);
public sealed record ResetPasswordRequest(
    [Required(ErrorMessage = "Este link está incompleto. Peça um novo link para redefinir a senha.")] string UserId,
    [Required(ErrorMessage = "Este link está incompleto. Peça um novo link para redefinir a senha.")] string Token,
    [Required(ErrorMessage = "Informe a nova senha."),
        StringLength(128, MinimumLength = 10, ErrorMessage = "A senha deve ter entre 10 e 128 caracteres.")] string NewPassword);
public sealed record AuthResponse(string AccessToken, string TokenType, int ExpiresIn);
public sealed record RegisterResponse(bool RequiresEmailConfirmation, string UserId, string? DevelopmentToken);
public sealed record RecoveryAcceptedResponse(string? DevelopmentUserId = null, string? DevelopmentToken = null);

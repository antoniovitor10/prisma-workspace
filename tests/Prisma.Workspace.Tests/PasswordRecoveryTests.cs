using System.Security.Claims;
using System.Text.RegularExpressions;
using System.Web;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging.Abstractions;
using Prisma.Workspace.Api.Controllers;
using Prisma.Workspace.Api.Middleware;
using Prisma.Workspace.Api.OpenApi;
using Prisma.Workspace.Api.Services;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Entities;
using Prisma.Workspace.Infrastructure.Persistence;
using Prisma.Workspace.Infrastructure.Services;
using Prisma.Workspace.Infrastructure.Tenancy;

namespace Prisma.Workspace.Tests;

public class PasswordRecoveryTests
{
    private static string NewPassword() => "Aa1!" + Guid.NewGuid().ToString("N");

    [Fact]
    public async Task LinkFromTheEmailResetsThePasswordOnceAndRevokesEverySession()
    {
        await using var f = await Fixture.CreateAsync();
        var refresh = await f.Refresh.IssueAsync(f.User.Id, null);
        var (userId, token) = await f.RequestLinkAsync();
        var password = NewPassword();

        Assert.IsType<NoContentResult>(await f.Controller.ResetPassword(new(userId, token, password), default));
        Assert.True(await f.Users.CheckPasswordAsync(f.User, password));
        Assert.False(await f.Users.CheckPasswordAsync(f.User, f.OldPassword));
        Assert.Null(await f.Refresh.RotateAsync(refresh.Token, null));

        var reused = ErrorOf(await f.Controller.ResetPassword(new(userId, token, NewPassword()), default));
        Assert.Contains("Este link é inválido ou já expirou", reused);
        Assert.True(await f.Users.CheckPasswordAsync(f.User, password));
    }

    [Fact]
    public async Task UnknownAccountAndInvalidCodeGiveTheSameAnswer()
    {
        await using var f = await Fixture.CreateAsync();
        var (_, token) = await f.RequestLinkAsync();
        Assert.Equal(
            ErrorOf(await f.Controller.ResetPassword(new(Guid.NewGuid().ToString(), token, NewPassword()), default)),
            ErrorOf(await f.Controller.ResetPassword(new(f.User.Id, "codigo-invalido", NewPassword()), default)));
    }

    [Fact]
    public async Task RequestingForUnknownEmailGivesTheSameAnswerAndSendsNothing()
    {
        await using var f = await Fixture.CreateAsync();
        var known = Assert.IsType<AcceptedResult>(await f.Controller.ForgotPassword(new(f.User.Email!), default));
        var sent = f.Mail.Sent.Count;
        var unknown = Assert.IsType<AcceptedResult>(await f.Controller.ForgotPassword(new("ninguem@example.test"), default));
        Assert.Equal(known.Value, unknown.Value);
        Assert.Equal(sent, f.Mail.Sent.Count);
    }

    [Fact]
    public async Task WeakPasswordIsExplainedAndKeepsTheLinkValid()
    {
        await using var f = await Fixture.CreateAsync();
        var (userId, token) = await f.RequestLinkAsync();
        Assert.Contains("caractere especial", ErrorOf(await f.Controller.ResetPassword(new(userId, token, "Abcdefghi12"), default)));
        Assert.IsType<NoContentResult>(await f.Controller.ResetPassword(new(userId, token, NewPassword()), default));
    }

    [Fact]
    public async Task ResetReleasesTheAutomaticLockoutButNotALongerBlock()
    {
        await using var f = await Fixture.CreateAsync();
        for (var attempt = 0; attempt < 5; attempt++) await f.Users.AccessFailedAsync(f.User);
        Assert.True(await f.Users.IsLockedOutAsync(f.User));
        var (userId, token) = await f.RequestLinkAsync();
        Assert.IsType<NoContentResult>(await f.Controller.ResetPassword(new(userId, token, NewPassword()), default));
        Assert.False(await f.Users.IsLockedOutAsync(f.User));

        await f.Users.SetLockoutEndDateAsync(f.User, DateTimeOffset.UtcNow.AddYears(1));
        (userId, token) = await f.RequestLinkAsync();
        Assert.IsType<NoContentResult>(await f.Controller.ResetPassword(new(userId, token, NewPassword()), default));
        Assert.True(await f.Users.IsLockedOutAsync(f.User));
    }

    [Fact]
    public async Task RejectedResetDoesNotReleaseTheLockout()
    {
        await using var f = await Fixture.CreateAsync();
        for (var attempt = 0; attempt < 5; attempt++) await f.Users.AccessFailedAsync(f.User);
        ErrorOf(await f.Controller.ResetPassword(new(f.User.Id, "codigo-invalido", NewPassword()), default));
        Assert.True(await f.Users.IsLockedOutAsync(f.User));
    }

    [Fact]
    public async Task RecentlyRotatedTokenCannotReopenASessionClosedByTheReset()
    {
        await using var f = await Fixture.CreateAsync();
        var first = await f.Refresh.IssueAsync(f.User.Id, null);
        Assert.NotNull(await f.Refresh.RotateAsync(first.Token, null));
        // Corrida legítima dentro da tolerância continua aceita enquanto a família está ativa.
        Assert.NotNull(await f.Refresh.RotateAsync(first.Token, null));
        await f.Refresh.RevokeAllForUserAsync(f.User.Id, null);
        Assert.Null(await f.Refresh.RotateAsync(first.Token, null));
    }

    [Theory]
    [InlineData("CfDJ8ab+cd/ef==")]
    [InlineData("CfDJ8abcdefg")]
    [InlineData("CfDJ8abcdef+/w=")]
    public void LinkTokenIsUrlSafeAndReturnsToTheOriginal(string token)
    {
        var token4 = token.TrimEnd('=').PadRight((token.TrimEnd('=').Length + 3) / 4 * 4, '=');
        var encoded = EmailLinkToken.Encode(token4);
        Assert.Equal(Uri.EscapeDataString(encoded), encoded);
        Assert.Equal(token4, EmailLinkToken.Decode(encoded));
        // Link já enviado, com o código original, inclusive quando o leitor de e-mail trocou "+" por espaço.
        Assert.Equal(token4, EmailLinkToken.Decode(token4));
        Assert.Equal(token4, EmailLinkToken.Decode(token4.Replace('+', ' ')));
    }

    [Theory]
    [InlineData("/api/auth/reset-password", true)]
    [InlineData("/api/auth/logout", true)]
    [InlineData("/api/authorization", false)]
    [InlineData("/api/projects", false)]
    public async Task SessionOfAnotherOrganizationOnlyStopsBusinessRoutes(string path, bool reaches)
    {
        await using var db = new AppDbContext(InMemory());
        var organization = new CurrentOrganizationContext();
        var reached = false;
        var middleware = new OrganizationContextMiddleware(_ => { reached = true; return Task.CompletedTask; });
        var http = new DefaultHttpContext();
        http.Request.Path = path;
        http.Request.Headers[OrganizationContextMiddleware.HeaderName] = Guid.NewGuid().ToString();
        http.User = new ClaimsPrincipal(new ClaimsIdentity([new(ClaimTypes.NameIdentifier, "outra-conta")], "test"));
        await middleware.InvokeAsync(http, db, organization);
        Assert.Equal(reaches, reached);
        Assert.Null(organization.OrganizationId);
        if (!reaches) Assert.Equal(403, http.Response.StatusCode);
    }

    private static string ErrorOf(IActionResult result)
    {
        var bad = Assert.IsType<BadRequestObjectResult>(result);
        var body = Assert.IsType<ValidationErrorResponse>(bad.Value);
        return string.Join(" ", body.Errors.Select(pair => $"{pair.Key}: {string.Join(" ", pair.Value)}"));
    }

    private static DbContextOptions<AppDbContext> InMemory()
        => new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;

    private sealed class Fixture : IAsyncDisposable
    {
        private ServiceProvider _provider = null!;
        public required string OldPassword { get; init; }
        public MailFake Mail { get; } = new();
        public AuthController Controller { get; private set; } = null!;
        public UserManager<IdentityUser> Users { get; private set; } = null!;
        public IRefreshTokenService Refresh { get; private set; } = null!;
        public IdentityUser User { get; private set; } = null!;

        public static async Task<Fixture> CreateAsync()
        {
            var f = new Fixture { OldPassword = NewPassword() };
            var configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            { ["FrontendBaseUrl"] = "https://prisma.example.test/" }).Build();
            var database = Guid.NewGuid().ToString();
            var services = new ServiceCollection().AddLogging().AddHttpContextAccessor()
                .AddSingleton<IConfiguration>(configuration)
                .AddDbContext<AppDbContext>(options => options.UseInMemoryDatabase(database));
            services.AddSingleton<IDataProtectionProvider, EphemeralDataProtectionProvider>();
            services.AddAuthentication();
            services.AddIdentityCore<IdentityUser>(options =>
                {
                    options.Password.RequiredLength = 10;
                    options.Lockout.MaxFailedAccessAttempts = 5;
                    options.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(15);
                })
                .AddSignInManager().AddErrorDescriber<PortugueseIdentityErrorDescriber>()
                .AddDefaultTokenProviders().AddEntityFrameworkStores<AppDbContext>();
            f._provider = services.BuildServiceProvider();
            var db = f._provider.GetRequiredService<AppDbContext>();
            f.Users = f._provider.GetRequiredService<UserManager<IdentityUser>>();
            f.Refresh = new RefreshTokenService(db, configuration);
            f.User = new IdentityUser { UserName = "ana@example.test", Email = "ana@example.test", EmailConfirmed = true };
            Assert.True((await f.Users.CreateAsync(f.User, f.OldPassword)).Succeeded);
            f.Controller = new AuthController(f.Users, f._provider.GetRequiredService<SignInManager<IdentityUser>>(),
                new JwtTokenService(configuration), f.Refresh, f.Mail, new EnvironmentFake(), configuration,
                NullLogger<AuthController>.Instance)
            { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() } };
            return f;
        }

        public async Task<(string UserId, string Token)> RequestLinkAsync()
        {
            Assert.IsType<AcceptedResult>(await Controller.ForgotPassword(new(User.Email!), default));
            var link = new Uri(Regex.Match(Mail.Sent[^1], @"https?://\S+").Value);
            Assert.Equal("https://prisma.example.test/auth", link.GetLeftPart(UriPartial.Path));
            var query = HttpUtility.ParseQueryString(link.Query);
            Assert.Equal("reset-password", query["mode"]);
            return (query["userId"]!, query["token"]!);
        }

        public async ValueTask DisposeAsync() => await _provider.DisposeAsync();
    }

    private sealed class MailFake : IApplicationEmailSender
    {
        public List<string> Sent { get; } = [];
        public bool IsConfigured => true;
        public bool CanExposeLocalToken => false;
        public Task<bool> SendAsync(string email, string subject, string body, CancellationToken cancellationToken = default)
        {
            Sent.Add(body);
            return Task.FromResult(true);
        }
    }

    private sealed class EnvironmentFake : IWebHostEnvironment
    {
        public string EnvironmentName { get; set; } = "Production";
        public string ApplicationName { get; set; } = "Tests";
        public string WebRootPath { get; set; } = "";
        public IFileProvider WebRootFileProvider { get; set; } = new NullFileProvider();
        public string ContentRootPath { get; set; } = "";
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}

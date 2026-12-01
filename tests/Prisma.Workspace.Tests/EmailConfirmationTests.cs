using System.Text.RegularExpressions;
using System.Web;
using MediatR;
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
using Prisma.Workspace.Api.OpenApi;
using Prisma.Workspace.Api.Services;
using Prisma.Workspace.Application;
using Prisma.Workspace.Application.Features.Auth;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Infrastructure.Persistence;
using Prisma.Workspace.Infrastructure.Services;

namespace Prisma.Workspace.Tests;

public class EmailConfirmationTests
{
    private static string NewPassword() => "Aa1!" + Guid.NewGuid().ToString("N");

    [Fact]
    public async Task ResendAnswersTheSameForUnknownConfirmedAndPendingAccounts()
    {
        await using var f = await Fixture.CreateAsync();
        await f.CreateUserAsync("confirmada@example.test", confirmed: true);
        await f.CreateUserAsync("pendente@example.test", confirmed: false);

        var answers = new[] { "ninguem@example.test", "confirmada@example.test", "pendente@example.test" }
            .Select(email => Assert.IsType<AcceptedResult>(f.Controller.ResendConfirmation(new(email), f.Queue)))
            .ToArray();
        Assert.Single(answers.Select(answer => answer.Value).Distinct());
        // A resposta sai antes de qualquer consulta ou envio.
        Assert.Empty(f.Mail.Sent);

        Assert.Equal("pendente@example.test", Assert.Single(await f.DrainAsync(3)).To);
    }

    [Fact]
    public async Task ResentLinkConfirmsAndAllowsSignIn()
    {
        await using var f = await Fixture.CreateAsync();
        var user = await f.CreateUserAsync("ana@example.test", confirmed: false);
        f.Controller.ResendConfirmation(new(" ANA@example.test "), f.Queue);
        var (userId, token) = Fixture.Link(Assert.Single(await f.DrainAsync(1)).Body, "confirm-email");
        Assert.False((await f.ReloadAsync(user.Id)).EmailConfirmed);
        Assert.IsType<NoContentResult>(await f.Controller.ConfirmEmail(new(userId, token)));
        Assert.True((await f.ReloadAsync(user.Id)).EmailConfirmed);
    }

    [Fact]
    public async Task FailingMessageDoesNotStopTheQueue()
    {
        await using var f = await Fixture.CreateAsync();
        await f.CreateUserAsync("falha@example.test", confirmed: false);
        await f.CreateUserAsync("ana@example.test", confirmed: false);
        f.Mail.ThrowFor = "falha@example.test";
        f.Controller.ResendConfirmation(new("falha@example.test"), f.Queue);
        f.Controller.ResendConfirmation(new("ana@example.test"), f.Queue);
        Assert.Equal("ana@example.test", Assert.Single(await f.DrainAsync(2)).To);
    }

    [Fact]
    public async Task InstallationWithoutEmailSaysSoForEveryAccount()
    {
        await using var f = await Fixture.CreateAsync();
        await f.CreateUserAsync("pendente@example.test", confirmed: false);
        f.Mail.IsConfigured = false;
        foreach (var email in new[] { "ninguem@example.test", "pendente@example.test" })
        {
            var result = Assert.IsType<ObjectResult>(f.Controller.ResendConfirmation(new(email), f.Queue));
            Assert.Equal(503, result.StatusCode);
            Assert.Equal("email_unavailable", Assert.IsType<ProblemDetails>(result.Value).Type);
        }
        Assert.Empty(await f.DrainAsync(0));
    }

    [Fact]
    public async Task ResetOnAPendingAccountReplacesTheOldLinkAndDoesNotConfirm()
    {
        await using var f = await Fixture.CreateAsync();
        var user = await f.CreateUserAsync("ana@example.test", confirmed: false);
        var oldLink = await f.Users.GenerateEmailConfirmationTokenAsync(user);
        await f.Controller.ForgotPassword(new(user.Email!), default);
        var (userId, token) = Fixture.Link(f.Mail.Sent[^1].Body, "reset-password");

        var ok = Assert.IsType<OkObjectResult>(await f.Controller.ResetPassword(new(userId, token, NewPassword()), default));
        Assert.Equal(new ResetPasswordResponse(true, true), ok.Value);
        Assert.False((await f.ReloadAsync(user.Id)).EmailConfirmed);

        Assert.IsType<BadRequestObjectResult>(await f.Controller.ConfirmEmail(new(user.Id, oldLink)));
        var (confirmId, newLink) = Fixture.Link(f.Mail.Sent[^1].Body, "confirm-email");
        Assert.IsType<NoContentResult>(await f.Controller.ConfirmEmail(new(confirmId, newLink)));
    }

    [Fact]
    public async Task ResetReportsWhenTheNewConfirmationCouldNotBeSent()
    {
        await using var f = await Fixture.CreateAsync();
        var user = await f.CreateUserAsync("ana@example.test", confirmed: false);
        await f.Controller.ForgotPassword(new(user.Email!), default);
        var (userId, token) = Fixture.Link(f.Mail.Sent[^1].Body, "reset-password");
        f.Mail.Fails = true;
        var password = NewPassword();
        var ok = Assert.IsType<OkObjectResult>(await f.Controller.ResetPassword(new(userId, token, password), default));
        Assert.Equal(new ResetPasswordResponse(true, false), ok.Value);
        Assert.True(await f.Users.CheckPasswordAsync(await f.ReloadAsync(user.Id), password));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task RegistrationReportsWhetherTheEmailWasSent(bool fails)
    {
        await using var f = await Fixture.CreateAsync();
        f.Mail.Fails = fails;
        var accepted = Assert.IsType<AcceptedResult>(await f.Controller.Register(
            new("Ana Alves", "ana@example.test", NewPassword()), f.Mediator, default));
        Assert.Equal(!fails, Assert.IsType<RegisterResponse>(accepted.Value).ConfirmationEmailSent);
    }

    [Fact]
    public async Task UnknownAccountAndInvalidCodeGiveTheSameConfirmationError()
    {
        await using var f = await Fixture.CreateAsync();
        var user = await f.CreateUserAsync("ana@example.test", confirmed: false);
        Assert.Equal(
            ErrorOf(await f.Controller.ConfirmEmail(new(Guid.NewGuid().ToString(), "codigo-invalido"))),
            ErrorOf(await f.Controller.ConfirmEmail(new(user.Id, "codigo-invalido"))));
    }

    private static string ErrorOf(IActionResult result)
        => string.Join(" ", Assert.IsType<ValidationErrorResponse>(
            Assert.IsType<BadRequestObjectResult>(result).Value).Errors.SelectMany(pair => pair.Value));

    private sealed class Fixture : IAsyncDisposable
    {
        private ServiceProvider _provider = null!;
        public MailFake Mail { get; } = new();
        public EmailConfirmationResendQueue Queue { get; } = new();
        public AuthController Controller { get; private set; } = null!;
        public UserManager<IdentityUser> Users { get; private set; } = null!;
        public IMediator Mediator => _provider.GetRequiredService<IMediator>();

        public static async Task<Fixture> CreateAsync()
        {
            var f = new Fixture();
            var configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            { ["FrontendBaseUrl"] = "https://prisma.example.test/" }).Build();
            var database = Guid.NewGuid().ToString();
            var services = new ServiceCollection().AddLogging().AddHttpContextAccessor().AddApplication()
                .AddSingleton<IConfiguration>(configuration)
                .AddSingleton<IApplicationEmailSender>(f.Mail)
                .AddScoped<IEmailConfirmationService, EmailConfirmationService>()
                .AddScoped<IUserRegistrationService, UserRegistrationService>()
                .AddDbContext<AppDbContext>(options => options.UseInMemoryDatabase(database));
            services.AddSingleton<IDataProtectionProvider, EphemeralDataProtectionProvider>();
            services.AddAuthentication();
            services.AddIdentityCore<IdentityUser>(options => options.Password.RequiredLength = 10)
                .AddSignInManager().AddErrorDescriber<PortugueseIdentityErrorDescriber>()
                .AddDefaultTokenProviders().AddEntityFrameworkStores<AppDbContext>();
            f._provider = services.BuildServiceProvider();
            f.Users = f._provider.GetRequiredService<UserManager<IdentityUser>>();
            f.Controller = new AuthController(f.Users, f._provider.GetRequiredService<SignInManager<IdentityUser>>(),
                new JwtTokenService(configuration),
                new RefreshTokenService(f._provider.GetRequiredService<AppDbContext>(), configuration),
                f.Mail, new EnvironmentFake(), configuration, NullLogger<AuthController>.Instance)
            { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() } };
            await Task.CompletedTask;
            return f;
        }

        public async Task<IdentityUser> CreateUserAsync(string email, bool confirmed)
        {
            var user = new IdentityUser { UserName = email, Email = email, EmailConfirmed = confirmed };
            Assert.True((await Users.CreateAsync(user, NewPassword())).Succeeded);
            return user;
        }

        public async Task<IdentityUser> ReloadAsync(string userId)
        {
            await using var scope = _provider.CreateAsyncScope();
            return (await scope.ServiceProvider.GetRequiredService<UserManager<IdentityUser>>().FindByIdAsync(userId))!;
        }

        /// <summary>Roda o worker de verdade até ele tratar os pedidos e devolve o que foi enviado.</summary>
        public async Task<List<(string To, string Body)>> DrainAsync(int handled)
        {
            var counter = new CountingScopes(_provider.GetRequiredService<IServiceScopeFactory>());
            using var worker = new EmailConfirmationResendWorker(Queue, counter, NullLogger<EmailConfirmationResendWorker>.Instance);
            await worker.StartAsync(default);
            var deadline = DateTime.UtcNow.AddSeconds(10);
            while (counter.Closed < handled && DateTime.UtcNow < deadline) await Task.Delay(10);
            Assert.Equal(handled, counter.Closed);
            await worker.StopAsync(default);
            return Mail.Sent;
        }

        public static (string UserId, string Token) Link(string body, string mode)
        {
            var link = new Uri(Regex.Match(body, @"https?://\S+").Value);
            Assert.Equal("https://prisma.example.test/auth", link.GetLeftPart(UriPartial.Path));
            var query = HttpUtility.ParseQueryString(link.Query);
            Assert.Equal(mode, query["mode"]);
            return (query["userId"]!, query["token"]!);
        }

        public async ValueTask DisposeAsync() => await _provider.DisposeAsync();
    }

    private sealed class CountingScopes(IServiceScopeFactory inner) : IServiceScopeFactory
    {
        private int _closed;
        public int Closed => Volatile.Read(ref _closed);
        public IServiceScope CreateScope() => new Scope(inner.CreateScope(), () => Interlocked.Increment(ref _closed));

        private sealed class Scope(IServiceScope scope, Action closed) : IServiceScope
        {
            public IServiceProvider ServiceProvider => scope.ServiceProvider;
            public void Dispose() { scope.Dispose(); closed(); }
        }
    }

    private sealed class MailFake : IApplicationEmailSender
    {
        public List<(string To, string Body)> Sent { get; } = [];
        public bool IsConfigured { get; set; } = true;
        public bool Fails { get; set; }
        public string? ThrowFor { get; set; }
        public bool CanExposeLocalToken => false;
        public Task<bool> SendAsync(string email, string subject, string body, CancellationToken cancellationToken = default)
        {
            if (email == ThrowFor) throw new InvalidOperationException("SMTP indisponível.");
            if (Fails) return Task.FromResult(false);
            Sent.Add((email, body));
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

using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting.Internal;
using Microsoft.Extensions.Logging.Abstractions;
using Prisma.Workspace.Application.Features.ExternalPortal;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Entities;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Domain.Exceptions;
using Prisma.Workspace.Infrastructure.Identity;
using Prisma.Workspace.Infrastructure.Repositories;
using Prisma.Workspace.Infrastructure.Services;

namespace Prisma.Workspace.Tests;

/// <summary>Triagem, avisos ao solicitante, visão do solicitante externo e links da busca.</summary>
public class ExternalPortalRequestsTests
{
    [Fact]
    public async Task Enviar_ao_Kanban_em_coluna_concluida_conclui_e_registra_o_historico()
    {
        await using var s = await Scenario.CreateAsync();
        await s.TriageAsync(ExternalRequestTriageAction.SentToKanban, stageId: s.Done.Id);

        var item = await s.ItemAsync();
        Assert.NotNull(item.CompletedAt);
        Assert.Equal(s.Done.Id, item.StageId);
        var closed = Assert.Single(item.StageHistories, x => x.StageId == s.Todo.Id);
        var open = Assert.Single(item.StageHistories, x => x.LeftAt is null);
        Assert.Equal(s.Done.Id, open.StageId);
        Assert.Equal(open.EnteredAt, closed.LeftAt);
        Assert.Equal("actor", open.ActorId);
    }

    [Fact]
    public async Task Sair_da_coluna_concluida_reabre_e_repetir_a_coluna_nao_duplica_historico()
    {
        await using var s = await Scenario.CreateAsync();
        await s.TriageAsync(ExternalRequestTriageAction.SentToKanban, stageId: s.Done.Id);
        var completedAt = (await s.ItemAsync()).CompletedAt;
        await s.TriageAsync(ExternalRequestTriageAction.SentToKanban, stageId: s.Done.Id);
        var repeated = await s.ItemAsync();
        Assert.Equal(completedAt, repeated.CompletedAt);
        Assert.Equal(2, repeated.StageHistories.Count);

        await s.TriageAsync(ExternalRequestTriageAction.SentToKanban, stageId: s.Doing.Id);
        var reopened = await s.ItemAsync();
        Assert.Null(reopened.CompletedAt);
        Assert.NotNull(reopened.StartDate);
        Assert.Equal(s.Doing.Id, Assert.Single(reopened.StageHistories, x => x.LeftAt is null).StageId);
        Assert.Equal(3, reopened.StageHistories.Count);
    }

    [Fact]
    public async Task Relacionar_ao_projeto_registra_o_historico_de_coluna()
    {
        await using var s = await Scenario.CreateAsync();
        await s.TriageAsync(ExternalRequestTriageAction.ProjectChanged, stageId: s.Done.Id);
        var item = await s.ItemAsync();
        Assert.NotNull(item.CompletedAt);
        Assert.Equal(s.Done.Id, Assert.Single(item.StageHistories, x => x.LeftAt is null).StageId);
    }

    [Fact]
    public async Task Recusa_vira_mensagem_publica_e_email_so_com_a_justificativa()
    {
        await using var s = await Scenario.CreateAsync();
        await s.TriageAsync(ExternalRequestTriageAction.Rejected, reason: "  Fora do nosso atendimento.  ", message: "nota interna");

        var sent = Assert.Single(s.Mail.Rejections);
        Assert.Equal(("cliente@example.test", "PROT-1", "Fora do nosso atendimento."), (sent.Email, sent.Protocol, sent.Reason));
        Assert.Equal("/portal/portal-teste/acompanhar?protocol=PROT-1", sent.Path);
        Assert.Empty(s.Mail.InformationRequests);
        var tracking = await new GetExternalRequestQueryHandler(new ExternalPortalRepository(s.Fixture.Db))
            .Handle(new GetExternalRequestQuery("PROT-1", "", "cliente@example.test"), default);
        var message = Assert.Single(tracking.Messages);
        Assert.Equal(ExternalRequestMessageAuthor.Agent, message.AuthorType);
        Assert.Equal("Solicitação recusada. Justificativa: Fora do nosso atendimento.", message.Content);
        Assert.True((await s.ItemAsync()).IsArchived);
    }

    [Fact]
    public async Task Falha_do_email_nao_desfaz_a_recusa_e_recusa_sem_justificativa_nao_avisa_ninguem()
    {
        await using var s = await Scenario.CreateAsync();
        await Assert.ThrowsAsync<DomainException>(() => s.TriageAsync(ExternalRequestTriageAction.Rejected, reason: "  "));
        Assert.Empty(s.Mail.Rejections);

        s.Mail.Fail = true;
        await s.TriageAsync(ExternalRequestTriageAction.Rejected, reason: "Duplicada por engano.");
        Assert.Equal(1, await s.Fixture.Db.ExternalRequestMessages.CountAsync());
    }

    [Fact]
    public async Task Pedir_informacoes_continua_com_o_proprio_email()
    {
        await using var s = await Scenario.CreateAsync();
        await s.TriageAsync(ExternalRequestTriageAction.InformationRequested, reason: "interno", message: "Qual o setor?");
        Assert.Equal("Qual o setor?", Assert.Single(s.Mail.InformationRequests));
        Assert.Empty(s.Mail.Rejections);
    }

    [Theory]
    [InlineData("confirmation")]
    [InlineData("information")]
    [InlineData("rejected")]
    [InlineData("reply")]
    public async Task Todo_email_do_portal_leva_o_link_com_o_dominio_do_FrontendBaseUrl(string kind)
    {
        using var smtp = new SmtpDouble();
        var sender = new PortalEmailSender(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["FrontendBaseUrl"] = "https://prisma.example.test/",
            ["PortalEmail:Host"] = "127.0.0.1", ["PortalEmail:Port"] = smtp.Port.ToString(),
            ["PortalEmail:Sender"] = "nao-responda@example.test", ["PortalEmail:EnableSsl"] = "false"
        }).Build(), NullLogger<PortalEmailSender>.Instance, new HostingEnvironment { EnvironmentName = "Production" });
        const string path = "/portal/demo/acompanhar?protocol=PROT-1";
        const string to = "cliente@example.test";
        var delivered = kind switch
        {
            "confirmation" => await sender.SendRequestConfirmationAsync(to, "Demo", "PROT-1", "CHAVE", path, null),
            "information" => await sender.SendInformationRequestedAsync(to, "Demo", "PROT-1", "Qual o setor?", path),
            "rejected" => await sender.SendRequestRejectedAsync(to, "Demo", "PROT-1", "Fora do escopo.", path),
            _ => await sender.SendPublicReplyAsync(to, "Demo", "PROT-1", "Resolvido.", path)
        };
        Assert.True(delivered);
        var link = Regex.Match(await smtp.BodyAsync(), @"\S*/portal/\S+").Value;
        Assert.Equal("https://prisma.example.test" + path, link);
    }

    [Fact]
    public async Task Solicitante_externo_ve_as_proprias_solicitacoes_e_so_elas_sem_dados_internos()
    {
        await using var s = await Scenario.CreateAsync(OrganizationRole.ExternalRequester, "Actor@Example.test");
        // Mesmo participando do projeto, o perfil externo não vê a fila dos outros.
        await s.AddRequestAsync("PROT-2", "outra@example.test", null);
        await s.AddRequestAsync("PROT-3", "actor@example.test", null);
        await s.AddRequestAsync("PROT-4", "outro-email@example.test", "actor");
        var own = await s.ListAsync();
        Assert.Equal(["PROT-3", "PROT-4"], own.Select(x => x.Protocol).Order());
        Assert.All(own, x =>
        {
            Assert.Empty(x.TriageEvents);
            Assert.Null(x.ResponsibleId);
            Assert.Null(x.StageId);
            Assert.Null(x.TeamId);
        });
    }

    [Fact]
    public async Task Solicitante_externo_sem_solicitacao_ve_lista_vazia_e_a_equipe_continua_vendo_a_fila()
    {
        await using var external = await Scenario.CreateAsync(OrganizationRole.ExternalRequester);
        Assert.Empty(await external.ListAsync());
        await using var team = await Scenario.CreateAsync();
        Assert.Equal("PROT-1", Assert.Single(await team.ListAsync()).Protocol);
    }

    [Theory]
    [InlineData(OrganizationRole.Administrator)]
    [InlineData(OrganizationRole.ExternalRequester)]
    public async Task Links_da_busca_abrem_rotas_que_existem_no_App(OrganizationRole role)
    {
        await using var s = await Scenario.CreateAsync(role);
        await s.AddRequestAsync("PROT-9", "actor@example.test", "actor");
        // Rotas do App.tsx que recebem resultado de busca dentro da sessão.
        var routes = new Regex(@"^/(projects/[^/?]+/(backlog|sprints|wiki/[^/?]+)|settings|teams|requests)(\?.*)?$");
        var search = new GlobalSearchRepository(s.Fixture.Db, new ProjectAccessBatchTests.Tenant(s.Fixture.Org),
            new ProjectAccessService(s.Fixture.Db, s.Fixture.Permissions));
        var hits = (await search.SearchAsync("actor", 20, "actor"))
            .Concat(await search.SearchAsync("PROT", 20, "actor"))
            .Concat(await search.SearchAsync("Projeto", 20, "actor")).ToList();
        Assert.Contains(hits, x => x.Kind == (role == OrganizationRole.Administrator ? "users" : "requests"));
        Assert.All(hits, x => Assert.Matches(routes, x.Path));
    }

    private sealed class Scenario : IAsyncDisposable
    {
        public ProjectAccessBatchTests.Fixture Fixture { get; private set; } = null!;
        public MailDouble Mail { get; } = new();
        public Stage Todo { get; private set; } = null!;
        public Stage Doing { get; private set; } = null!;
        public Stage Done { get; private set; } = null!;
        private Project _project = null!;
        private Board _board = null!;
        private ExternalPortal _portal = null!;

        public static async Task<Scenario> CreateAsync(
            OrganizationRole role = OrganizationRole.Administrator, string email = "actor@example.test")
        {
            var s = new Scenario { Fixture = await ProjectAccessBatchTests.Fixture.CreateAsync(role) };
            var f = s.Fixture;
            f.Db.Users.Add(new IdentityUser { Id = "actor", UserName = "actor", Email = email });
            s._project = f.Projects[3];
            s._board = new Board { Id = Guid.NewGuid(), OrganizationId = f.Org, ProjectId = s._project.Id,
                OwnerId = "other", Name = "Quadro", CreatedAt = DateTimeOffset.UtcNow };
            Stage NewStage(string name, double position, StageCategory category) => new()
            {
                Id = Guid.NewGuid(), ProjectId = s._project.Id, BoardId = s._board.Id, Name = name,
                Position = position, Category = category, CreatedAt = DateTimeOffset.UtcNow
            };
            s.Todo = NewStage("Fazer", 100, StageCategory.Ready);
            s.Doing = NewStage("Fazendo", 200, StageCategory.InProgress);
            s.Done = NewStage("Feito", 300, StageCategory.Done);
            s._portal = ExternalPortal.Create(f.Org, s._project.Id, s._board.Id, "portal-teste", true, false,
                ExternalPortalAccessMode.PublicLink);
            f.Db.AddRange(s._board, s.Todo, s.Doing, s.Done, s._portal);
            await f.Db.SaveChangesAsync();
            await s.AddRequestAsync("PROT-1", "cliente@example.test", null);
            return s;
        }

        public async Task AddRequestAsync(string protocol, string email, string? requesterId)
        {
            var now = DateTimeOffset.UtcNow;
            var item = new WorkItem { Id = Guid.NewGuid(), BoardId = _board.Id, StageId = Todo.Id, Title = protocol,
                Number = Random.Shared.Next(1, 100_000), RequesterId = requesterId, RequesterName = "Cliente",
                ResponsibleId = "other", TeamId = null, CreatedAt = now, UpdatedAt = now };
            item.StageHistories.Add(new StageHistory { WorkItemId = item.Id, StageId = Todo.Id, EnteredAt = now.AddDays(-1) });
            var request = new ExternalRequest { Id = Guid.NewGuid(), ExternalPortalId = _portal.Id, WorkItemId = item.Id,
                Protocol = protocol, RequesterEmail = email, AccessKeyHash = "hash", CreatedAt = now, UpdatedAt = now };
            request.TriageEvents.Add(new ExternalRequestTriageEvent { Id = Guid.NewGuid(),
                Action = ExternalRequestTriageAction.Submitted, ActorId = "x", ActorName = "x", Description = "interno", CreatedAt = now });
            Fixture.Db.AddRange(item, request);
            await Fixture.Db.SaveChangesAsync();
            Fixture.Db.ChangeTracker.Clear();
        }

        public async Task TriageAsync(ExternalRequestTriageAction action, string? reason = null, string? message = null, Guid? stageId = null)
        {
            var db = Fixture.Db;
            db.ChangeTracker.Clear();
            try
            {
                await new ApplyExternalRequestTriageCommandHandler(new ExternalPortalRepository(db), new ProjectRepository(db),
                        new ProjectAccessService(db, Fixture.Permissions),
                        new UserDirectory(db, new ProjectAccessBatchTests.Tenant(Fixture.Org)), Mail)
                    .Handle(new ApplyExternalRequestTriageCommand("PROT-1", action, reason, message, null, null, null, null,
                        _project.Id, _board.Id, stageId, null, null, "actor", "Atendente"), default);
            }
            finally { db.ChangeTracker.Clear(); }
        }

        public Task<IReadOnlyList<ExternalRequestDto>> ListAsync()
        {
            var db = Fixture.Db;
            var tenant = new ProjectAccessBatchTests.Tenant(Fixture.Org);
            return new GetInternalExternalRequestsQueryHandler(new ExternalPortalRepository(db),
                    new ProjectAccessService(db, Fixture.Permissions), tenant, new OrganizationRepository(db),
                    new UserDirectory(db, tenant))
                .Handle(new GetInternalExternalRequestsQuery("actor"), default);
        }

        public Task<WorkItem> ItemAsync() => Fixture.Db.WorkItems.AsNoTracking().Include(x => x.StageHistories)
            .SingleAsync(x => x.Title == "PROT-1");

        public ValueTask DisposeAsync() => Fixture.DisposeAsync();
    }

    private sealed class MailDouble : IPortalEmailSender
    {
        public List<(string Email, string Protocol, string Reason, string Path)> Rejections { get; } = [];
        public List<string> InformationRequests { get; } = [];
        public bool Fail { get; set; }
        public bool CanExposeLocalCode => false;
        public Task<bool> SendVerificationCodeAsync(string email, string portalName, string code,
            CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<bool> SendRequestConfirmationAsync(string email, string portalName, string protocol, string accessKey,
            string trackingPath, string? confirmationMessage, CancellationToken cancellationToken = default)
            => throw new NotSupportedException();
        public Task<bool> SendInformationRequestedAsync(string email, string portalName, string protocol, string message,
            string trackingPath, CancellationToken cancellationToken = default)
        {
            InformationRequests.Add(message);
            return Task.FromResult(true);
        }
        public Task<bool> SendRequestRejectedAsync(string email, string portalName, string protocol, string reason,
            string trackingPath, CancellationToken cancellationToken = default)
        {
            if (Fail) throw new InvalidOperationException("SMTP indisponível.");
            Rejections.Add((email, protocol, reason, trackingPath));
            return Task.FromResult(true);
        }
        public Task<bool> SendPublicReplyAsync(string email, string portalName, string protocol, string message,
            string trackingPath, CancellationToken cancellationToken = default) => throw new NotSupportedException();
    }

    /// <summary>SMTP mínimo em loopback: recebe um e-mail e devolve o texto decodificado.</summary>
    private sealed class SmtpDouble : IDisposable
    {
        private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
        private readonly Task<string> _received;
        public SmtpDouble() { _listener.Start(); _received = ServeAsync(); }
        public int Port => ((IPEndPoint)_listener.LocalEndpoint).Port;

        private async Task<string> ServeAsync()
        {
            using var client = await _listener.AcceptTcpClientAsync();
            using var reader = new StreamReader(client.GetStream(), Encoding.Latin1);
            await using var writer = new StreamWriter(client.GetStream(), Encoding.ASCII) { NewLine = "\r\n", AutoFlush = true };
            await writer.WriteLineAsync("220 dublê");
            var mail = new StringBuilder();
            while (await reader.ReadLineAsync() is { } line)
            {
                if (line.StartsWith("DATA", StringComparison.OrdinalIgnoreCase))
                {
                    await writer.WriteLineAsync("354 envie");
                    while (await reader.ReadLineAsync() is { } content && content != ".") mail.Append(content).Append("\r\n");
                    await writer.WriteLineAsync("250 ok");
                    break;
                }
                await writer.WriteLineAsync("250 ok");
            }
            return mail.ToString();
        }

        public async Task<string> BodyAsync()
        {
            var raw = await _received.WaitAsync(TimeSpan.FromSeconds(10));
            var split = raw.IndexOf("\r\n\r\n", StringComparison.Ordinal);
            var (headers, content) = (raw[..split].ToLowerInvariant(), raw[(split + 4)..]);
            if (headers.Contains("base64"))
                return Encoding.UTF8.GetString(Convert.FromBase64String(Regex.Replace(content, @"\s", "")));
            return Regex.Replace(content.Replace("=\r\n", ""), "=([0-9A-F]{2})",
                match => ((char)Convert.ToByte(match.Groups[1].Value, 16)).ToString());
        }

        public void Dispose() => _listener.Stop();
    }
}

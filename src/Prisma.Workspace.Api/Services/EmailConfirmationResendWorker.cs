using System.Threading.Channels;
using MediatR;
using Prisma.Workspace.Application.Features.Auth;

namespace Prisma.Workspace.Api.Services;

/// <summary>
/// Pedidos de reenvio da confirmação. A consulta da conta e o envio acontecem depois da resposta: o tempo dela é o
/// mesmo para conta inexistente, confirmada ou pendente. Com a fila cheia, o pedido novo é descartado.
/// </summary>
public sealed class EmailConfirmationResendQueue
{
    private readonly Channel<string> _pending = Channel.CreateBounded<string>(
        new BoundedChannelOptions(200) { FullMode = BoundedChannelFullMode.DropWrite, SingleReader = true });

    public void Enqueue(string email) => _pending.Writer.TryWrite(email);
    public IAsyncEnumerable<string> ReadAllAsync(CancellationToken ct) => _pending.Reader.ReadAllAsync(ct);
}

public sealed class EmailConfirmationResendWorker(
    EmailConfirmationResendQueue queue,
    IServiceScopeFactory scopes,
    ILogger<EmailConfirmationResendWorker> logger) : BackgroundService
{
    private static readonly TimeSpan SendTimeout = TimeSpan.FromSeconds(30);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var email in queue.ReadAllAsync(stoppingToken))
        {
            try
            {
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
                timeout.CancelAfter(SendTimeout);
                await using var scope = scopes.CreateAsyncScope();
                await scope.ServiceProvider.GetRequiredService<IMediator>()
                    .Send(new ResendEmailConfirmationCommand(email), timeout.Token);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
            catch (Exception ex) { logger.LogError(ex, "Falha ao reenviar um e-mail de confirmação."); }
        }
    }
}

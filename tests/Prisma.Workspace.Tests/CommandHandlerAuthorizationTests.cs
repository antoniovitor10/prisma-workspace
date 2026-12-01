using System.Reflection;
using System.Reflection.Emit;
using System.Runtime.CompilerServices;
using MediatR;
using Prisma.Workspace.Application.Interfaces;

namespace Prisma.Workspace.Tests;

/// <summary>
/// Todo comando precisa conferir permissão. O teste lê o IL do Handle e segue as chamadas dentro da
/// aplicação até um serviço de permissão; o que não confere tem motivo escrito aqui.
/// </summary>
public class CommandHandlerAuthorizationTests
{
    private static readonly Dictionary<string, string> Exceptions = new()
    {
        // Portal público: a prova é o protocolo com chave, o convite ou o código, não um perfil.
        ["RequestPortalVerificationCodeCommand"] = "portal público",
        ["CreateExternalRequestCommand"] = "portal público",
        ["SubmitExternalFormCommand"] = "portal público",
        ["AddExternalRequestReplyCommand"] = "portal público: protocolo e chave",
        ["RateExternalRequestCommand"] = "portal público: protocolo e chave",
        ["ConfirmExternalRequestCompletionCommand"] = "portal público: protocolo e chave",
        ["UploadExternalRequestAttachmentCommand"] = "portal público: protocolo e chave",
        // Antes de existir perfil na organização.
        ["RegisterUserCommand"] = "cadastro",
        ["ResendEmailConfirmationCommand"] = "confirmação de e-mail antes do login; resposta neutra e limite de requisições",
        ["CompleteInstallationSetupCommand"] = "instalação de uso único",
        ["CompleteInvitationCommand"] = "aceite de convite: código e e-mail",
        ["AcceptOrganizationInvitationCommand"] = "aceite de convite: código e e-mail",
        ["CreateOrganizationCommand"] = "administrador da plataforma ou primeira organização",
        // Dados da própria pessoa, filtrados pelo usuário da sessão.
        ["MarkNotificationReadCommand"] = "notificação própria",
        ["MarkAllNotificationsReadCommand"] = "notificação própria",
        ["SetNotificationPreferenceCommand"] = "preferência própria",
        ["StopTimerCommand"] = "cronômetro próprio: parar precisa valer mesmo sem acesso",
        ["AddDayJustificationCommand"] = "justificativa própria",
        ["DeleteDayJustificationCommand"] = "justificativa própria",
        ["UpdateMyTaskPrioritiesCommand"] = "ordem pessoal",
        // Decididos no serviço de infraestrutura, com testes próprios.
        ["AiCommand"] = "AiService confere por operação",
        ["AcceptGitWebhookCommand"] = "entrega assinada do provedor"
    };

    private static readonly Type[] Services =
        [typeof(IPermissionService), typeof(IProjectAccessService), typeof(IWorkItemAccessService), typeof(IBoardAccessService)];

    public static TheoryData<string> Commands()
    {
        var data = new TheoryData<string>();
        foreach (var name in Handlers().Select(x => x.Request.Name).Distinct().Order()) data.Add(name);
        return data;
    }

    [Theory]
    [MemberData(nameof(Commands))]
    public void Comando_confere_permissao_ou_tem_excecao_justificada(string command)
    {
        foreach (var (request, handler) in Handlers().Where(x => x.Request.Name == command))
        {
            var method = handler.GetMethod("Handle", [request, typeof(CancellationToken)])!;
            var checks = Checks(method, []);
            if (Exceptions.ContainsKey(command))
                Assert.False(checks, $"{command} já confere permissão; tire da lista de exceções.");
            else
                Assert.True(checks, $"{handler.Name} não confere permissão.");
        }
    }

    [Fact]
    public void Excecoes_so_citam_comandos_existentes()
        => Assert.Empty(Exceptions.Keys.Except(Handlers().Select(x => x.Request.Name)));

    /// <summary>A implementação da aplicação não pode cair no corpo padrão da interface, que só olha o papel.</summary>
    [Fact]
    public void Servico_de_acesso_implementa_a_regra_completa()
    {
        var map = typeof(Prisma.Workspace.Infrastructure.Identity.ProjectAccessService).GetInterfaceMap(typeof(IProjectAccessService));
        Assert.All(map.TargetMethods, x => Assert.Equal(typeof(Prisma.Workspace.Infrastructure.Identity.ProjectAccessService), x.DeclaringType));
    }

    private static IEnumerable<(Type Request, Type Handler)> Handlers()
        => new[] { typeof(IProjectAccessService).Assembly, typeof(Prisma.Workspace.Infrastructure.Identity.PermissionService).Assembly }
            .SelectMany(x => x.GetTypes()).Where(x => x is { IsClass: true, IsAbstract: false })
            .SelectMany(x => x.GetInterfaces().Where(i => i.IsGenericType && i.Name.StartsWith("IRequestHandler`"))
                .Select(i => (Request: i.GetGenericArguments()[0], Handler: x)))
            .Where(x => x.Request.Name.EndsWith("Command"));

    private static bool Checks(MethodBase method, HashSet<MethodBase> visited)
    {
        if (!visited.Add(method) || visited.Count > 400) return false;
        // O corpo de um método async fica na máquina de estados.
        if (method.GetCustomAttribute<AsyncStateMachineAttribute>() is { } machine)
            return Checks(machine.StateMachineType.GetMethod("MoveNext", BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public)!, visited);
        foreach (var called in Called(method))
        {
            var owner = called.DeclaringType;
            if (owner is null) continue;
            if (Services.Contains(owner) && called.Name is "EnsureAsync" or "EnsureAtLeastAsync" or "EnsureCanAsync") return true;
            if (owner.Assembly != typeof(IProjectAccessService).Assembly || owner.IsInterface) continue;
            if (called is MethodInfo { IsAbstract: false } && Checks(called, visited)) return true;
        }
        return false;
    }

    private static readonly Dictionary<short, OpCode> OpCodesByValue = typeof(OpCodes).GetFields(BindingFlags.Public | BindingFlags.Static)
        .Select(x => (OpCode)x.GetValue(null)!).ToDictionary(x => x.Value);

    private static IEnumerable<MethodBase> Called(MethodBase method)
    {
        var il = method.GetMethodBody()?.GetILAsByteArray();
        if (il is null) yield break;
        for (var i = 0; i < il.Length;)
        {
            short value = il[i++];
            if (value == 0xFE) value = unchecked((short)(0xFE00 | il[i++]));
            var code = OpCodesByValue[value];
            if (code.OperandType == OperandType.InlineMethod)
            {
                MethodBase? target = null;
                try
                {
                    target = method.Module.ResolveMethod(BitConverter.ToInt32(il, i),
                        method.DeclaringType?.GetGenericArguments(), method.IsGenericMethod ? method.GetGenericArguments() : null);
                }
                catch (ArgumentException) { }
                if (target is not null) yield return target;
            }
            i += code.OperandType switch
            {
                OperandType.InlineNone => 0,
                OperandType.ShortInlineBrTarget or OperandType.ShortInlineI or OperandType.ShortInlineVar => 1,
                OperandType.InlineVar => 2,
                OperandType.InlineI8 or OperandType.InlineR => 8,
                OperandType.InlineSwitch => 4 + 4 * BitConverter.ToInt32(il, i),
                _ => 4
            };
        }
    }
}

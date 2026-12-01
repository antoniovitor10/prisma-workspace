using Prisma.Workspace.Domain.Enums;

namespace Prisma.Workspace.Domain.Authorization;

/// <summary>
/// Perfis oferecidos hoje. Os demais continuam válidos para quem já os tem e podem ser trocados por
/// um destes, mas não são atribuídos de novo.
/// </summary>
public static class OrganizationRoleCatalog
{
    public static readonly IReadOnlyList<OrganizationRole> Assignable =
    [
        OrganizationRole.Administrator, OrganizationRole.Manager,
        OrganizationRole.TeamMember, OrganizationRole.ExternalRequester
    ];

    public static bool IsAssignable(OrganizationRole role) => Assignable.Contains(role);
}

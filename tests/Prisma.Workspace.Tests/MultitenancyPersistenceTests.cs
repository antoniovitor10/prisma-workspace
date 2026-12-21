using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Entities;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Infrastructure.Persistence;
using Prisma.Workspace.Infrastructure.Repositories;
using Microsoft.EntityFrameworkCore;

namespace Prisma.Workspace.Tests;

public class MultitenancyPersistenceTests
{
    private sealed class OrganizationContext(Guid? organizationId) : IOrganizationContext
    {
        public Guid? OrganizationId { get; } = organizationId;
    }

    [Fact]
    public async Task GlobalFilters_ReturnOnlyTheActiveOrganization()
    {
        var database = $"tenant-{Guid.NewGuid()}";
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(database)
            .Options;
        var organizationA = Guid.NewGuid();
        var organizationB = Guid.NewGuid();

        await using (var seed = new AppDbContext(options))
        {
            seed.Organizations.AddRange(
                NewOrganization(organizationA, "a"),
                NewOrganization(organizationB, "b"));
            seed.Boards.AddRange(
                NewBoard(organizationA, "Quadro A"),
                NewBoard(organizationB, "Quadro B"));
            await seed.SaveChangesAsync();
        }

        await using var contextA = new AppDbContext(options, new OrganizationContext(organizationA));
        var boards = await contextA.Boards.AsNoTracking().ToListAsync();

        var board = Assert.Single(boards);
        Assert.Equal("Quadro A", board.Name);
    }

    [Fact]
    public async Task SaveChanges_AutomaticallyStampsNewRootAndRejectsAnotherTenant()
    {
        var organizationId = Guid.NewGuid();
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"tenant-{Guid.NewGuid()}")
            .Options;
        await using var context = new AppDbContext(options, new OrganizationContext(organizationId));
        context.Organizations.Add(NewOrganization(organizationId, "current"));
        var team = Team.Criar("Plataforma");
        context.Teams.Add(team);

        await context.SaveChangesAsync();
        Assert.Equal(organizationId, team.OrganizationId);

        context.Teams.Add(new Team
        {
            Id = Guid.NewGuid(), OrganizationId = Guid.NewGuid(), Name = "Outra",
            DefaultWeeklyCapacityHours = 40, CreatedAt = DateTimeOffset.UtcNow
        });
        await Assert.ThrowsAsync<Prisma.Workspace.Domain.Exceptions.DomainException>(() => context.SaveChangesAsync());
    }

    [Fact]
    public async Task ProjectRepository_ExplicitlyInsertsNewCustomFieldAndHistoryEvent()
    {
        var organizationId = Guid.NewGuid();
        var database = $"project-customization-{Guid.NewGuid()}";
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(database)
            .Options;
        var project = Project.Criar("DEMO", "Projeto demo", "owner", WorkNature.Project, WorkType.Development);
        project.OrganizationId = organizationId;

        await using (var seed = new AppDbContext(options))
        {
            seed.Organizations.Add(NewOrganization(organizationId, "demo"));
            seed.Projects.Add(project);
            await seed.SaveChangesAsync();
        }

        await using (var context = new AppDbContext(options, new OrganizationContext(organizationId)))
        {
            var repository = new ProjectRepository(context);
            var field = ProjectCustomFieldDefinition.Create(
                project.Id, "Protocolo", CustomFieldType.Text, false, null, 100);
            var projectEvent = ProjectEvent.Register(project.Id, "owner", "custom_field_saved");

            repository.AddCustomField(field);
            repository.AddEvent(projectEvent);
            await repository.SaveAsync();
        }

        await using var assertion = new AppDbContext(options, new OrganizationContext(organizationId));
        Assert.Single(await assertion.ProjectCustomFields.ToListAsync());
        Assert.Single(await assertion.ProjectEvents.ToListAsync());
    }

    // O assistente de IA saiu (ADR-0110), mas as conversas continuam guardadas e com as mesmas regras de privacidade.
    [Fact]
    public async Task ConversasGuardadas_NaoAparecemParaOutraOrganizacao()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"conversations-{Guid.NewGuid()}")
            .Options;
        await using (var seed = new AppDbContext(options))
        {
            seed.AiConversations.Add(NewConversation(Guid.NewGuid(), "pessoa"));
            await seed.SaveChangesAsync();
        }

        await using var context = new AppDbContext(options, new OrganizationContext(Guid.NewGuid()));
        Assert.Empty(await context.AiConversations.ToListAsync());
        Assert.Empty(await context.AiMessages.ToListAsync());
    }

    [Fact]
    public async Task DesativarMembro_ApagaSoAsConversasGuardadasDele()
    {
        var organizationId = Guid.NewGuid();
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase($"conversations-{Guid.NewGuid()}")
            .Options;
        await using var context = new AppDbContext(options, new OrganizationContext(organizationId));
        var member = OrganizationMember.Create(organizationId, "saiu", OrganizationRole.TeamMember);
        var other = NewConversation(organizationId, "ficou");
        context.Organizations.Add(NewOrganization(organizationId, "current"));
        context.OrganizationMembers.Add(member);
        context.AiConversations.AddRange(NewConversation(organizationId, "saiu"), other);
        await context.SaveChangesAsync();

        member.Configure(OrganizationRole.TeamMember, false);
        await context.SaveChangesAsync();

        Assert.Equal(other.Id, Assert.Single(await context.AiConversations.ToListAsync()).Id);
        Assert.Equal("ficou", Assert.Single(await context.AiMessages.ToListAsync()).Content);
    }

    private static AiConversation NewConversation(Guid organizationId, string userId) => new()
    {
        OrganizationId = organizationId, UserId = userId,
        Messages = [new AiMessage { Content = userId }]
    };

    private static Organization NewOrganization(Guid id, string slug) => new()
    {
        Id = id, Name = slug.ToUpperInvariant(), Slug = slug, IsActive = true,
        Locale = "pt-BR", TimeZone = "America/Sao_Paulo", WeekStartDay = DayOfWeek.Monday,
        CreatedAt = DateTimeOffset.UtcNow, UpdatedAt = DateTimeOffset.UtcNow
    };

    private static Board NewBoard(Guid organizationId, string name) => new()
    {
        Id = Guid.NewGuid(), OrganizationId = organizationId, Name = name,
        OwnerId = "user", CreatedAt = DateTimeOffset.UtcNow
    };
}

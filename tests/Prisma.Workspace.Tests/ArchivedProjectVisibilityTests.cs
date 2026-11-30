using Microsoft.EntityFrameworkCore;
using Prisma.Workspace.Application.Interfaces;
using Prisma.Workspace.Domain.Entities;
using Prisma.Workspace.Domain.Enums;
using Prisma.Workspace.Infrastructure.Persistence;
using Prisma.Workspace.Infrastructure.Repositories;

namespace Prisma.Workspace.Tests;

/// <summary>
/// ADR-0057: arquivar projeto oculta o projeto e todas as suas tarefas das telas normais, sem apagar dados.
/// </summary>
public class ArchivedProjectVisibilityTests
{
    [Fact]
    public async Task PersonalListsHideTheArchivedProjectAndKeepTheActiveOne()
    {
        await using var db = await SeedAsync();

        Assert.Equal("Ativa", Assert.Single(await new MyWorkRepository(db).GetTasksAsync("actor")).Title);
        Assert.Equal("Ativa", Assert.Single(await new WorkItemRepository(db).GetAssignedToUserAsync("actor")).Title);
    }

    [Fact]
    public async Task CommentsAndApprovalsOfTheArchivedProjectLeaveMyWork()
    {
        await using var db = await SeedAsync();

        var comment = Assert.Single(await new MyWorkRepository(db).GetRecentCommentsAsync("actor", null, 40));
        Assert.Equal("Ativa", comment.WorkItem.Title);
        var approval = Assert.Single(await new ApprovalRepository(db).GetByApproverAsync("actor", 50));
        Assert.Equal("Ativa", approval.WorkItem.Title);
    }

    [Fact]
    public async Task ArchivingKeepsTheTasksAndRestoringBringsThemBack()
    {
        await using var db = await SeedAsync();
        Assert.Equal(2, await db.WorkItems.CountAsync());

        var archived = await db.Projects.SingleAsync(x => x.IsArchived);
        archived.IsArchived = false;
        await db.SaveChangesAsync();

        Assert.Equal(2, (await new MyWorkRepository(db).GetTasksAsync("actor")).Count);
    }

    private static async Task<AppDbContext> SeedAsync()
    {
        var org = Guid.NewGuid();
        var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options, new Tenant(org));
        db.Add(new Organization { Id = org, Name = "Oficina", Slug = org.ToString("N") });
        foreach (var (key, title, archived) in new[] { ("ATV", "Ativa", false), ("ARQ", "Arquivada", true) })
        {
            var project = Project.Criar(key, title, "actor", WorkNature.Project, WorkType.Development);
            project.OrganizationId = org;
            project.IsArchived = archived;
            var board = new Board { Id = Guid.NewGuid(), OrganizationId = org, ProjectId = project.Id,
                Project = project, OwnerId = "actor", Name = "Quadro", CreatedAt = DateTimeOffset.UtcNow };
            var item = new WorkItem { Id = Guid.NewGuid(), BoardId = board.Id, Board = board, Title = title,
                ResponsibleId = "actor", CreatedAt = DateTimeOffset.UtcNow, UpdatedAt = DateTimeOffset.UtcNow };
            var approval = Approval.Solicitar(item.Id, "other", "actor");
            approval.WorkItem = item;
            db.AddRange(project, board, item, approval, new Comment
            {
                Id = Guid.NewGuid(), WorkItemId = item.Id, WorkItem = item, UserId = "other", UserName = "Outra pessoa",
                Content = "Comentário", CreatedAt = DateTimeOffset.UtcNow,
            });
        }
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        return db;
    }

    private sealed class Tenant(Guid id) : IOrganizationContext { public Guid? OrganizationId => id; }
}

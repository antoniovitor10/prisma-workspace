using FluentValidation;

namespace Prisma.Workspace.Application.Features.TimeEntries.Commands;

public class UpdateTimeEntryCommandValidator : AbstractValidator<UpdateTimeEntryCommand>
{
    public UpdateTimeEntryCommandValidator()
    {
        RuleFor(c => c.Id).NotEmpty();
        RuleFor(c => c.EndedAt)
            .GreaterThan(c => c.StartedAt)
            .WithMessage("O fim deve ser maior que o início.");
        RuleFor(c => c.Note)
            .MaximumLength(2000)
            .WithMessage("A observação aceita no máximo 2000 caracteres.");
    }
}

using System.Security.Claims;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Audit;

/// <summary>
/// Writes Audit Log entries (M17 contract §9.3, SEC-16; a DI singleton). Each entry is one
/// synchronous insert on the caller's path; a failed insert is logged as an error and never fails
/// the audited operation. The actor is the request's principal: an Account (its username, else its
/// display name), an Admin API Key (<c>key:&lt;name&gt;</c>), or <c>system</c> without a request.
/// Entries never hold a secret (invariant I2).
/// </summary>
internal sealed partial class AuditLog(
    AuditRepository repository,
    AccountRepository accounts,
    TimeProvider time,
    ToyArtMetrics metrics,
    ILoggerFactory loggers) : IAuditRecorder
{
    /// <summary>The actor name of entries written without a request (scheduler, sign-in bootstrap).</summary>
    public const string SystemActor = "system";

    private readonly ILogger _logger = loggers.CreateLogger(ToyArtLogCategories.Server);

    /// <summary>Records one entry for the request's principal (or <c>system</c> when <paramref name="context"/> is null).</summary>
    /// <param name="context">The request, or null for the system.</param>
    /// <param name="action">The action (<see cref="AuditActions"/>).</param>
    /// <param name="target">The target id, or <c>''</c>.</param>
    /// <param name="details">The details object, or null for <c>{}</c>.</param>
    /// <param name="cancellationToken">Aborts the insert.</param>
    /// <returns>Completes when the entry is written (or its failure logged).</returns>
    public async ValueTask RecordAsync(HttpContext? context, string action, string target, JsonObject? details, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(action);
        ArgumentNullException.ThrowIfNull(target);
        try
        {
            var (actorId, actorName) = await ActorOfAsync(context?.User, cancellationToken).ConfigureAwait(false);
            var entry = new AuditRecord(
                0,
                SqliteValues.FormatTime(time.GetUtcNow()),
                actorId,
                actorName,
                action,
                target,
                AuditDetails.Canonical(details),
                context?.Connection.RemoteIpAddress?.ToString());
            await repository.InsertAsync(entry, cancellationToken).ConfigureAwait(false);
            metrics.RecordAuditEntry(action);
        }
        catch (Exception exception) when (exception is not OutOfMemoryException)
        {
            LogWriteFailed(_logger, exception, action, target);
        }
    }

    /// <summary>The actor of a principal: an Account, an Admin API Key, or the system.</summary>
    private async Task<(string? Id, string Name)> ActorOfAsync(ClaimsPrincipal? user, CancellationToken cancellationToken)
    {
        if (user?.Identity?.IsAuthenticated != true)
        {
            return (null, SystemActor);
        }

        if (user.FindFirstValue(ClaimTypes.NameIdentifier) is { } accountId)
        {
            var account = await accounts.FindByIdAsync(accountId, cancellationToken).ConfigureAwait(false);
            return (accountId, account?.Username ?? account?.DisplayName ?? accountId);
        }

        return (null, user.Identity.Name ?? SystemActor);
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "The audit entry {Action} of {Target} could not be written; the operation went ahead")]
    private static partial void LogWriteFailed(ILogger logger, Exception exception, string action, string target);
}

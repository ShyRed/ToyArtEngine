using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http;

namespace ToyArtEngine.Server.Audit;

/// <summary>
/// Writes one audit entry (M17 contract §9.3): the seam the backup and Project Archive features call,
/// so they do not depend on how the audit log stores its rows. The audit log service implements it;
/// until it is registered, <see cref="NullAuditRecorder"/> stands in.
/// </summary>
internal interface IAuditRecorder
{
    /// <summary>Records one entry for the request's principal, or for "system" when <paramref name="context"/> is null.</summary>
    /// <param name="context">The admin request, or null for the server itself (the backup scheduler).</param>
    /// <param name="action">An action name of §9.2, e.g. <c>backup.create</c>.</param>
    /// <param name="target">The target of the action (backup name, Project id, ...).</param>
    /// <param name="details">The details object, or null for <c>{}</c>.</param>
    /// <param name="cancellationToken">Aborts the write.</param>
    /// <returns>A task that completes when the entry is written (a failure is logged, never thrown).</returns>
    ValueTask RecordAsync(HttpContext? context, string action, string target, JsonObject? details, CancellationToken cancellationToken);
}

/// <summary>An <see cref="IAuditRecorder"/> that records nothing (used when no audit log is registered).</summary>
internal sealed class NullAuditRecorder : IAuditRecorder
{
    /// <inheritdoc/>
    public ValueTask RecordAsync(HttpContext? context, string action, string target, JsonObject? details, CancellationToken cancellationToken) =>
        ValueTask.CompletedTask;
}

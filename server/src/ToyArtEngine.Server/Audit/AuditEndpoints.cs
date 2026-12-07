using System.Globalization;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Admin;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Audit;

/// <summary>
/// <c>GET /api/admin/audit?limit=&amp;before=&amp;action=</c> (M17 contract §9.3): a page of the Audit
/// Log, newest first; <c>limit</c> 1–500 (default 100), <c>before</c> an entry id, <c>action</c> an
/// exact action or a prefix ending in <c>.</c>. <c>next</c> is the smallest id of the page when more exist.
/// </summary>
internal static class AuditEndpoints
{
    /// <summary>The default page size.</summary>
    public const int DefaultLimit = 100;

    /// <summary>The largest page size.</summary>
    public const int MaxLimit = 500;

    /// <summary>Maps the route on the admin route group.</summary>
    /// <param name="admin">The <c>/api/admin</c> group.</param>
    public static void Map(IEndpointRouteBuilder admin)
    {
        ArgumentNullException.ThrowIfNull(admin);
        admin.MapGet("/audit", ListAsync);
    }

    private static async Task ListAsync(HttpContext context)
    {
        var query = context.Request.Query;
        var limit = DefaultLimit;
        if (query.TryGetValue("limit", out var limitText) &&
            (!int.TryParse(limitText.ToString(), NumberStyles.None, CultureInfo.InvariantCulture, out limit) || limit is < 1 or > MaxLimit))
        {
            await AdminOperationEndpoints.InvalidAsync(context, "limit", $"must be an integer from 1 to {MaxLimit}").ConfigureAwait(false);
            return;
        }

        long? before = null;
        if (query.TryGetValue("before", out var beforeText))
        {
            if (!long.TryParse(beforeText.ToString(), NumberStyles.None, CultureInfo.InvariantCulture, out var id) || id < 1)
            {
                await AdminOperationEndpoints.InvalidAsync(context, "before", "must be an entry id (a positive integer)").ConfigureAwait(false);
                return;
            }

            before = id;
        }

        var action = query.TryGetValue("action", out var actionText) && actionText.ToString().Length > 0 ? actionText.ToString() : null;
        var rows = await context.RequestServices.GetRequiredService<AuditRepository>()
            .ListAsync(limit, before, action, context.RequestAborted).ConfigureAwait(false);
        var page = rows.Take(limit).Select(ToDto).ToArray();
        long? next = rows.Count > limit ? page[^1].Id : null;
        await context.Response.WriteAsJsonAsync(new AuditPageDto(page, next), AdminJsonContext.Default.AuditPageDto, cancellationToken: context.RequestAborted)
            .ConfigureAwait(false);
    }

    private static AuditEntryDto ToDto(AuditRecord row)
    {
        using var details = JsonDocument.Parse(row.Details);
        return new AuditEntryDto(row.Id, row.At, row.ActorId, row.ActorName, row.Action, row.Target, details.RootElement.Clone(), row.Ip);
    }
}

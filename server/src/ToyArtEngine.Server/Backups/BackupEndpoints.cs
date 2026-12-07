using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Backups;

/// <summary>
/// <c>GET</c> and <c>POST /api/admin/backups</c> (M17 contract §7.2, §10). Mapped on the admin route
/// group by MapToyArtEngine. Answers are never cached.
/// </summary>
internal static class BackupEndpoints
{
    /// <summary>The route below the admin group.</summary>
    public const string Route = "/backups";

    /// <summary>Maps the backup routes on the admin route group.</summary>
    /// <param name="admin">The <c>/api/admin</c> group.</param>
    public static void Map(IEndpointRouteBuilder admin)
    {
        ArgumentNullException.ThrowIfNull(admin);
        admin.MapGet(Route, ListAsync);
        admin.MapPost(Route, CreateAsync);
    }

    /// <summary><c>GET</c>: every complete backup, newest first.</summary>
    private static async Task ListAsync(HttpContext context)
    {
        var store = context.RequestServices.GetRequiredService<BackupService>().Store;
        var backups = store.List().Select(manifest => manifest.ToInfo()).ToArray();
        context.Response.Headers.CacheControl = "no-store";
        await context.Response.WriteAsJsonAsync(
            new BackupListResponse(backups), BackupJsonContext.Default.BackupListResponse, cancellationToken: context.RequestAborted)
            .ConfigureAwait(false);
    }

    /// <summary><c>POST</c>: takes a backup now; 201, 409 TAE8516 while one runs, 500 TAE8515 on failure.</summary>
    private static async Task CreateAsync(HttpContext context)
    {
        context.Response.Headers.CacheControl = "no-store";
        BackupManifest manifest;
        try
        {
            // Not tied to RequestAborted: a dropped connection must not abort a backup halfway.
            manifest = await context.RequestServices.GetRequiredService<BackupService>()
                .CreateAsync(BackupTriggers.Admin, context, CancellationToken.None).ConfigureAwait(false);
        }
        catch (ToyArtException error)
        {
            await ProblemResults.WriteAsync(context, error).ConfigureAwait(false);
            return;
        }

        context.Response.StatusCode = StatusCodes.Status201Created;
        await context.Response.WriteAsJsonAsync(manifest.ToInfo(), BackupJsonContext.Default.BackupInfoDto, cancellationToken: context.RequestAborted)
            .ConfigureAwait(false);
    }
}

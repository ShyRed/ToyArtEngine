using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Health;

/// <summary>Maps <c>/healthz</c> and <c>/readyz</c> (§7). Called by MapToyArtEngine.</summary>
internal static class HealthEndpoints
{
    private static readonly string[] GetAndHead = [HttpMethods.Get, HttpMethods.Head];

    /// <summary>Maps the routes of this feature.</summary>
    /// <param name="endpoints">The application's endpoint route builder.</param>
    public static void Map(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);

        // Plain RequestDelegates (no parameter binding) need no runtime code generation.
        endpoints.MapMethods("/healthz", GetAndHead, WriteHealthAsync).AllowAnonymous();
        endpoints.MapMethods("/readyz", GetAndHead, WriteReadinessAsync).AllowAnonymous();
    }

    private static Task WriteHealthAsync(HttpContext context)
    {
        context.Response.Headers.CacheControl = "no-store";
        return context.Response.WriteAsJsonAsync(
            new HealthResponse("ok"),
            ToyArtJsonContext.Default.HealthResponse,
            cancellationToken: context.RequestAborted);
    }

    private static async Task WriteReadinessAsync(HttpContext context)
    {
        var checks = context.RequestServices.GetServices<IReadinessCheck>();
        var results = new List<ReadinessCheckResult>();
        foreach (var check in checks)
        {
            results.Add(new ReadinessCheckResult(check.Name, await check.IsReadyAsync(context.RequestAborted).ConfigureAwait(false)));
        }

        var ready = results.TrueForAll(result => result.Ready);
        context.Response.StatusCode = ready ? StatusCodes.Status200OK : StatusCodes.Status503ServiceUnavailable;
        context.Response.Headers.CacheControl = "no-store";
        await context.Response.WriteAsJsonAsync(
            new ReadinessResponse(ready ? "ready" : "unready", results),
            ToyArtJsonContext.Default.ReadinessResponse,
            cancellationToken: context.RequestAborted).ConfigureAwait(false);
    }
}

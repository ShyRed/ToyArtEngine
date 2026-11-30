using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Health;

/// <summary>
/// Maps <c>/healthz</c> and <c>/readyz</c> (§7, SRV-30). Both are anonymous, skip every rate limit,
/// answer <c>Cache-Control: no-store</c> and accept GET and HEAD. Called by MapToyArtEngine.
/// </summary>
internal static class HealthEndpoints
{
    private static readonly string[] GetAndHead = [HttpMethods.Get, HttpMethods.Head];

    /// <summary>Maps the routes of this feature.</summary>
    /// <param name="endpoints">The application's endpoint route builder.</param>
    public static void Map(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);

        // Plain RequestDelegates (no parameter binding) need no runtime code generation.
        endpoints.MapMethods("/healthz", GetAndHead, WriteHealthAsync).AllowAnonymous().DisableRateLimiting();
        endpoints.MapMethods("/readyz", GetAndHead, WriteReadinessAsync).AllowAnonymous().DisableRateLimiting();
    }

    private static Task WriteHealthAsync(HttpContext context)
    {
        context.Response.Headers.CacheControl = "no-store";
        if (HttpMethods.IsHead(context.Request.Method))
        {
            return Task.CompletedTask;
        }

        return context.Response.WriteAsJsonAsync(
            new HealthResponse("ok"),
            ToyArtJsonContext.Default.HealthResponse,
            cancellationToken: context.RequestAborted);
    }

    private static async Task WriteReadinessAsync(HttpContext context)
    {
        var results = new List<ReadinessCheckResult>();
        foreach (var check in context.RequestServices.GetServices<IReadinessCheck>())
        {
            results.Add(new ReadinessCheckResult(check.Name, await IsReadyAsync(check, context.RequestAborted).ConfigureAwait(false)));
        }

        var ready = results.TrueForAll(result => result.Ready);
        context.Response.StatusCode = ready ? StatusCodes.Status200OK : StatusCodes.Status503ServiceUnavailable;
        context.Response.Headers.CacheControl = "no-store";
        if (HttpMethods.IsHead(context.Request.Method))
        {
            return;
        }

        await context.Response.WriteAsJsonAsync(
            new ReadinessResponse(ready ? "ready" : "unready", results),
            ToyArtJsonContext.Default.ReadinessResponse,
            cancellationToken: context.RequestAborted).ConfigureAwait(false);
    }

    /// <summary>A check that throws counts as not ready; /readyz itself never fails.</summary>
    private static async Task<bool> IsReadyAsync(IReadinessCheck check, CancellationToken cancellationToken)
    {
        try
        {
            return await check.IsReadyAsync(cancellationToken).ConfigureAwait(false);
        }
#pragma warning disable CA1031 // A Game's check may fail any way; readiness reports it as false.
        catch (Exception exception) when (exception is not OperationCanceledException)
#pragma warning restore CA1031
        {
            return false;
        }
    }
}

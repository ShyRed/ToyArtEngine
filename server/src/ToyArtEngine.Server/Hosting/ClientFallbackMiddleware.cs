using Microsoft.AspNetCore.Http;
using ToyArtEngine.Server.Client;
using ToyArtEngine.Server.Dev;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Hosting;

/// <summary>
/// Step 10 of the pipeline (§4.2): handles every request that matched no endpoint. Unknown
/// <c>/api</c> paths always get a 404 problem (TAE8505); everything else goes to the dev proxy in
/// Development, otherwise to the client files (SPA fallback), otherwise an empty 404.
/// </summary>
/// <remarks>
/// It runs before endpoint execution but after routing, so it sees whether any endpoint (the
/// engine's or a Game's, mapped before or after MapToyArtEngine) matched and steps aside if so.
/// </remarks>
internal sealed class ClientFallbackMiddleware(RequestDelegate next, ViteDevProxy? proxy = null, ClientFilesMiddleware? clientFiles = null)
{
    /// <summary>Answers a request no endpoint handles, or passes a routed request on.</summary>
    /// <param name="context">The request context.</param>
    /// <returns>The completed answer.</returns>
    public Task InvokeAsync(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        if (context.GetEndpoint() is not null)
        {
            return next(context);
        }

        if (context.Request.Path.StartsWithSegments("/api", StringComparison.OrdinalIgnoreCase))
        {
            return ProblemResults.WriteAsync(
                context,
                ServerErrors.UnknownApiRoute(context.Request.Method, context.Request.Path.Value ?? "/api"));
        }

        if (proxy is not null)
        {
            return proxy.ForwardAsync(context);
        }

        if (clientFiles is not null)
        {
            return clientFiles.InvokeAsync(context);
        }

        context.Response.StatusCode = StatusCodes.Status404NotFound;
        return Task.CompletedTask;
    }
}

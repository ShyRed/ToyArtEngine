using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using ToyArtEngine.Server;

namespace Microsoft.AspNetCore.Routing;

/// <summary>Maps the ToyArtEngine HTTP endpoints.</summary>
public static class ToyArtEndpointRouteBuilderExtensions
{
    /// <summary>
    /// Maps all ToyArtEngine endpoints. Currently only <c>GET /api/health</c>, which returns
    /// <c>{"status":"ok","version":"&lt;engine version&gt;"}</c>.
    /// </summary>
    /// <param name="endpoints">The application's endpoint route builder (usually the <c>WebApplication</c>).</param>
    /// <returns>The same endpoint route builder, for chaining.</returns>
    public static IEndpointRouteBuilder MapToyArt(this IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);

        // A plain RequestDelegate (no parameter binding) needs no runtime code generation, so it is AOT safe.
        endpoints.MapGet("/api/health", WriteHealthAsync);

        return endpoints;
    }

    private static Task WriteHealthAsync(HttpContext context)
    {
        var response = new HealthResponse("ok", EngineVersion.Current);
        return context.Response.WriteAsJsonAsync(
            response,
            ToyArtJsonContext.Default.HealthResponse,
            cancellationToken: context.RequestAborted);
    }
}

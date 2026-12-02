using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Auth;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>Maps <c>GET /api/critical-generators</c> (M12 contract §9.2, Project viewer policy). Called by MapToyArtEngine.</summary>
internal static class CriticalCatalogEndpoint
{
    /// <summary>The route.</summary>
    public const string Route = "/api/critical-generators";

    /// <summary>Maps the route.</summary>
    /// <param name="endpoints">The application's endpoint route builder.</param>
    public static void Map(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);
        endpoints.MapGet(Route, new RequestDelegate(WriteAsync)).RequireAuthorization(ToyArtPolicies.ProjectViewer);
    }

    private static async Task WriteAsync(HttpContext context)
    {
        var registry = context.RequestServices.GetRequiredService<CriticalGeneratorRegistry>();
        context.Response.ContentType = "application/json; charset=utf-8";
        context.Response.Headers.CacheControl = "no-cache";
        await context.Response.WriteAsync(CriticalCatalog.ToJson(registry.All), context.RequestAborted).ConfigureAwait(false);
    }
}

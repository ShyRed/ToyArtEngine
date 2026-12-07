using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Admin;

/// <summary>
/// Creates the one <c>/api/admin</c> route group every admin route is mapped on (M17 contract §7.1):
/// the M06 Account and membership routes, the operations routes, backups and Project Archives.
/// Called by MapToyArtEngine. <c>Admin:Enabled = false</c> maps no admin route; <c>Admin:Port</c>
/// limits them to connections to that local port (<see cref="AdminPortMatcherPolicy"/>); every
/// answer of an admin endpoint carries <c>Cache-Control: no-store</c>; any other path or method under
/// the prefix answers 404 TAE8505, never 405.
/// </summary>
internal static class AdminRouteGroup
{
    /// <summary>The path prefix of every admin route.</summary>
    public const string Prefix = "/api/admin";

    /// <summary>The catch-all route of the group: any other path or method answers 404 TAE8505 (anonymous; S4 allow list).</summary>
    public const string UnknownRoute = Prefix + "/" + UnknownRouteBelowPrefix;

    private const string UnknownRouteBelowPrefix = "{**path}";

    /// <summary>
    /// Maps the admin route group with the <see cref="ToyArtPolicies.Admin"/> policy, or returns null
    /// when the admin API is turned off (then no admin route is mapped).
    /// </summary>
    /// <param name="endpoints">The application's endpoint route builder.</param>
    /// <returns>The group, or null when admin routes are not mapped.</returns>
    public static RouteGroupBuilder? Create(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);
        var admin = endpoints.ServiceProvider.GetRequiredService<IOptions<ToyArtOptions>>().Value.Admin;
        if (!admin.Enabled)
        {
            return null;
        }

        var group = endpoints.MapGroup(Prefix).RequireAuthorization(ToyArtPolicies.Admin);
        if (admin.Port is { } port)
        {
            group.WithMetadata(new AdminPortMetadata(port));
        }

        // Every other path or method under the prefix answers like an unknown path (404 TAE8505). Without
        // it, a wrong method on an admin route would answer 405 with an Allow header: the method policy's
        // 405 endpoint carries no AdminPortMetadata, so on another port it would reveal the route (I3).
        // This endpoint accepts every method, so no 405 endpoint is built, and it carries the group's
        // AdminPortMetadata, so on another port it is no candidate and the fallback answers.
        group.Map(UnknownRouteBelowPrefix, (RequestDelegate)WriteUnknownRoute).AllowAnonymous();

        // After the request delegate exists (route handler filters included): no admin answer is cached.
        ((IEndpointConventionBuilder)group).Finally(builder =>
        {
            if (builder.RequestDelegate is { } inner)
            {
                builder.RequestDelegate = context =>
                {
                    context.Response.Headers.CacheControl = "no-store";
                    return inner(context);
                };
            }
        });
        return group;
    }

    private static Task WriteUnknownRoute(HttpContext context) =>
        ProblemResults.WriteAsync(context, ServerErrors.UnknownApiRoute(context.Request.Method, context.Request.Path.Value ?? Prefix));
}

using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Auth;

namespace ToyArtEngine.Server.Admin;

/// <summary>
/// Creates the one <c>/api/admin</c> route group every admin route is mapped on (M17 contract §7.1):
/// the M06 Account and membership routes, the operations routes, backups and Project Archives.
/// Called by MapToyArtEngine. <c>Admin:Enabled = false</c> maps no admin route; <c>Admin:Port</c>
/// limits them to connections to that local port (<see cref="AdminPortMatcherPolicy"/>); every
/// answer of an admin endpoint carries <c>Cache-Control: no-store</c>.
/// </summary>
internal static class AdminRouteGroup
{
    /// <summary>The path prefix of every admin route.</summary>
    public const string Prefix = "/api/admin";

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
}

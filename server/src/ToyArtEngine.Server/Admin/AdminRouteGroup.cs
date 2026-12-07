using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Routing;
using ToyArtEngine.Server.Auth;

namespace ToyArtEngine.Server.Admin;

/// <summary>
/// Creates the one <c>/api/admin</c> route group every admin route is mapped on (M17 contract §7.1):
/// the M06 Account and membership routes, the operations routes, backups and Project Archives.
/// Called by MapToyArtEngine.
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
        return endpoints.MapGroup(Prefix).RequireAuthorization(ToyArtPolicies.Admin);
    }
}

using Microsoft.AspNetCore.Routing;

namespace ToyArtEngine.Server.Admin;

/// <summary>
/// The operations routes of the admin API (M17 contract §7.2): status, metrics, Rooms, kick,
/// broadcast and the audit log. Mapped on the admin route group by MapToyArtEngine.
/// </summary>
internal static class AdminOperationEndpoints
{
    /// <summary>Maps the operations routes on the admin route group.</summary>
    /// <param name="admin">The <c>/api/admin</c> group from <see cref="AdminRouteGroup.Create"/>.</param>
    public static void MapOperations(IEndpointRouteBuilder admin)
    {
        ArgumentNullException.ThrowIfNull(admin);
    }
}

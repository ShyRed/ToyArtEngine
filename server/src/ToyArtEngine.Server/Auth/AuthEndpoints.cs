using Microsoft.AspNetCore.Routing;

namespace ToyArtEngine.Server.Auth;

/// <summary>Maps <c>/api/auth/*</c> (§9.7). Called by MapToyArtEngine.</summary>
internal static class AuthEndpoints
{
    /// <summary>Maps the routes of this feature.</summary>
    /// <param name="endpoints">The application's endpoint route builder.</param>
    public static void Map(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);
    }
}

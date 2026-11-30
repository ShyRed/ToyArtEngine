using Microsoft.AspNetCore.Routing;

namespace ToyArtEngine.Server.Accounts;

/// <summary>Maps <c>/api/account*</c> and <c>/api/admin/*</c> (§9.7). Called by MapToyArtEngine.</summary>
internal static class AccountEndpoints
{
    /// <summary>Maps the routes of this feature.</summary>
    /// <param name="endpoints">The application's endpoint route builder.</param>
    public static void Map(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);
    }
}

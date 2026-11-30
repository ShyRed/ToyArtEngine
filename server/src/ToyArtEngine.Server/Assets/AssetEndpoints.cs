using Microsoft.AspNetCore.Routing;

namespace ToyArtEngine.Server.Assets;

/// <summary>Maps <c>/api/projects/{projectId}/assets*</c> and <c>…/blobs/*</c> (§11.1). Called by MapToyArtEngine.</summary>
internal static class AssetEndpoints
{
    /// <summary>Maps the routes of this feature.</summary>
    /// <param name="endpoints">The application's endpoint route builder.</param>
    public static void Map(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);
    }
}

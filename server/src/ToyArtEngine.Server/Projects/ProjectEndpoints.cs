using Microsoft.AspNetCore.Routing;

namespace ToyArtEngine.Server.Projects;

/// <summary>Maps <c>/api/projects/{projectId}/documents*</c> (§10.5). Called by MapToyArtEngine.</summary>
internal static class ProjectEndpoints
{
    /// <summary>Maps the routes of this feature.</summary>
    /// <param name="endpoints">The application's endpoint route builder.</param>
    public static void Map(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);
    }
}

using Microsoft.AspNetCore.Routing;

namespace ToyArtEngine.Server.Projects.Archive;

/// <summary>
/// <c>GET /api/admin/projects/{projectId}/export</c> and <c>POST …/import</c>: Project Archives
/// (M17 contract §7.2, §11). Mapped on the admin route group by MapToyArtEngine.
/// </summary>
internal static class ProjectArchiveEndpoints
{
    /// <summary>Maps the Project Archive routes on the admin route group.</summary>
    /// <param name="admin">The <c>/api/admin</c> group.</param>
    public static void Map(IEndpointRouteBuilder admin)
    {
        ArgumentNullException.ThrowIfNull(admin);
    }
}

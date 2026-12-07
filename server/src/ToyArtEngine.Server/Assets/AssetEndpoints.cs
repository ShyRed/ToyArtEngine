using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Audit;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.Projects;
using ToyArtEngine.Server.Security;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Assets;

/// <summary>Maps <c>/api/projects/{projectId}/assets*</c> and <c>…/blobs/*</c> (§11.1). Called by MapToyArtEngine.</summary>
internal static class AssetEndpoints
{
    /// <summary>The header naming the uploaded file.</summary>
    public const string FileNameHeader = "X-ToyArt-File-Name";

    /// <summary>The optional header choosing the Asset ID.</summary>
    public const string AssetIdHeader = "X-ToyArt-Asset-Id";

    /// <summary>Maps the routes of this feature.</summary>
    /// <param name="endpoints">The application's endpoint route builder.</param>
    public static void Map(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);
        const string Assets = ProjectRequests.RoutePrefix + "/assets";
        endpoints.MapPost(Assets, ProjectRequests.Handle(AssetUploads.UploadAsync))
            .RequireAuthorization(ToyArtPolicies.ProjectEditor)
            .RequireRateLimiting(RateLimitSetup.UploadPolicy);
        endpoints.MapGet(Assets, ProjectRequests.Handle(ListAsync)).RequireAuthorization(ToyArtPolicies.ProjectViewer);
        AssetManifestEndpoint.Map(endpoints); // literal "manifest" wins over the {assetId} route below
        endpoints.MapGet(Assets + "/{assetId}", ProjectRequests.Handle(DownloadAsync)).RequireAuthorization(ToyArtPolicies.ProjectViewer);
        endpoints.MapDelete(Assets + "/{assetId}", ProjectRequests.Handle(DeleteAsync)).RequireAuthorization(ToyArtPolicies.ProjectEditor);
        endpoints.MapGet(ProjectRequests.RoutePrefix + "/blobs/sha256-{hex}", ProjectRequests.Handle(BlobAsync))
            .RequireAuthorization(ToyArtPolicies.ProjectViewer);
    }

    /// <summary>The HTTP form of a stored Asset row.</summary>
    /// <param name="asset">The row.</param>
    /// <returns>The DTO.</returns>
    public static AssetDto ToDto(AssetRecord asset)
    {
        ArgumentNullException.ThrowIfNull(asset);
        return new AssetDto(asset.AssetId, asset.Kind, asset.MediaType, asset.FileName, asset.Sha256, asset.Size, asset.Width, asset.Height, asset.CreatedAt);
    }

    private static async Task ListAsync(HttpContext context, ProjectContent project)
    {
        var assets = await context.RequestServices.GetRequiredService<AssetRepository>()
            .ListAsync(project.ProjectId, context.RequestAborted).ConfigureAwait(false);
        await context.Response.WriteAsJsonAsync(
            new AssetListResponse(assets.Select(ToDto).ToArray()), ToyArtJsonContext.Default.AssetListResponse, cancellationToken: context.RequestAborted)
            .ConfigureAwait(false);
    }

    private static async Task DownloadAsync(HttpContext context, ProjectContent project)
    {
        var asset = await FindAsync(context, project).ConfigureAwait(false);
        context.Response.Headers.CacheControl = "private, no-cache";
        context.Response.Headers.ContentDisposition = $"attachment; filename=\"{asset.FileName}\"";
        await SendBlobAsync(context, asset).ConfigureAwait(false);
    }

    private static async Task BlobAsync(HttpContext context, ProjectContent project)
    {
        var hex = ProjectRequests.RouteValue(context, "hex");
        var assets = BlobStore.IsSha256Hex(hex)
            ? await context.RequestServices.GetRequiredService<AssetRepository>().ListAsync(project.ProjectId, context.RequestAborted).ConfigureAwait(false)
            : [];
        var asset = assets.FirstOrDefault(row => row.Sha256 == hex) ?? throw ServerErrors.AssetNotFound("sha256-" + hex);
        context.Response.Headers.CacheControl = "private, max-age=31536000, immutable";
        await SendBlobAsync(context, asset).ConfigureAwait(false);
    }

    private static async Task DeleteAsync(HttpContext context, ProjectContent project)
    {
        var asset = await FindAsync(context, project).ConfigureAwait(false);
        var repository = context.RequestServices.GetRequiredService<AssetRepository>();
        if (await repository.DeleteAsync(project.ProjectId, asset.AssetId, context.RequestAborted).ConfigureAwait(false))
        {
            // Under the hash lock, so an upload of the same bytes cannot commit between the check and the delete.
            var blobs = context.RequestServices.GetRequiredService<BlobStore>();
            using (await blobs.LockAsync(asset.Sha256, CancellationToken.None).ConfigureAwait(false))
            {
                if (!await repository.IsHashReferencedAsync(asset.Sha256, CancellationToken.None).ConfigureAwait(false))
                {
                    blobs.Delete(asset.Sha256);
                }
            }

            context.RequestServices.GetRequiredService<ContentUploadWriter>().Delete(asset.FileName);
            await context.RequestServices.GetRequiredService<AuditLog>().RecordAsync(
                context, AuditActions.ProjectAssetDelete, asset.AssetId, new JsonObject { ["projectId"] = project.ProjectId }, CancellationToken.None)
                .ConfigureAwait(false);
        }

        context.Response.StatusCode = StatusCodes.Status204NoContent;
    }

    /// <summary>The Asset of the route; 422 TAE8808 for a malformed id, 404 TAE8811 when there is none.</summary>
    private static async Task<AssetRecord> FindAsync(HttpContext context, ProjectContent project)
    {
        var assetId = ProjectRequests.RouteValue(context, "assetId");
        if (!DocumentIds.IsAssetId(assetId))
        {
            throw ServerErrors.InvalidAssetId(assetId, "is not an Asset ID (<prefix>.<kebab-name>, at most 96 characters)");
        }

        return await context.RequestServices.GetRequiredService<AssetRepository>()
            .FindAsync(project.ProjectId, assetId, context.RequestAborted).ConfigureAwait(false)
            ?? throw ServerErrors.AssetNotFound(assetId);
    }

    /// <summary>Answers the stored bytes with the media type and <c>ETag: "sha256-&lt;hex&gt;"</c> (304 when it matches).</summary>
    private static async Task SendBlobAsync(HttpContext context, AssetRecord asset)
    {
        var path = context.RequestServices.GetRequiredService<BlobStore>().PathOf(asset.Sha256);
        if (!File.Exists(path))
        {
            throw ServerErrors.AssetNotFound(asset.AssetId);
        }

        var tag = "sha256-" + asset.Sha256;
        context.Response.Headers.ETag = ProjectRequests.Quote(tag);
        if (ProjectRequests.Unquote(context.Request.Headers.IfNoneMatch) == tag)
        {
            context.Response.StatusCode = StatusCodes.Status304NotModified;
            return;
        }

        context.Response.ContentType = asset.MediaType;
        context.Response.ContentLength = asset.Size;
        await context.Response.SendFileAsync(path, context.RequestAborted).ConfigureAwait(false);
    }

    /// <summary>The upload limits (<c>ToyArt:Uploads</c>).</summary>
    internal static UploadOptions UploadOptionsOf(HttpContext context) =>
        context.RequestServices.GetRequiredService<IOptions<ToyArtOptions>>().Value.Uploads;
}

using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Audit;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.Projects;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Assets;

/// <summary>
/// <c>POST /api/projects/{projectId}/assets</c> (§11.1, §11.2, SRV-13, SEC-05): the raw body plus
/// <c>X-ToyArt-File-Name</c> (and optionally <c>X-ToyArt-Asset-Id</c>). The order is binding (S5): file
/// name, declared size, streamed size into a temp file, sniffing, image or glTF checks, then the
/// Asset ID and conflicts; only then do the bytes move into the blob folder (and, in files mode,
/// into <c>content/source/uploads/</c>). Every rejection deletes the temp file and counts
/// <c>toyart.uploads.rejected{code}</c>.
/// </summary>
internal static class AssetUploads
{
    /// <summary>Handles one upload.</summary>
    /// <param name="context">The request.</param>
    /// <param name="project">The server's Project.</param>
    /// <returns>A task that completes when the answer is written.</returns>
    public static async Task UploadAsync(HttpContext context, ProjectContent project)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(project);
        var services = context.RequestServices;
        var metrics = services.GetRequiredService<ToyArtMetrics>();
        var logger = services.GetRequiredService<ILoggerFactory>().CreateLogger(ToyArtLogCategories.Assets);
        var fileName = context.Request.Headers[AssetEndpoints.FileNameHeader].ToString();
        try
        {
            var stored = await StoreAsync(context, project, fileName).ConfigureAwait(false);
            metrics.RecordUploadBytes(stored.Size);
            var accountId = ProjectRequests.AccountId(context);
            ContentLog.UploadStored(logger, stored.AssetId, stored.Size, accountId);
            var details = new JsonObject { ["projectId"] = project.ProjectId, ["sha256"] = stored.Sha256, ["size"] = stored.Size };
            await services.GetRequiredService<AuditLog>().RecordAsync(context, AuditActions.ProjectAssetUpload, stored.AssetId, details, CancellationToken.None)
                .ConfigureAwait(false);
            context.Response.StatusCode = StatusCodes.Status201Created;
            context.Response.Headers.Location = context.Request.Path.Value + "/" + stored.AssetId;
            await context.Response.WriteAsJsonAsync(AssetEndpoints.ToDto(stored), ToyArtJsonContext.Default.AssetDto, cancellationToken: context.RequestAborted)
                .ConfigureAwait(false);
        }
        catch (UploadRejectedException rejection)
        {
            metrics.RecordUploadRejected(rejection.Error.Code);
            ContentLog.UploadRejected(logger, rejection.Error.Code, fileName);
            await ProblemResults.WriteAsync(context, rejection.Error, rejection.Problems).ConfigureAwait(false);
        }
    }

    private static async Task<AssetRecord> StoreAsync(HttpContext context, ProjectContent project, string fileName)
    {
        var services = context.RequestServices;
        var limits = AssetEndpoints.UploadOptionsOf(context);
        if (!UploadValidator.IsValidFileName(fileName))
        {
            throw new UploadRejectedException(ServerErrors.InvalidFileName(fileName.Length == 0 ? null : fileName));
        }

        var requestedId = context.Request.Headers[AssetEndpoints.AssetIdHeader].ToString();
        if (requestedId.Length > 0 && !DocumentIds.IsAssetId(requestedId))
        {
            throw new UploadRejectedException(ServerErrors.InvalidAssetId(requestedId, "is not an Asset ID (<prefix>.<kebab-name>, at most 96 characters)"));
        }

        // Step 1: the declared size before reading, then the counted size while streaming.
        if (context.Request.ContentLength > limits.MaxBytes)
        {
            throw new UploadRejectedException(ServerErrors.UploadTooLarge(limits.MaxBytes));
        }

        ProjectRequests.AllowBodySize(context, limits.MaxBytes + ProjectRequests.BodySizeHeadroom);
        var blobs = services.GetRequiredService<BlobStore>();
        TempUpload? received;
        try
        {
            received = await blobs.ReceiveAsync(context.Request.Body, limits.MaxBytes, context.RequestAborted).ConfigureAwait(false);
        }
        catch (BadHttpRequestException exception) when (ProjectRequests.IsBodyTooLarge(exception))
        {
            received = null; // The server's own body limit tripped first; ReceiveAsync deleted the temp file.
        }

        var upload = received ?? throw new UploadRejectedException(ServerErrors.UploadTooLarge(limits.MaxBytes));
        try
        {
            // Steps 2-4: sniffing, extension, image dimensions, glTF structure.
            ValidatedUpload validated;
            using (var content = File.OpenRead(upload.Path))
            {
                var result = UploadValidator.Validate(content, fileName, limits.MaxImageDimension);
                validated = result.Upload ?? throw new UploadRejectedException(result.Error!, result.Problems);
            }

            var assetId = AssetIdOf(validated.Format.Kind, requestedId, fileName);
            var repository = services.GetRequiredService<AssetRepository>();
            var writer = services.GetRequiredService<ContentUploadWriter>();
            if (await repository.FindAsync(project.ProjectId, assetId, context.RequestAborted).ConfigureAwait(false) is not null)
            {
                throw new UploadRejectedException(ServerErrors.AssetExists(assetId));
            }

            if (!await writer.CanWriteAsync(fileName, upload.Sha256, assetId, context.RequestAborted).ConfigureAwait(false))
            {
                throw new UploadRejectedException(ServerErrors.AssetExists(ContentUploadWriter.UploadsFolder + "/" + fileName));
            }

            // Step 5: the blob, then the row (and the content files in files mode). The hash lock keeps a
            // concurrent delete of another Asset with these bytes from removing the blob before the row exists.
            var record = new AssetRecord(
                project.ProjectId, assetId, validated.Format.Kind, validated.Format.MediaType, fileName, upload.Sha256, upload.Length,
                validated.Width, validated.Height, ProjectRequests.AccountId(context), services.GetRequiredService<TimeProvider>().GetUtcNow());
            using (await blobs.LockAsync(upload.Sha256, context.RequestAborted).ConfigureAwait(false))
            {
                blobs.Commit(upload);
                if (!await repository.InsertAsync(record, context.RequestAborted).ConfigureAwait(false))
                {
                    if (!await repository.IsHashReferencedAsync(upload.Sha256, CancellationToken.None).ConfigureAwait(false))
                    {
                        blobs.Delete(upload.Sha256);
                    }

                    throw new UploadRejectedException(ServerErrors.AssetExists(assetId));
                }
            }

            await writer.WriteAsync(fileName, blobs.PathOf(upload.Sha256), assetId, context.RequestAborted).ConfigureAwait(false);
            return record;
        }
        finally
        {
            File.Delete(upload.Path);
        }
    }

    /// <summary>The requested Asset ID (it must carry the sniffed kind's prefix) or the one derived from the file name; else TAE8808.</summary>
    private static string AssetIdOf(string kind, string requestedId, string fileName)
    {
        if (requestedId.Length > 0)
        {
            return requestedId.StartsWith(kind + ".", StringComparison.Ordinal)
                ? requestedId
                : throw new UploadRejectedException(ServerErrors.InvalidAssetId(requestedId, $"does not start with \"{kind}.\", the prefix of the uploaded content"));
        }

        return DocumentIds.FromFileName(kind, fileName)
            ?? throw new UploadRejectedException(ServerErrors.InvalidAssetId(kind + "." + fileName, "cannot be derived from the file name"));
    }

    /// <summary>A rejected upload: the error and its listed problems.</summary>
    private sealed class UploadRejectedException(ToyArtException error, IReadOnlyList<ToyArtProblemItem>? problems = null)
        : Exception(error.Message)
    {
        public ToyArtException Error { get; } = error;

        public IReadOnlyList<ToyArtProblemItem> Problems { get; } = problems ?? [];
    }
}

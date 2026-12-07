using System.Security.Claims;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Assets;
using ToyArtEngine.Server.Audit;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Documents;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Projects.Archive;

/// <summary>
/// <c>GET /api/admin/projects/{projectId}/export</c> and <c>POST …/import?mode=merge|replace</c>: Project
/// Archives (M17 contract §7.2, §11). Mapped on the admin route group by MapToyArtEngine. Another
/// Project id answers 404 TAE8809; answers are never cached; both routes are audited.
/// </summary>
internal static class ProjectArchiveEndpoints
{
    /// <summary>The export route below the admin group.</summary>
    public const string ExportRoute = "/projects/{projectId}/export";

    /// <summary>The import route below the admin group.</summary>
    public const string ImportRoute = "/projects/{projectId}/import";

    /// <summary>Maps the Project Archive routes on the admin route group.</summary>
    /// <param name="admin">The <c>/api/admin</c> group.</param>
    public static void Map(IEndpointRouteBuilder admin)
    {
        ArgumentNullException.ThrowIfNull(admin);
        admin.MapGet(ExportRoute, ProjectRequests.Handle(ExportAsync));
        admin.MapPost(ImportRoute, ProjectRequests.Handle(ImportAsync));
    }

    private static async Task ExportAsync(HttpContext context, ProjectContent project)
    {
        var services = context.RequestServices;
        context.Response.Headers.CacheControl = "no-store";
        var exporter = new ProjectArchiveExporter(
            services.GetRequiredService<IDocumentStore>(),
            services.GetRequiredService<AssetRepository>(),
            services.GetRequiredService<BlobStore>(),
            project,
            services.GetRequiredService<DocumentLimits>(),
            services.GetRequiredService<TimeProvider>());
        var archive = await exporter.ExportAsync(context.RequestAborted).ConfigureAwait(false);
        try
        {
            var details = new JsonObject { ["documents"] = archive.Documents, ["blobs"] = archive.Blobs, ["bytes"] = archive.Bytes };
            await services.GetRequiredService<IAuditRecorder>()
                .RecordAsync(context, AuditActions.ProjectExport, project.ProjectId, details, CancellationToken.None).ConfigureAwait(false);
            context.Response.ContentType = ProjectArchiveFormat.MediaType;
            context.Response.ContentLength = archive.Bytes;
            context.Response.Headers.ContentDisposition = $"attachment; filename=\"{archive.FileName}\"";
            await context.Response.SendFileAsync(archive.Path, context.RequestAborted).ConfigureAwait(false);
        }
        finally
        {
            File.Delete(archive.Path);
        }
    }

    private static async Task ImportAsync(HttpContext context, ProjectContent project)
    {
        var services = context.RequestServices;
        context.Response.Headers.CacheControl = "no-store";
        if (ModeOf(context.Request.Query["mode"].ToString()) is not { } mode)
        {
            await ProblemResults.WriteAsync(context, ServerErrors.InvalidAdminRequest(), [new ToyArtProblemItem("mode", "must be \"merge\" or \"replace\"")])
                .ConfigureAwait(false);
            return;
        }

        var options = services.GetRequiredService<IOptions<ToyArtOptions>>().Value;
        var maxBytes = options.Admin.MaxImportBytes;
        var blobs = services.GetRequiredService<BlobStore>();
        var upload = await ReceiveAsync(context, blobs, maxBytes).ConfigureAwait(false) ?? throw ServerErrors.ProjectArchiveTooLarge(maxBytes);
        try
        {
            var limits = services.GetRequiredService<DocumentLimits>();
            var validator = new ProjectArchiveValidator(blobs, limits, options.Uploads.MaxImageDimension);
            var validation = await validator.ValidateAsync(upload.Path, maxBytes, context.RequestAborted).ConfigureAwait(false);
            using var archive = validation.Archive ?? throw InvalidArchive(validation.Problems);
            var importer = new ProjectArchiveImporter(
                services.GetRequiredService<IDocumentStore>(),
                services.GetRequiredService<AssetRepository>(),
                blobs,
                services.GetRequiredService<ContentUploadWriter>(),
                project,
                limits);
            var targetProblems = await importer.CheckTargetAsync(archive, context.RequestAborted).ConfigureAwait(false);
            if (targetProblems.Count > 0)
            {
                throw InvalidArchive(targetProblems);
            }

            var authorId = await AuthorIdAsync(context).ConfigureAwait(false);
            var result = await importer.ImportAsync(archive, mode, authorId, CancellationToken.None).ConfigureAwait(false);
            await services.GetRequiredService<IAuditRecorder>()
                .RecordAsync(context, AuditActions.ProjectImport, project.ProjectId, AuditDetails(result, mode), CancellationToken.None).ConfigureAwait(false);
            await context.Response.WriteAsJsonAsync(result, ProjectArchiveJsonContext.Default.ImportResultDto, cancellationToken: context.RequestAborted)
                .ConfigureAwait(false);
        }
        catch (ProblemException problem)
        {
            await ProblemResults.WriteAsync(context, problem.Error, problem.Problems).ConfigureAwait(false);
        }
        finally
        {
            File.Delete(upload.Path);
        }
    }

    /// <summary>The body in a temp file; null when it is larger than <paramref name="maxBytes"/> (TAE8520).</summary>
    private static async Task<TempUpload?> ReceiveAsync(HttpContext context, BlobStore blobs, long maxBytes)
    {
        if (context.Request.ContentLength > maxBytes)
        {
            return null;
        }

        ProjectRequests.AllowBodySize(context, maxBytes + ProjectRequests.BodySizeHeadroom);
        try
        {
            return await blobs.ReceiveAsync(context.Request.Body, maxBytes, context.RequestAborted).ConfigureAwait(false);
        }
        catch (BadHttpRequestException exception) when (ProjectRequests.IsBodyTooLarge(exception))
        {
            return null;
        }
    }

    /// <summary><c>merge</c> (also when absent) or <c>replace</c>; null for anything else.</summary>
    private static ImportMode? ModeOf(string mode) => mode switch
    {
        "" or "merge" => ImportMode.Merge,
        "replace" => ImportMode.Replace,
        _ => null,
    };

    /// <summary>The importing admin's Account id when it names an Account; null for an Admin API Key.</summary>
    private static async Task<string?> AuthorIdAsync(HttpContext context)
    {
        var id = context.User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (id is null)
        {
            return null;
        }

        var account = await context.RequestServices.GetRequiredService<AccountRepository>()
            .FindByIdAsync(id, context.RequestAborted).ConfigureAwait(false);
        return account?.Id;
    }

    private static ProblemException InvalidArchive(IReadOnlyList<ToyArtProblemItem> problems)
    {
        var first = problems.Count == 0 ? "it is not valid" : $"{problems[0].Path} {problems[0].Message}";
        return new ProblemException(ServerErrors.InvalidProjectArchive(first), problems);
    }

    private static JsonObject AuditDetails(ImportResultDto result, ImportMode mode) => new()
    {
        ["documents"] = new JsonObject
        {
            ["created"] = result.Documents.Created,
            ["updated"] = result.Documents.Updated,
            ["deleted"] = result.Documents.Deleted,
            ["unchanged"] = result.Documents.Unchanged,
        },
        ["assets"] = new JsonObject
        {
            ["added"] = result.Assets.Added,
            ["updated"] = result.Assets.Updated,
            ["unchanged"] = result.Assets.Unchanged,
        },
        ["mode"] = mode == ImportMode.Replace ? "replace" : "merge",
    };

    /// <summary>An error answered with its problem list (422 TAE8512 or TAE8519).</summary>
    private sealed class ProblemException(ToyArtException error, IReadOnlyList<ToyArtProblemItem> problems) : Exception(error.What)
    {
        public ToyArtException Error { get; } = error;

        public IReadOnlyList<ToyArtProblemItem> Problems { get; } = problems;
    }
}

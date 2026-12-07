using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Audit;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Documents;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Projects;

/// <summary>Maps <c>/api/projects/{projectId}/documents*</c> (§10.5). Called by MapToyArtEngine.</summary>
internal static class ProjectEndpoints
{
    /// <summary>Maps the routes of this feature.</summary>
    /// <param name="endpoints">The application's endpoint route builder.</param>
    public static void Map(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);
        const string Documents = ProjectRequests.RoutePrefix + "/documents";
        endpoints.MapGet(Documents, ProjectRequests.Handle(ListAsync)).RequireAuthorization(ToyArtPolicies.ProjectViewer);
        endpoints.MapGet(Documents + "/{assetId}", ProjectRequests.Handle(GetAsync)).RequireAuthorization(ToyArtPolicies.ProjectViewer);
        endpoints.MapPut(Documents + "/{assetId}", ProjectRequests.Handle(PutAsync)).RequireAuthorization(ToyArtPolicies.ProjectEditor);
        endpoints.MapDelete(Documents + "/{assetId}", ProjectRequests.Handle(DeleteAsync)).RequireAuthorization(ToyArtPolicies.ProjectEditor);
        endpoints.MapGet(Documents + "/{assetId}/history", ProjectRequests.Handle(HistoryAsync)).RequireAuthorization(ToyArtPolicies.ProjectViewer);
    }

    private static async Task ListAsync(HttpContext context, ProjectContent project)
    {
        var store = context.RequestServices.GetRequiredService<IDocumentStore>();
        var prefix = context.Request.Query["prefix"].ToString();
        var documents = await store.ListAsync(prefix.Length == 0 ? null : prefix, context.RequestAborted).ConfigureAwait(false);
        var items = documents.Select(document => new DocumentListItem(document.Id, document.Type, document.Revision, document.Source)).ToArray();
        await context.Response.WriteAsJsonAsync(
            new DocumentListResponse(items), ToyArtJsonContext.Default.DocumentListResponse, cancellationToken: context.RequestAborted).ConfigureAwait(false);
    }

    private static async Task GetAsync(HttpContext context, ProjectContent project)
    {
        var assetId = DocumentIdOf(context);
        var store = context.RequestServices.GetRequiredService<IDocumentStore>();
        var document = await store.GetAsync(assetId, context.RequestAborted).ConfigureAwait(false)
            ?? throw ServerErrors.DocumentNotFound(assetId);
        context.Response.Headers.ETag = ProjectRequests.Quote(document.Revision);
        context.Response.Headers.CacheControl = "no-cache";
        if (ProjectRequests.Unquote(context.Request.Headers.IfNoneMatch) == document.Revision)
        {
            context.Response.StatusCode = StatusCodes.Status304NotModified;
            return;
        }

        context.Response.ContentType = "application/json; charset=utf-8";
        await context.Response.WriteAsync(document.Text, context.RequestAborted).ConfigureAwait(false);
    }

    private static async Task PutAsync(HttpContext context, ProjectContent project)
    {
        var assetId = DocumentIdOf(context);
        var expected = Precondition(context, allowCreate: true);
        var limits = context.RequestServices.GetRequiredService<DocumentLimits>();
        var body = await ProjectRequests.ReadBodyAsync(context, limits.MaxBytes).ConfigureAwait(false);
        var validation = body is null
            ? new DocumentValidationResult(null, [DocumentValidation.TooLarge(limits)])
            : DocumentValidation.Validate(body, assetId, limits);
        if (validation.Document is null)
        {
            await ProblemResults.WriteAsync(context, ServerErrors.InvalidDocument(assetId), validation.Problems).ConfigureAwait(false);
            return;
        }

        var store = context.RequestServices.GetRequiredService<IDocumentStore>();
        var result = await store.SaveAsync(assetId, validation.Document, expected, ProjectRequests.AccountId(context), context.RequestAborted)
            .ConfigureAwait(false);
        if (await WriteFailureAsync(context, assetId, result).ConfigureAwait(false))
        {
            return;
        }

        context.RequestServices.GetRequiredService<ToyArtMetrics>().RecordDocumentSaved(store.Mode);
        var created = result.Status == SaveStatus.Created;
        var details = new JsonObject { ["projectId"] = project.ProjectId, ["revision"] = result.Revision, ["created"] = created };
        await AuditOf(context).RecordAsync(context, AuditActions.ProjectDocumentSave, assetId, details, CancellationToken.None).ConfigureAwait(false);
        context.Response.StatusCode = created ? StatusCodes.Status201Created : StatusCodes.Status200OK;
        context.Response.Headers.ETag = ProjectRequests.Quote(result.Revision!);
        if (result.Status == SaveStatus.Created)
        {
            context.Response.Headers.Location = context.Request.Path.Value;
        }

        await context.Response.WriteAsJsonAsync(
            new SaveDocumentResponse(assetId, result.Revision!), ToyArtJsonContext.Default.SaveDocumentResponse, cancellationToken: context.RequestAborted)
            .ConfigureAwait(false);
    }

    private static async Task DeleteAsync(HttpContext context, ProjectContent project)
    {
        var assetId = DocumentIdOf(context);
        var expected = Precondition(context, allowCreate: false)!;
        var store = context.RequestServices.GetRequiredService<IDocumentStore>();
        var result = await store.DeleteAsync(assetId, expected, ProjectRequests.AccountId(context), context.RequestAborted).ConfigureAwait(false);
        if (await WriteFailureAsync(context, assetId, result).ConfigureAwait(false))
        {
            return;
        }

        context.RequestServices.GetRequiredService<ToyArtMetrics>().RecordDocumentSaved(store.Mode);
        var details = new JsonObject { ["projectId"] = project.ProjectId, ["revision"] = result.Revision };
        await AuditOf(context).RecordAsync(context, AuditActions.ProjectDocumentDelete, assetId, details, CancellationToken.None).ConfigureAwait(false);
        context.Response.StatusCode = StatusCodes.Status204NoContent;
    }

    private static AuditLog AuditOf(HttpContext context) => context.RequestServices.GetRequiredService<AuditLog>();

    private static async Task HistoryAsync(HttpContext context, ProjectContent project)
    {
        var assetId = DocumentIdOf(context);
        var store = context.RequestServices.GetRequiredService<IDocumentStore>();
        var revisions = await store.HistoryAsync(assetId, context.RequestAborted).ConfigureAwait(false);
        if (revisions.Count == 0 && await store.GetAsync(assetId, context.RequestAborted).ConfigureAwait(false) is null)
        {
            throw ServerErrors.DocumentNotFound(assetId);
        }

        var items = revisions
            .Select(revision => new DocumentHistoryItem(revision.Revision, revision.AuthorId, revision.CreatedAt, revision.ContentHash, revision.Deleted))
            .ToArray();
        await context.Response.WriteAsJsonAsync(
            new DocumentHistoryResponse(store.HistorySource, items), ToyArtJsonContext.Default.DocumentHistoryResponse, cancellationToken: context.RequestAborted)
            .ConfigureAwait(false);
    }

    /// <summary>The route's Asset ID; 422 TAE8808 unless it is a Project Document id.</summary>
    private static string DocumentIdOf(HttpContext context)
    {
        var assetId = ProjectRequests.RouteValue(context, "assetId");
        if (!DocumentIds.IsAssetId(assetId))
        {
            throw ServerErrors.InvalidAssetId(assetId, "is not an Asset ID (<prefix>.<kebab-name>, at most 96 characters)");
        }

        if (!DocumentIds.IsDocumentId(assetId))
        {
            throw ServerErrors.InvalidAssetId(assetId, "is not a Project Document id (level., prefab., anim. or data.)");
        }

        return assetId;
    }

    /// <summary>
    /// The Revision the write is based on (<c>If-Match</c>), or null for a create
    /// (<c>If-None-Match: *</c>, only when <paramref name="allowCreate"/>); 428 TAE8813 without either.
    /// </summary>
    private static string? Precondition(HttpContext context, bool allowCreate)
    {
        var ifMatch = ProjectRequests.Unquote(context.Request.Headers.IfMatch);
        if (ifMatch is not null)
        {
            return ifMatch;
        }

        if (allowCreate && context.Request.Headers.IfNoneMatch.ToString().Trim() == "*")
        {
            return null;
        }

        throw ServerErrors.PreconditionRequired();
    }

    /// <summary>Writes the answer of a conflict (409 TAE8805) or a missing document (404 TAE8807); false on success.</summary>
    private static async Task<bool> WriteFailureAsync(HttpContext context, string assetId, SaveResult result)
    {
        switch (result.Status)
        {
            case SaveStatus.Conflict:
                IReadOnlyList<ToyArtProblemItem> problems = result.Revision is null ? [] : [new ToyArtProblemItem("currentRevision", result.Revision)];
                await ProblemResults.WriteAsync(context, ServerErrors.RevisionConflict(assetId), problems).ConfigureAwait(false);
                return true;
            case SaveStatus.NotFound:
                await ProblemResults.WriteAsync(context, ServerErrors.DocumentNotFound(assetId)).ConfigureAwait(false);
                return true;
            default:
                return false;
        }
    }
}

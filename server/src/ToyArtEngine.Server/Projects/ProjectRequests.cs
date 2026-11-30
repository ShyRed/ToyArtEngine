using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Projects;

/// <summary>
/// Shared plumbing of the <c>/api/projects/{projectId}</c> routes (documents and Assets): the Project
/// id check (TAE8809), problem answers for <see cref="ToyArtException"/>, the signed-in Account,
/// entity tags and bounded body reads. Handlers are plain <see cref="RequestDelegate"/>s, so no
/// parameter binding needs runtime code generation (Native AOT).
/// </summary>
internal static class ProjectRequests
{
    /// <summary>The route prefix of every Project route.</summary>
    public const string RoutePrefix = "/api/projects/{projectId}";

    /// <summary>
    /// Wraps a handler: answers 404 TAE8809 when the route names another Project, and turns a thrown
    /// <see cref="ToyArtException"/> into its problem answer (server-side codes are logged as errors).
    /// </summary>
    /// <param name="handler">The handler, given the request and the server's Project.</param>
    /// <returns>The request delegate to map.</returns>
    public static RequestDelegate Handle(Func<HttpContext, ProjectContent, Task> handler) => async context =>
    {
        var project = context.RequestServices.GetRequiredService<ProjectContent>();
        var projectId = context.GetRouteValue("projectId") as string ?? "";
        if (!string.Equals(projectId, project.ProjectId, StringComparison.Ordinal))
        {
            await ProblemResults.WriteAsync(context, ServerErrors.UnknownProject(projectId)).ConfigureAwait(false);
            return;
        }

        try
        {
            await handler(context, project).ConfigureAwait(false);
        }
        catch (ToyArtException error) when (!context.Response.HasStarted)
        {
            // Server-side codes (TAE8810) are logged where they are detected, with their details.
            await ProblemResults.WriteAsync(context, error).ConfigureAwait(false);
        }
    };

    /// <summary>The signed-in Account's id (the <c>NameIdentifier</c> claim).</summary>
    /// <param name="context">The request.</param>
    /// <returns>The Account id.</returns>
    /// <exception cref="InvalidOperationException">The endpoint has no authenticated Account (a missing policy).</exception>
    public static string AccountId(HttpContext context) =>
        context.User.FindFirstValue(ClaimTypes.NameIdentifier)
        ?? throw new InvalidOperationException("The endpoint ran without a signed-in Account.");

    /// <summary>A string route value, or "".</summary>
    /// <param name="context">The request.</param>
    /// <param name="name">The route parameter.</param>
    /// <returns>The value.</returns>
    public static string RouteValue(HttpContext context, string name) => context.GetRouteValue(name) as string ?? "";

    /// <summary>An entity tag as sent in <c>ETag</c>: the value in double quotes.</summary>
    /// <param name="value">The Revision or hash.</param>
    /// <returns>The quoted tag.</returns>
    public static string Quote(string value) => "\"" + value + "\"";

    /// <summary>The value inside an <c>If-Match</c>/<c>If-None-Match</c> entity tag (<c>"r3"</c> or <c>W/"r3"</c> → <c>r3</c>), or null when absent.</summary>
    /// <param name="header">The header value.</param>
    /// <returns>The unquoted value, or null.</returns>
    public static string? Unquote(string? header)
    {
        if (string.IsNullOrWhiteSpace(header))
        {
            return null;
        }

        var tag = header.Trim();
        if (tag.StartsWith("W/", StringComparison.Ordinal))
        {
            tag = tag[2..];
        }

        return tag.Length >= 2 && tag[0] == '"' && tag[^1] == '"' ? tag[1..^1] : tag;
    }

    /// <summary>
    /// Reads the whole request body when it has at most <paramref name="maxBytes"/> bytes (the
    /// server's request size limit for this request is raised to match); null when it is larger.
    /// </summary>
    /// <param name="context">The request.</param>
    /// <param name="maxBytes">The largest accepted body.</param>
    /// <returns>The body, or null when it exceeds the limit.</returns>
    public static async Task<byte[]?> ReadBodyAsync(HttpContext context, long maxBytes)
    {
        ArgumentNullException.ThrowIfNull(context);
        if (context.Request.ContentLength > maxBytes)
        {
            return null;
        }

        AllowBodySize(context, maxBytes + BodySizeHeadroom);
        using var buffer = new MemoryStream();
        var chunk = new byte[81920];
        try
        {
            int read;
            while ((read = await context.Request.Body.ReadAsync(chunk, context.RequestAborted).ConfigureAwait(false)) > 0)
            {
                if (buffer.Length + read > maxBytes)
                {
                    return null;
                }

                buffer.Write(chunk, 0, read);
            }
        }
        catch (BadHttpRequestException exception) when (IsBodyTooLarge(exception))
        {
            return null;
        }

        return buffer.ToArray();
    }

    /// <summary>
    /// How far above an endpoint's own limit the server's request body limit is raised, so the
    /// endpoint's byte counter trips first. Kestrel counts chunked bodies including what its body pump
    /// has read ahead of the endpoint; without headroom it would reject an over-limit body itself.
    /// </summary>
    public const long BodySizeHeadroom = 1024 * 1024;

    /// <summary>
    /// True when the server rejected the body as larger than its request body limit (Kestrel throws
    /// this from <c>Request.Body.ReadAsync</c>); callers answer it like their own size limit.
    /// </summary>
    /// <param name="exception">The exception a body read threw.</param>
    /// <returns>Whether it means "body too large".</returns>
    public static bool IsBodyTooLarge(BadHttpRequestException exception)
    {
        ArgumentNullException.ThrowIfNull(exception);
        return exception.StatusCode == StatusCodes.Status413PayloadTooLarge;
    }

    /// <summary>Sets the server's request body limit of this request (when it can still change).</summary>
    /// <param name="context">The request.</param>
    /// <param name="maxBytes">The new limit.</param>
    public static void AllowBodySize(HttpContext context, long maxBytes)
    {
        ArgumentNullException.ThrowIfNull(context);
        var feature = context.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (feature is { IsReadOnly: false })
        {
            feature.MaxRequestBodySize = maxBytes;
        }
    }
}

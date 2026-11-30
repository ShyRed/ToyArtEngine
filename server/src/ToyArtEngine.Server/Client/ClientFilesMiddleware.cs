using System.Collections.Concurrent;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.FileProviders;

namespace ToyArtEngine.Server.Client;

/// <summary>
/// Serves the built client (§5.2, SRV-02, AST-15): Vite's hashed <c>assets/</c> as immutable, every
/// other file as <c>no-cache</c> with a strong ETag (304 on a match), and <c>index.html</c> for SPA
/// routes. It is the terminal step of the client fallback: anything it cannot serve is a 404 with
/// an empty body.
/// </summary>
internal sealed class ClientFilesMiddleware(IFileProvider files)
{
    /// <summary>The cache header of Vite's content-hashed output under <c>assets/</c>.</summary>
    public const string ImmutableCacheControl = "public, max-age=31536000, immutable";

    /// <summary>The cache header of every other file: revalidate with the ETag on every use.</summary>
    public const string RevalidateCacheControl = "no-cache";

    private const string IndexFile = "index.html";

    private static readonly Dictionary<string, string> ContentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".html"] = "text/html; charset=utf-8",
        [".js"] = "text/javascript; charset=utf-8",
        [".mjs"] = "text/javascript; charset=utf-8",
        [".css"] = "text/css; charset=utf-8",
        [".json"] = "application/json; charset=utf-8",
        [".wasm"] = "application/wasm",
        [".png"] = "image/png",
        [".jpg"] = "image/jpeg",
        [".jpeg"] = "image/jpeg",
        [".webp"] = "image/webp",
        [".ktx2"] = "image/ktx2",
        [".glb"] = "model/gltf-binary",
        [".gltf"] = "model/gltf+json",
        [".bin"] = "application/octet-stream",
        [".ico"] = "image/x-icon",
        [".txt"] = "text/plain; charset=utf-8",
        [".woff2"] = "font/woff2",
        [".map"] = "application/json; charset=utf-8",
    };

    private readonly ConcurrentDictionary<string, CachedTag> _etags = new(StringComparer.Ordinal);

    /// <summary>Answers a request with a client file, the SPA page or an empty 404.</summary>
    /// <param name="context">The request context.</param>
    /// <returns>The completed answer.</returns>
    public async Task InvokeAsync(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        var request = context.Request;
        if (!HttpMethods.IsGet(request.Method) && !HttpMethods.IsHead(request.Method))
        {
            context.Response.StatusCode = StatusCodes.Status404NotFound;
            return;
        }

        var path = NormalizePath(request.Path.Value);
        if (path is null)
        {
            context.Response.StatusCode = StatusCodes.Status404NotFound;
            return;
        }

        var file = files.GetFileInfo(path);
        if (!file.Exists || file.IsDirectory)
        {
            if (!IsSpaRoute(path, request))
            {
                context.Response.StatusCode = StatusCodes.Status404NotFound;
                return;
            }

            path = IndexFile;
            file = files.GetFileInfo(path);
            if (!file.Exists || file.IsDirectory)
            {
                context.Response.StatusCode = StatusCodes.Status404NotFound;
                return;
            }
        }

        await ServeAsync(context, path, file).ConfigureAwait(false);
    }

    /// <summary>
    /// A request path as a provider sub-path, or null when it is unsafe: no backslash, no empty,
    /// <c>.</c> or <c>..</c> segment, no NUL or colon. <c>"/"</c> becomes <c>index.html</c>.
    /// </summary>
    /// <param name="requestPath">The decoded request path.</param>
    /// <returns>The sub-path without a leading slash, or null.</returns>
    public static string? NormalizePath(string? requestPath)
    {
        if (string.IsNullOrEmpty(requestPath) || requestPath == "/")
        {
            return IndexFile;
        }

        if (requestPath[0] != '/' || requestPath.AsSpan().IndexOfAny('\\', '\0', ':') >= 0)
        {
            return null;
        }

        var relative = requestPath[1..];
        foreach (var segment in relative.Split('/'))
        {
            if (segment.Length == 0 || segment == "." || segment == "..")
            {
                return null;
            }
        }

        return relative;
    }

    /// <summary>The content type of a file name and whether it must be downloaded (unknown extensions).</summary>
    /// <param name="fileName">A file name or path.</param>
    /// <returns>The content type and whether to add <c>Content-Disposition: attachment</c>.</returns>
    public static (string ContentType, bool Attachment) ContentTypeOf(string fileName) =>
        ContentTypes.TryGetValue(Path.GetExtension(fileName), out var type)
            ? (type, false)
            : ("application/octet-stream", true);

    private static bool IsSpaRoute(string path, HttpRequest request)
    {
        var lastSegment = path[(path.LastIndexOf('/') + 1)..];
        return !lastSegment.Contains('.', StringComparison.Ordinal)
            && request.Headers.Accept.ToString().Contains("text/html", StringComparison.OrdinalIgnoreCase);
    }

    private async Task ServeAsync(HttpContext context, string path, IFileInfo file)
    {
        var response = context.Response;
        var etag = await ETagOfAsync(path, file, context.RequestAborted).ConfigureAwait(false);
        response.Headers.CacheControl = path.StartsWith("assets/", StringComparison.Ordinal) ? ImmutableCacheControl : RevalidateCacheControl;
        response.Headers.ETag = etag;
        var (contentType, attachment) = ContentTypeOf(path);

        if (Matches(context.Request.Headers.IfNoneMatch, etag))
        {
            response.StatusCode = StatusCodes.Status304NotModified;
            return;
        }

        response.StatusCode = StatusCodes.Status200OK;
        response.ContentType = contentType;
        if (attachment)
        {
            response.Headers.ContentDisposition = "attachment";
        }

        response.ContentLength = file.Length;
        if (HttpMethods.IsHead(context.Request.Method))
        {
            return;
        }

        var stream = file.CreateReadStream();
        await using (stream.ConfigureAwait(false))
        {
            await stream.CopyToAsync(response.Body, context.RequestAborted).ConfigureAwait(false);
        }
    }

    /// <summary>A strong ETag: the first 16 bytes of the file's SHA-256 in hex, computed once per file version.</summary>
    private async Task<string> ETagOfAsync(string path, IFileInfo file, CancellationToken cancellationToken)
    {
        if (_etags.TryGetValue(path, out var cached) && cached.LastModified == file.LastModified && cached.Length == file.Length)
        {
            return cached.ETag;
        }

        byte[] hash;
        var stream = file.CreateReadStream();
        await using (stream.ConfigureAwait(false))
        {
            hash = await SHA256.HashDataAsync(stream, cancellationToken).ConfigureAwait(false);
        }

#pragma warning disable CA1308 // ETags are lower-case hex like every other hash the server writes.
        var etag = "\"" + Convert.ToHexString(hash, 0, 16).ToLowerInvariant() + "\"";
#pragma warning restore CA1308
        _etags[path] = new CachedTag(file.LastModified, file.Length, etag);
        return etag;
    }

    private static bool Matches(Microsoft.Extensions.Primitives.StringValues ifNoneMatch, string etag)
    {
        foreach (var value in ifNoneMatch)
        {
            foreach (var candidate in (value ?? string.Empty).Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries))
            {
                if (candidate == "*" || candidate == etag || candidate == "W/" + etag)
                {
                    return true;
                }
            }
        }

        return false;
    }

    private sealed record CachedTag(DateTimeOffset LastModified, long Length, string ETag);
}

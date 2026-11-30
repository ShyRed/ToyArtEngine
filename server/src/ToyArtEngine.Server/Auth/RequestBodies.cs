using System.Text.Json;
using System.Text.Json.Serialization.Metadata;
using Microsoft.AspNetCore.Http;

namespace ToyArtEngine.Server.Auth;

/// <summary>
/// Reads the small JSON bodies of the auth and Account routes with source-generated metadata
/// (AOT safe). A missing, oversized or malformed body reads as null, so each route answers with its
/// own validation problem instead of a framework 400.
/// </summary>
internal static class RequestBodies
{
    /// <summary>The largest body these routes read, in bytes.</summary>
    public const int MaxBytes = 64 * 1024;

    /// <summary>The body as <typeparamref name="T"/>, or null when it is missing or not valid JSON for it.</summary>
    /// <typeparam name="T">The request record.</typeparam>
    /// <param name="request">The request.</param>
    /// <param name="typeInfo">Its source-generated metadata.</param>
    /// <returns>The body, or null.</returns>
    public static async Task<T?> ReadAsync<T>(HttpRequest request, JsonTypeInfo<T> typeInfo)
        where T : class
    {
        ArgumentNullException.ThrowIfNull(request);
        var bytes = await ReadBytesAsync(request, MaxBytes).ConfigureAwait(false);
        if (bytes is null || bytes.Length == 0)
        {
            return null;
        }

        try
        {
            return JsonSerializer.Deserialize(bytes, typeInfo);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    /// <summary>The raw body, or null when it is longer than <paramref name="maxBytes"/>.</summary>
    /// <param name="request">The request.</param>
    /// <param name="maxBytes">The longest accepted body.</param>
    /// <returns>The bytes, or null when too long.</returns>
    public static async Task<byte[]?> ReadBytesAsync(HttpRequest request, int maxBytes)
    {
        ArgumentNullException.ThrowIfNull(request);
        if (request.ContentLength > maxBytes)
        {
            return null;
        }

        using var buffer = new MemoryStream();
        var chunk = new byte[8192];
        int read;
        while ((read = await request.Body.ReadAsync(chunk, request.HttpContext.RequestAborted).ConfigureAwait(false)) > 0)
        {
            if (buffer.Length + read > maxBytes)
            {
                return null;
            }

            buffer.Write(chunk, 0, read);
        }

        return buffer.ToArray();
    }
}

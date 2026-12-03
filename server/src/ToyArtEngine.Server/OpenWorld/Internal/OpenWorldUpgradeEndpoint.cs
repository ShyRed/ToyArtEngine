using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.OpenWorld.Internal;

/// <summary>
/// Maps <c>POST /api/worlds/{worldId}/upgrade</c> (M13 contract §11.4, §14.3, policy
/// <see cref="ToyArtPolicies.ProjectEditor"/>): body <c>{ "chunks": [{ "x", "z" }] | null }</c>
/// (an empty or missing body upgrades every generated Chunk), answer
/// <c>{ "upgraded", "failed", "errors" }</c>. An unknown or non-Open-World id answers 404 TAE8950.
/// The JSON is read and written by hand (Native AOT, no serializer context needed).
/// </summary>
internal static class OpenWorldUpgradeEndpoint
{
    /// <summary>The route.</summary>
    public const string Route = "/api/worlds/{worldId}/upgrade";

    /// <summary>The most Chunks one request names.</summary>
    public const int MaxChunks = 4096;

    /// <summary>The largest request body in bytes: <see cref="MaxChunks"/> entries of up to 64 bytes each.</summary>
    public const int MaxBodyBytes = MaxChunks * 64;

    /// <summary>Maps the route. Called by MapToyArtEngine.</summary>
    /// <param name="endpoints">The application's endpoint route builder.</param>
    public static void Map(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);
        endpoints.MapPost(Route, new RequestDelegate(UpgradeAsync)).RequireAuthorization(ToyArtPolicies.ProjectEditor);
    }

    /// <summary>The Chunks of a request body; null for every generated Chunk.</summary>
    /// <param name="body">The UTF-8 body (empty: every Chunk).</param>
    /// <returns>The Chunks or null.</returns>
    /// <exception cref="FormatException">The body is not <c>{ "chunks": [{x, z}] | null }</c>.</exception>
    public static IReadOnlyList<ChunkKey>? ParseChunks(ReadOnlySpan<byte> body)
    {
        if (body.IsEmpty)
        {
            return null;
        }

        try
        {
            using var document = JsonDocument.Parse(body.ToArray());
            if (document.RootElement.ValueKind != JsonValueKind.Object)
            {
                throw new FormatException("the body must be a JSON object");
            }

            if (!document.RootElement.TryGetProperty("chunks", out var list) || list.ValueKind == JsonValueKind.Null)
            {
                return null;
            }

            if (list.ValueKind != JsonValueKind.Array || list.GetArrayLength() > MaxChunks)
            {
                throw new FormatException($"chunks must be null or an array of at most {MaxChunks} {{x, z}} objects");
            }

            return [.. list.EnumerateArray().Select(entry => new ChunkKey(Coordinate(entry, "x"), Coordinate(entry, "z")))];
        }
        catch (JsonException exception)
        {
            throw new FormatException(exception.Message, exception);
        }
    }

    /// <summary>The answer body.</summary>
    /// <param name="result">The upgrade result.</param>
    /// <returns>The UTF-8 JSON.</returns>
    public static byte[] Write(OpenWorldUpgradeResult result)
    {
        ArgumentNullException.ThrowIfNull(result);
        using var stream = new MemoryStream();
        using (var writer = new Utf8JsonWriter(stream))
        {
            writer.WriteStartObject();
            writer.WriteNumber("upgraded", result.Upgraded);
            writer.WriteNumber("failed", result.Failed);
            writer.WriteStartArray("errors");
            foreach (var error in result.Errors)
            {
                writer.WriteStringValue(error);
            }

            writer.WriteEndArray();
            writer.WriteEndObject();
        }

        return stream.ToArray();
    }

    private static int Coordinate(JsonElement entry, string name) =>
        entry.ValueKind == JsonValueKind.Object && entry.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out var number)
            ? number
            : throw new FormatException($"every chunk needs an integer \"{name}\"");

    /// <summary>The body, read up to <see cref="MaxBodyBytes"/>; a larger one is refused before it is buffered.</summary>
    private static async Task<byte[]> ReadBodyAsync(HttpContext context)
    {
        if (context.Request.ContentLength > MaxBodyBytes)
        {
            throw new FormatException($"the body is larger than {MaxBodyBytes} bytes");
        }

        using var buffer = new MemoryStream();
        var chunk = new byte[8192];
        int read;
        while ((read = await context.Request.Body.ReadAsync(chunk, context.RequestAborted).ConfigureAwait(false)) > 0)
        {
            if (buffer.Length + read > MaxBodyBytes)
            {
                throw new FormatException($"the body is larger than {MaxBodyBytes} bytes");
            }

            buffer.Write(chunk, 0, read);
        }

        return buffer.ToArray();
    }

    private static async Task UpgradeAsync(HttpContext context)
    {
        var worldId = context.Request.RouteValues["worldId"] as string ?? "";
        IReadOnlyList<ChunkKey>? chunks;
        try
        {
            chunks = ParseChunks(await ReadBodyAsync(context).ConfigureAwait(false));
        }
        catch (FormatException exception)
        {
            await ProblemResults.WriteAsync(context, ServerErrors.ChunkUpgradeFailed("(request)", exception.Message)).ConfigureAwait(false);
            return;
        }

        OpenWorldUpgradeResult result;
        try
        {
            result = await context.RequestServices.GetRequiredService<IOpenWorlds>().UpgradeAsync(worldId, chunks, context.RequestAborted).ConfigureAwait(false);
        }
        catch (ToyArtException exception)
        {
            await ProblemResults.WriteAsync(context, exception).ConfigureAwait(false);
            return;
        }

        context.Response.ContentType = "application/json; charset=utf-8";
        await context.Response.Body.WriteAsync(Write(result), context.RequestAborted).ConfigureAwait(false);
    }
}

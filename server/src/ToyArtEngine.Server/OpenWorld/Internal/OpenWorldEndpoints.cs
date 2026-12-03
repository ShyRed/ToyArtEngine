using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.OpenWorld.Internal;

/// <summary>
/// Maps <c>GET /api/worlds/{worldId}/chunks</c> (M13 contract §11.4, Project editor policy): a JSON
/// array of <see cref="OpenWorldChunkStatus"/> with <c>chunk: {x, z}</c>, sorted by Chunk Key; an
/// unknown or non-Open-World id answers 404 TAE8950. Called by MapToyArtEngine.
/// </summary>
internal static class OpenWorldEndpoints
{
    /// <summary>The route of the Chunk list.</summary>
    public const string ChunksRoute = "/api/worlds/{worldId}/chunks";

    /// <summary>Maps the routes.</summary>
    /// <param name="endpoints">The application's endpoint route builder.</param>
    public static void Map(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);
        endpoints.MapGet(ChunksRoute, new RequestDelegate(WriteChunksAsync)).RequireAuthorization(ToyArtPolicies.ProjectEditor);
    }

    private static async Task WriteChunksAsync(HttpContext context)
    {
        var worldId = context.Request.RouteValues["worldId"] as string ?? "";
        IReadOnlyList<OpenWorldChunkStatus> chunks;
        try
        {
            chunks = await context.RequestServices.GetRequiredService<IOpenWorlds>().ChunksAsync(worldId, context.RequestAborted).ConfigureAwait(false);
        }
        catch (ToyArtException error)
        {
            await ProblemResults.WriteAsync(context, error).ConfigureAwait(false);
            return;
        }

        context.Response.ContentType = "application/json; charset=utf-8";
        context.Response.Headers.CacheControl = "no-cache";
        await using var json = new Utf8JsonWriter(context.Response.Body);
        Write(json, chunks);
        await json.FlushAsync(context.RequestAborted).ConfigureAwait(false);
    }

    /// <summary>Writes the Chunk list as the endpoint answers it.</summary>
    /// <param name="json">The writer.</param>
    /// <param name="chunks">The Chunks.</param>
    internal static void Write(Utf8JsonWriter json, IReadOnlyList<OpenWorldChunkStatus> chunks)
    {
        ArgumentNullException.ThrowIfNull(json);
        ArgumentNullException.ThrowIfNull(chunks);
        json.WriteStartArray();
        foreach (var status in chunks)
        {
            json.WriteStartObject();
            json.WriteStartObject("chunk");
            json.WriteNumber("x", status.Chunk.X);
            json.WriteNumber("z", status.Chunk.Z);
            json.WriteEndObject();
            json.WriteString("state", StateName(status.State));
            json.WriteNumber("revision", status.Revision);
            json.WriteNumber("lastEditSeq", status.LastEditSeq);
            json.WriteNumber("compactedThrough", status.CompactedThrough);
            json.WriteNumber("editOps", status.EditOps);
            json.WriteStartObject("generatorVersions");
            foreach (var (step, version) in status.GeneratorVersions.OrderBy(entry => entry.Key, StringComparer.Ordinal))
            {
                json.WriteNumber(step, version);
            }

            json.WriteEndObject();
            json.WriteEndObject();
        }

        json.WriteEndArray();
    }

    private static string StateName(OpenWorldChunkState state) => state switch
    {
        OpenWorldChunkState.Loading => "loading",
        OpenWorldChunkState.Active => "active",
        OpenWorldChunkState.Idle => "idle",
        _ => "evicted",
    };
}

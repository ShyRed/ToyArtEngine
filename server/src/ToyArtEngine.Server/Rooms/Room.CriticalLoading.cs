using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Generating a Level's Critical Data off the Room thread (M12 contract §10.1, invariant 5): the
/// loader of a Level asks <see cref="ICriticalDataProvider"/> (priority <c>Now</c>) for the Level's
/// Chunk and waits, up to <c>Generation:StepTimeout</c> times <see cref="MaxCriticalSteps"/>, before
/// it posts the Level; live regenerations (<c>Room.CriticalPreview.cs</c>) use the same call. A
/// failure never throws: it becomes the code and message the Room sends in <c>CriticalUnavailable</c>.
/// An Open World Room resolves the Chunk's Generator pins first (M13 §14.2).
/// </summary>
internal sealed partial class Room
{
    /// <summary>The Critical Data of <paramref name="info"/>'s Level Recipe; null when the Level names none (nothing is generated or sent).</summary>
    /// <param name="info">The loaded Level.</param>
    /// <param name="worldId">The Game World id (the cache key).</param>
    /// <returns>The outputs or the failure; null without a Level Recipe.</returns>
    private async Task<CriticalLoadResult?> LoadCriticalAsync(LevelInfo info, string worldId) =>
        info.Recipe is { } recipe
            ? await RunCriticalAsync(Request(worldId, info.Chunk, recipe) with { PinnedRecipe = Pin?.Recipe }, CancellationToken.None).ConfigureAwait(false)
            : null;

    private static CriticalChunkRequest Request(string worldId, ChunkKey chunk, LevelRecipe recipe) =>
        new(worldId, chunk, recipe.Name, recipe.Seed, recipe.Overrides, CriticalPriority.Now);

    /// <summary>
    /// Runs <paramref name="request"/> on the provider, off the Room thread. Cancelling
    /// <paramref name="superseded"/> throws <see cref="OperationCanceledException"/> (a newer request
    /// replaced this one); every other failure is returned.
    /// </summary>
    private async Task<CriticalLoadResult> RunCriticalAsync(CriticalChunkRequest request, CancellationToken superseded)
    {
        if (Services.Provider.GetService<ICriticalDataProvider>() is not { } provider)
        {
            return Failed(request, ServerErrors.InvalidLevelRecipe(request.Recipe, ["no Critical Data provider is registered on this server"]));
        }

        var limit = TimeSpan.FromMilliseconds(_settings.CriticalStepTimeoutMs * MaxCriticalSteps);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(superseded);
        timeout.CancelAfter(limit);
        try
        {
            request = await WithVersionPinsAsync(request, timeout.Token).ConfigureAwait(false);
            var result = await provider.GetAsync(request, timeout.Token).WaitAsync(timeout.Token).ConfigureAwait(false);
            return new CriticalLoadResult(result, null, null);
        }
        catch (OperationCanceledException) when (superseded.IsCancellationRequested)
        {
            throw;
        }
        catch (OperationCanceledException)
        {
            return Failed(request, ServerErrors.CriticalGenerationTimeout("every critical step", request.Recipe, limit));
        }
        catch (CriticalGenerationException exception)
        {
            CriticalRoomsLog.GenerationFailed(_logger, exception.Code, Id, request.Recipe, request.Chunk.X, request.Chunk.Z, exception.Message);
            return new CriticalLoadResult(null, exception.Code, exception.Message);
        }
        catch (Exception exception) when (exception is not OutOfMemoryException)
        {
            return Failed(request, ServerErrors.CriticalGeneratorFailed("(unknown)", request.Recipe, 0, exception.Message));
        }
    }

    /// <summary>
    /// In an Open World Room, <paramref name="request"/> with the Chunk's Generator pins (M13 §14.2,
    /// <see cref="Generation.Critical.Internal.IGeneratorPins"/>); unchanged in a Room on a Level, which
    /// does not pin (ADR 0090), or when the request already carries pins.
    /// </summary>
    private async Task<CriticalChunkRequest> WithVersionPinsAsync(CriticalChunkRequest request, CancellationToken cancellationToken)
    {
        if (!HostsOpenWorld || request.VersionPins is not null || request.WorldId.Length == 0
            || Services.Provider.GetService<Generation.Critical.Internal.IGeneratorPins>() is not { } pins)
        {
            return request;
        }

        var resolved = await pins.ResolveAsync(request.WorldId, request.Chunk, request.Recipe, cancellationToken).ConfigureAwait(false);
        return request with { VersionPins = resolved };
    }

    private CriticalLoadResult Failed(CriticalChunkRequest request, ToyArtException error)
    {
        CriticalRoomsLog.GenerationFailed(_logger, error.Code, Id, request.Recipe, request.Chunk.X, request.Chunk.Z, error.What);
        return new CriticalLoadResult(null, error.Code, error.What);
    }
}

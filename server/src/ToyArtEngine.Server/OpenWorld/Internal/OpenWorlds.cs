using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.OpenWorld.Internal;

/// <summary>
/// The <see cref="IOpenWorlds"/> service (M13 §11.4): the running Open World Rooms from the Room
/// manager, and a Game World's Chunks merged from storage (Evicted) and the running Room's published
/// slots (Loading, Active, Idle). <see cref="UpgradeAsync"/> runs <see cref="OpenWorldUpgrades"/>.
/// </summary>
internal sealed class OpenWorlds : IOpenWorlds
{
    private readonly IServiceProvider _provider;

    /// <summary>The DI constructor.</summary>
    /// <param name="provider">
    /// Resolves the Room manager, the Level catalog, the Chunk reads and the Generator Version upgrades
    /// (<see cref="OpenWorldUpgrades"/>, §14.3) when they are registered.
    /// </param>
    public OpenWorlds(IServiceProvider provider)
    {
        ArgumentNullException.ThrowIfNull(provider);
        _provider = provider;
    }

    /// <inheritdoc/>
    public IReadOnlyList<OpenWorldStatus> List() => _provider.GetService<RoomManager>()?.OpenWorldStatuses() ?? [];

    /// <inheritdoc/>
    public async Task<IReadOnlyList<OpenWorldChunkStatus>> ChunksAsync(string worldId, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(worldId);
        var room = _provider.GetService<RoomManager>()?.Rooms.FirstOrDefault(candidate => candidate.HostsOpenWorld && !candidate.IsClosed && candidate.GameWorldId == worldId);
        if (room is null && (!RoomIds.IsLevelKey(worldId) || _provider.GetService<ILevelCatalog>()?.Get(worldId).OpenWorld is null))
        {
            throw ServerErrors.NotOpenWorld($"The Game World \"{worldId}\"");
        }

        var chunks = new SortedDictionary<(int X, int Z), OpenWorldChunkStatus>();
        if (_provider.GetService<ChunkReads>() is { } reads)
        {
            foreach (var (chunk, info, revision) in await reads.ListChunksAsync(worldId, ct).ConfigureAwait(false))
            {
                chunks[(chunk.X, chunk.Z)] = new OpenWorldChunkStatus(
                    chunk, OpenWorldChunkState.Evicted, revision, info.LastSeq, info.CompactedThrough, info.OpCount, new Dictionary<string, int>(StringComparer.Ordinal));
            }
        }

        foreach (var status in room?.PublishedSlots ?? [])
        {
            chunks[(status.Chunk.X, status.Chunk.Z)] = status;
        }

        return [.. chunks.Values];
    }

    /// <inheritdoc/>
    public Task<OpenWorldUpgradeResult> UpgradeAsync(string worldId, IReadOnlyList<ChunkKey>? chunks, CancellationToken ct) =>
        _provider.GetRequiredService<OpenWorldUpgrades>().UpgradeAsync(worldId, chunks, ct);
}

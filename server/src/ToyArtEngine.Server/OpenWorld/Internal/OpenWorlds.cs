using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.OpenWorld.Internal;

/// <summary>
/// The <see cref="IOpenWorlds"/> service (M13 §11.4). M13 seed: no Open World Room runs yet, so
/// <see cref="List"/> is empty; stream A implements <see cref="ChunksAsync"/> and stream B
/// <see cref="UpgradeAsync"/>.
/// </summary>
internal sealed class OpenWorlds : IOpenWorlds
{
    /// <inheritdoc/>
    public IReadOnlyList<OpenWorldStatus> List() => [];

    /// <inheritdoc/>
    public Task<IReadOnlyList<OpenWorldChunkStatus>> ChunksAsync(string worldId, CancellationToken ct) =>
        throw new NotImplementedException("M13: not implemented");

    /// <inheritdoc/>
    public Task<OpenWorldUpgradeResult> UpgradeAsync(string worldId, IReadOnlyList<ChunkKey>? chunks, CancellationToken ct) =>
        throw new NotImplementedException("M13: not implemented");
}

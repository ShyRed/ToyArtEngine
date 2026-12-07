using System.Diagnostics;
using ToyArtEngine.Server.World;
using ToyArtEngine.Testing;

namespace ToyArtEngine.Server.Bench;

/// <summary>
/// <c>server/critical.chunk</c> (M18 §15.2): <c>layout@1</c>, <c>terrain@1</c>, <c>placements@1</c> and
/// <c>walkable@1</c> for one Chunk through the engine's generation service, with the Critical Data
/// cache off so every run generates. Each run takes a new Chunk; the mean is per Chunk.
/// </summary>
internal sealed class CriticalChunkBench : IServerBench
{
    private const int Warmups = 4;
    private const int Iterations = 30;

    /// <inheritdoc/>
    public string Id => "server/critical.chunk";

    /// <inheritdoc/>
    public async Task<IReadOnlyList<BenchResult>> RunAsync()
    {
        using var content = new BenchContent();
        await using var fixture = await RoomFixture.StartAsync(new RoomFixtureOptions
        {
            ContentRoot = content.Root,
            Level = BenchContent.World,
            Configure = options => options.Generation.Cache = false,
        }).ConfigureAwait(false);

        var chunk = 0;
        for (var run = 0; run < Warmups; run++)
        {
            await fixture.GenerateAsync(ChunkAt(chunk++)).ConfigureAwait(false);
        }

        var totalMs = 0.0;
        for (var run = 0; run < Iterations; run++)
        {
            var started = Stopwatch.GetTimestamp();
            await fixture.GenerateAsync(ChunkAt(chunk++)).ConfigureAwait(false);
            totalMs += Stopwatch.GetElapsedTime(started).TotalMilliseconds;
        }

        return [new BenchResult(Id, totalMs / Iterations)];
    }

    /// <summary>A spiral-free walk over distinct Chunks: rows of 16.</summary>
    private static ChunkKey ChunkAt(int index) => new(index % 16, index / 16);
}

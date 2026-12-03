using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay.Internal.WorldEdits;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.World;
using Xunit;
using static ToyArtEngine.Server.Tests.OpenWorld.Edits.BrushKit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Edits;

/// <summary>
/// M13 contract §13.3 (EDT-10): the brush's falloff <c>w = (1 − (d/r)²)²</c>, each mode's delta
/// rounded half away from zero, paint where <c>w ≥ 0.5</c>, border samples written to every Chunk
/// that shares them, and the whole-brush failures (TAE8953, TAE8954).
/// </summary>
public sealed class TerrainBrushTests
{
    private static readonly ChunkKey Home = new(0, 0);

    [Fact]
    public void RaiseAddsTheStrengthAtTheCentreAndFallsOffWithDistance()
    {
        var chunks = new FakeOpenWorldChunks().ActivateAround(1);

        var (chunk, delta) = Assert.Single(Run(chunks, Stroke(TerrainBrushMode.Raise, 10, 10, radius: 4, strength: 1000)));

        Assert.Equal(Home, chunk);
        Assert.Equal(1000, DeltaAt(delta, Index(10, 10)));
        Assert.Equal(879, DeltaAt(delta, Index(11, 10))); // d/r = 0.25: (1 − 0.0625)² · 1000 = 878.9.
        Assert.Equal(563, DeltaAt(delta, Index(12, 10))); // d/r = 0.5: 562.5 rounds away from zero.
        Assert.Equal(0, DeltaAt(delta, Index(14, 10))); // d = r: w = 0, dropped.
        Assert.Equal(delta.HeightIndices.Order(), delta.HeightIndices);
        Assert.All(delta.HeightDeltasMm, value => Assert.NotEqual(0, value));
        Assert.Empty(delta.MaterialIndices);
        Assert.Equal("", delta.Material);
    }

    [Fact]
    public void ABrushOnTheOuterEdgeOfABoundedWorldEditsTheInBoundsChunkOnly()
    {
        var chunks = new FakeOpenWorldChunks().Activate(Home); // Bounds 0..0: Chunks (1, 0) and (-1, 0) are outside.
        var stroke = Stroke(TerrainBrushMode.Raise, 64, 10, radius: 2, strength: 1000);
        IReadOnlyList<(ChunkKey Chunk, TerrainEditDelta Delta)> Brush(Func<ChunkKey, bool>? inWorld) => TerrainBrushMath.Run(stroke, 32_000, chunk =>
            chunks.TryGetGeneratedHeights(chunk, out var samples, out var heights, out var names) ? new BrushChunk(samples, heights, null, names) : null, inWorld);

        var unbounded = Assert.Throws<ToyArtException>(() => Brush(null));
        var (chunk, delta) = Assert.Single(Brush(chunk => chunk == Home));
        var west = Assert.Single(TerrainBrushMath.Run(Stroke(TerrainBrushMode.Raise, 0, 10, radius: 2, strength: 1000), 32_000, chunk =>
            chunks.TryGetGeneratedHeights(chunk, out var samples, out var heights, out var names) ? new BrushChunk(samples, heights, null, names) : null, chunk => chunk == Home));

        Assert.Equal(ToyArtErrorCodes.ChunkNotLoaded, unbounded.Code);
        Assert.Equal(Home, chunk);
        Assert.Equal(1000, DeltaAt(delta, Index(64, 10))); // The outermost sample row of the world.
        Assert.Equal(1000, DeltaAt(west.Delta, Index(0, 10)));
    }

    [Fact]
    public void LowerIsTheMirrorOfRaise()
    {
        var chunks = new FakeOpenWorldChunks().ActivateAround(1);

        var delta = Run(chunks, Stroke(TerrainBrushMode.Lower, 10, 10, radius: 4, strength: 1000))[0].Delta;

        Assert.Equal(-1000, DeltaAt(delta, Index(10, 10)));
        Assert.Equal(-563, DeltaAt(delta, Index(12, 10)));
    }

    [Fact]
    public void FlattenMovesTheHeightTowardsTheTarget()
    {
        var chunks = new FakeOpenWorldChunks().ActivateAround(1, (_, _) => 2000);

        var delta = Run(chunks, Stroke(TerrainBrushMode.Flatten, 10, 10, radius: 4, strength: 1000, targetMm: 0))[0].Delta;

        Assert.Equal(-2000, DeltaAt(delta, Index(10, 10)));
        Assert.Equal(-1125, DeltaAt(delta, Index(12, 10))); // (0 − 2000) · 0.5625.

        var half = Run(chunks, Stroke(TerrainBrushMode.Flatten, 10, 10, radius: 4, strength: 500, targetMm: 3000))[0].Delta;
        Assert.Equal(500, DeltaAt(half, Index(10, 10))); // Half the way from 2000 to 3000.
    }

    [Fact]
    public void SmoothMovesTowardsTheMeanOfTheThreeByThreeNeighbours()
    {
        var chunks = new FakeOpenWorldChunks().ActivateAround(1, (x, z) => x == 10 && z == 10 ? 900 : 0);

        var delta = Run(chunks, Stroke(TerrainBrushMode.Smooth, 10, 10, radius: 1.5, strength: 1000))[0].Delta;

        Assert.Equal(-800, DeltaAt(delta, Index(10, 10))); // Mean 100, centre 900, w = 1.
        Assert.Equal(31, DeltaAt(delta, Index(11, 10))); // Mean 100, height 0, w = (1 − (1/1.5)²)² = 0.3086.
    }

    [Fact]
    public void SmoothReadsNeighboursAcrossTheChunkBorder()
    {
        // A ridge along x = 63 (Chunk 0) next to the border sample x = 64.
        var chunks = new FakeOpenWorldChunks().ActivateAround(1, (x, _) => x == 65 ? 900 : 0);

        var parts = Run(chunks, Stroke(TerrainBrushMode.Smooth, 64, 10, radius: 0.5, strength: 1000));

        // Only the border sample is inside the radius; its 3 × 3 mean sees x = 65 in Chunk (1, 0).
        Assert.Equal([new ChunkKey(0, 0), new ChunkKey(1, 0)], parts.Select(part => part.Chunk));
        Assert.Equal(300, DeltaAt(parts[0].Delta, Index(64, 10)));
        Assert.Equal(300, DeltaAt(parts[1].Delta, Index(0, 10)));
    }

    [Fact]
    public void PaintMarksSamplesWithAFalloffOfAtLeastOneHalf()
    {
        var chunks = new FakeOpenWorldChunks().ActivateAround(1);

        var delta = Assert.Single(Run(chunks, Stroke(TerrainBrushMode.Paint, 10, 10, radius: 4, strength: 0, material: "moss"))).Delta;

        Assert.Empty(delta.HeightIndices);
        Assert.Equal("moss", delta.Material);
        Assert.Equal(13, delta.MaterialIndices.Length); // d ≤ 2.16 m: the centre, 4 at 1 m, 4 at 1.41 m, 4 at 2 m.
        Assert.Contains(Index(12, 10), delta.MaterialIndices);
        Assert.DoesNotContain(Index(12, 11), delta.MaterialIndices); // d = 2.24 m: w = 0.47.
    }

    [Fact]
    public void BorderSamplesAreWrittenToBothChunksWithTheSameDelta()
    {
        var chunks = new FakeOpenWorldChunks().ActivateAround(1);

        var parts = Run(chunks, Stroke(TerrainBrushMode.Raise, 64, 32, radius: 2, strength: 1000));

        Assert.Equal([new ChunkKey(0, 0), new ChunkKey(1, 0)], parts.Select(part => part.Chunk));
        for (var z = 30; z <= 34; z++)
        {
            Assert.Equal(DeltaAt(parts[0].Delta, Index(64, z)), DeltaAt(parts[1].Delta, Index(0, z)));
        }

        Assert.Equal(1000, DeltaAt(parts[1].Delta, Index(0, 32)));
        Assert.Equal(563, DeltaAt(parts[0].Delta, Index(63, 32))); // d/r = 0.5.
        Assert.Equal(563, DeltaAt(parts[1].Delta, Index(1, 32)));
    }

    [Fact]
    public void ACornerBrushWritesOneOpPerChunkOfTheFour()
    {
        var chunks = new FakeOpenWorldChunks().ActivateAround(1);

        var parts = Run(chunks, Stroke(TerrainBrushMode.Raise, 0, 0, radius: 3, strength: 500));

        Assert.Equal([new ChunkKey(-1, -1), new ChunkKey(-1, 0), new ChunkKey(0, -1), new ChunkKey(0, 0)], parts.Select(part => part.Chunk));
        Assert.All(parts, part => Assert.Equal(500, DeltaAt(part.Delta, part.Chunk switch
        {
            { X: -1, Z: -1 } => Index(64, 64),
            { X: -1, Z: 0 } => Index(64, 0),
            { X: 0, Z: -1 } => Index(0, 64),
            _ => Index(0, 0),
        })));
    }

    [Fact]
    public void ATouchedChunkThatIsNotLoadedFailsTheWholeBrush()
    {
        var chunks = new FakeOpenWorldChunks().Activate(Home);

        var error = Assert.Throws<ToyArtException>(() => Run(chunks, Stroke(TerrainBrushMode.Raise, 63, 10, radius: 2, strength: 1000)));

        Assert.Equal(ToyArtErrorCodes.ChunkNotLoaded, error.Code);
        Assert.Contains("1,0", error.What, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(TerrainBrushMode.Raise, 33, 1000, "")]
    [InlineData(TerrainBrushMode.Raise, 4, 10_001, "")]
    [InlineData(TerrainBrushMode.Smooth, 4, 1001, "")]
    [InlineData(TerrainBrushMode.Paint, 4, 0, "")]
    public void AnInvalidBrushIsTae8954(TerrainBrushMode mode, double radius, int strength, string material)
    {
        var chunks = new FakeOpenWorldChunks().ActivateAround(1);

        var error = Assert.Throws<ToyArtException>(() => Run(chunks, Stroke(mode, 10, 10, radius, strength, material: material)));

        Assert.Equal(ToyArtErrorCodes.InvalidEdit, error.Code);
    }

    [Fact]
    public void ASummedDeltaBeyondOneHundredMetresFailsTheBrush()
    {
        var chunks = new FakeOpenWorldChunks().ActivateAround(1);
        var earlier = new int[FakeOpenWorldChunks.Samples * FakeOpenWorldChunks.Samples];
        earlier[Index(10, 10)] = 99_500;
        var sum = new TerrainEditSum(FakeOpenWorldChunks.Samples, earlier, new Dictionary<int, string>());

        var error = Assert.Throws<ToyArtException>(() => TerrainBrushMath.Run(
            Stroke(TerrainBrushMode.Raise, 10, 10, radius: 2, strength: 1000), 32_000, chunk =>
                chunks.TryGetGeneratedHeights(chunk, out var samples, out var heights, out var names) ? new BrushChunk(samples, heights, sum, names) : null));

        Assert.Equal(ToyArtErrorCodes.InvalidEdit, error.Code);
        Assert.Contains("100000", error.What, StringComparison.Ordinal);
    }

    [Fact]
    public void ANewMaterialIsRefusedOnceAChunkUsesSixteen()
    {
        var chunks = new FakeOpenWorldChunks().ActivateAround(1);
        var painted = Enumerable.Range(0, 12).ToDictionary(index => index, index => $"paint{index}");
        var sum = new TerrainEditSum(FakeOpenWorldChunks.Samples, new int[FakeOpenWorldChunks.Samples * FakeOpenWorldChunks.Samples], painted);
        BrushChunk? Lookup(ChunkKey chunk) =>
            chunks.TryGetGeneratedHeights(chunk, out var samples, out var heights, out var names) ? new BrushChunk(samples, heights, sum, names) : null;

        var error = Assert.Throws<ToyArtException>(() => TerrainBrushMath.Run(Stroke(TerrainBrushMode.Paint, 10, 10, 2, 0, material: "moss"), 32_000, Lookup));
        var known = TerrainBrushMath.Run(Stroke(TerrainBrushMode.Paint, 10, 10, 2, 0, material: "paint3"), 32_000, Lookup);

        Assert.Equal(ToyArtErrorCodes.InvalidEdit, error.Code);
        Assert.Equal("paint3", Assert.Single(known).Delta.Material);
    }
}

using System.Buffers.Binary;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.BuiltIn;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>PROC-23, M16 contract §10.1: <c>walkable@1</c> from slope, layout cells and placement proxies.</summary>
public sealed class WalkableGeneratorTests
{
    private static readonly ChunkKey Chunk = new(-1, 3);

    [Fact]
    public void WithoutEarlierOutputsEveryCellIsWalkable()
    {
        var walkable = Walkable("{}");

        Assert.Equal((500, 128, 128), (walkable.CellSizeMm, walkable.Width, walkable.Depth));
        Assert.All(walkable.Cells, cell => Assert.Equal(WalkableGenerator.Walkable, cell));
    }

    [Theory]
    [InlineData(250, 256)]
    [InlineData(300, 214)]
    [InlineData(2000, 32)]
    public void TheGridCoversTheWholeChunk(int cellSizeMm, int side)
    {
        var walkable = Walkable($$"""{ "cellSizeMm": {{cellSizeMm}} }""");

        Assert.Equal((side, side, side * side), (walkable.Width, walkable.Depth, walkable.Cells.Length));
        Assert.True((long)side * cellSizeMm >= 64000);
    }

    [Fact]
    public void ParamsOutsideTheirRangesAreRejected()
    {
        Assert.Throws<ArgumentException>(() => CriticalHarness.Params(new WalkableGenerator(), """{ "cellSizeMm": 100 }"""));
        Assert.Throws<ArgumentException>(() => CriticalHarness.Params(new WalkableGenerator(), """{ "maxSlopeDeg": 61 }"""));
        Assert.Throws<ArgumentException>(() => CriticalHarness.Params(new WalkableGenerator(), """{ "agentRadiusMm": -1 }"""));
        Assert.Throws<ArgumentException>(() => CriticalHarness.Params(new WalkableGenerator(), """{ "clearanceMm": 4001 }"""));
    }

    [Theory]
    [InlineData(26, WalkableGenerator.Blocked)]
    [InlineData(27, WalkableGenerator.Walkable)]
    public void ASlopeSteeperThanMaxSlopeBlocksTheCells(int maxSlopeDeg, byte expected)
    {
        // Rises 1 mm per 2 mm along x (26.57°): 250 mm between neighbouring 500 mm cells.
        var ramp = Ramp(32000);

        var walkable = Walkable($$"""{ "maxSlopeDeg": {{maxSlopeDeg}} }""", ("ground", ramp));

        Assert.All(walkable.Cells, cell => Assert.Equal(expected, cell));
    }

    [Fact]
    public void FlatTerrainIsWalkableEvenAtMaxSlopeZero()
    {
        var walkable = Walkable("""{ "maxSlopeDeg": 0 }""", ("terrain", Ramp(0)));

        Assert.All(walkable.Cells, cell => Assert.Equal(WalkableGenerator.Walkable, cell));
    }

    [Fact]
    public void NoiseTerrainBlocksOnlyWhereItIsSteep()
    {
        var hills = CriticalHarness.Run(new TerrainGenerator(), 42, Chunk, "terrain", """{ "amplitude": 30, "featureSize": 8 }""");

        var strict = Walkable("""{ "maxSlopeDeg": 10 }""", ("terrain", hills));
        var lenient = Walkable("""{ "maxSlopeDeg": 60 }""", ("terrain", hills));

        Assert.True(Count(strict, WalkableGenerator.Blocked) > Count(lenient, WalkableGenerator.Blocked));
        Assert.Contains(strict.Cells, cell => cell == WalkableGenerator.Walkable);
        for (var i = 0; i < strict.Cells.Length; i++)
        {
            Assert.True(strict.Cells[i] <= lenient.Cells[i], $"cell {i} is walkable at 10° but not at 60°");
        }
    }

    [Fact]
    public void LayoutCellsUnderTheCellCentresDecide()
    {
        var layoutPayload = CriticalHarness.Run(new LayoutGenerator(), 42, Chunk, "layout");
        var layout = layoutPayload.As<LayoutData>();

        var walkable = Walkable("{}", ("rooms", layoutPayload));

        for (var row = 0; row < walkable.Depth; row++)
        {
            for (var column = 0; column < walkable.Width; column++)
            {
                var cell = LayoutCells.At(layout, WalkableGenerator.CellCentreMm(column, 500), WalkableGenerator.CellCentreMm(row, 500));
                Assert.Equal(LayoutCells.IsWalkable(cell) ? 1 : 0, walkable.Cells[(row * walkable.Width) + column]);
            }
        }

        Assert.Contains(walkable.Cells, cell => cell == WalkableGenerator.Blocked);
        Assert.Contains(walkable.Cells, cell => cell == WalkableGenerator.Walkable);
    }

    [Fact]
    public void AProxyBlocksItsFootprintGrownByTheAgentRadius()
    {
        var placements = Placements(Object(1, 32000, 0, 32000, new ProxyShape { Kind = ProxyKind.Sphere, XMm = 1000 }));

        var walkable = Walkable("""{ "agentRadiusMm": 300 }""", ("placements", placements));

        for (var row = 0; row < walkable.Depth; row++)
        {
            for (var column = 0; column < walkable.Width; column++)
            {
                var dx = WalkableGenerator.CellCentreMm(column, 500) - 32000;
                var dz = WalkableGenerator.CellCentreMm(row, 500) - 32000;
                var inside = (dx * dx) + (dz * dz) < 1300L * 1300L;
                Assert.Equal(inside ? 0 : 1, walkable.Cells[(row * walkable.Width) + column]);
            }
        }
    }

    [Theory]
    [InlineData(1800, WalkableGenerator.Walkable)]
    [InlineData(3000, WalkableGenerator.Blocked)]
    public void AProxyAboveTheClearanceLeavesTheCellsWalkable(int clearanceMm, byte expected)
    {
        // A beam whose bottom is 2.5 m above the (flat, zero) ground.
        var beam = Object(1, 32250, 2500, 32250, new ProxyShape { Kind = ProxyKind.Box, XMm = 2000, YMm = 300, ZMm = 2000 });

        var walkable = Walkable($$"""{ "clearanceMm": {{clearanceMm}} }""", ("terrain", Ramp(0)), ("placements", Placements(beam)));

        Assert.Equal(expected, walkable.Cells[(64 * 128) + 64]);
    }

    [Fact]
    public void ProxiesOfKindNoneDoNotBlock()
    {
        var spawn = Object(1, 32000, 0, 32000, new ProxyShape { Kind = ProxyKind.None });

        var walkable = Walkable("{}", ("placements", Placements(spawn)));

        Assert.All(walkable.Cells, cell => Assert.Equal(WalkableGenerator.Walkable, cell));
    }

    [Theory]
    [InlineData(0u)]
    [InlineData(42u)]
    [InlineData(4294967295u)]
    public void AFullChainIsDeterministicValidAndBlocksEveryProxy(uint seed)
    {
        var earlier = Chain(seed, "terrain", "layout", "placements");

        var first = CriticalHarness.Run(new WalkableGenerator(), seed, Chunk, "walkable", "{}", earlier);
        var second = CriticalHarness.Run(new WalkableGenerator(), seed, Chunk, "walkable", "{}", Chain(seed, "terrain", "layout", "placements"));
        var walkable = first.As<WalkableData>();

        Assert.Equal(first.Hash, second.Hash);
        Assert.Equal(203, first.DataTag);
        Assert.Empty(CriticalOutputValidator.Problems(first));
        foreach (var item in earlier["placements"].As<PlacementData>().Objects.Where(item => item.Proxy.Kind != ProxyKind.None))
        {
            Assert.Equal(WalkableGenerator.Blocked, walkable.Cells[((item.ZMm / 500) * 128) + (item.XMm / 500)]);
        }
    }

    [Fact]
    public void EarlierStepsAreFoundWhateverTheirStepIds()
    {
        var chain = Chain(7, "terrain", "layout", "placements");
        var renamedChain = Earlier(("hills", chain["terrain"]), ("dungeon", chain["layout"]), ("props", chain["placements"]));

        var named = CriticalHarness.Run(new WalkableGenerator(), 7, Chunk, "walkable", "{}", chain);
        var renamed = CriticalHarness.Run(new WalkableGenerator(), 7, Chunk, "walkable", "{}", renamedChain);

        Assert.Equal(named.Hash, renamed.Hash);
    }

    [Fact]
    public void TheTangentTableIsMonotonicWithTan45AtOne()
    {
        Assert.Equal(61, WalkableRules.TangentMicros.Count);
        Assert.Equal(0, WalkableRules.TangentMicros[0]);
        Assert.Equal(WalkableRules.TangentScale, WalkableRules.TangentMicros[45]);
        Assert.Equal(1732051, WalkableRules.TangentMicros[60]);
        for (var degree = 1; degree <= 60; degree++)
        {
            Assert.True(WalkableRules.TangentMicros[degree] > WalkableRules.TangentMicros[degree - 1]);
        }
    }

    [Fact]
    public void TheValidatorRejectsAGridOfTheWrongSize()
    {
        var problems = CriticalOutputValidator.Problems(new WalkableData { CellSizeMm = 500, Width = 4, Depth = 4, Cells = new byte[15] });

        Assert.Contains(problems, problem => problem.Contains("width · depth is 16", StringComparison.Ordinal));
    }

    [Fact]
    public void RoomCriticalWorldAnswersTryGetWalkable()
    {
        var cells = new byte[128 * 128];
        cells[(2 * 128) + 1] = 1;
        var payload = CriticalPayload.From(new WalkableData { CellSizeMm = 500, Width = 128, Depth = 128, Cells = cells });
        var result = new CriticalChunkResult(Chunk, "yard", [new CriticalStepResult("walkable", "walkable", 1, 7, payload, false)], 0, TimeSpan.Zero);
        var world = new RoomCriticalWorld(1, Chunk, result);
        var originX = -64.0;
        var originZ = 3 * 64.0;

        Assert.True(world.TryGetWalkable(originX + 0.75, originZ + 1.25, out var onCell));
        Assert.True(onCell);
        Assert.True(world.TryGetWalkable(originX + 0.25, originZ + 1.25, out var blocked));
        Assert.False(blocked);
        Assert.False(world.TryGetWalkable(originX - 0.1, originZ, out _));
        Assert.False(world.TryGetWalkable(double.NaN, originZ, out _));
        Assert.False(EmptyCriticalWorld.Instance.TryGetWalkable(0, 0, out var none));
        Assert.False(none);
    }

    private static WalkableData Walkable(string parameters, params (string StepId, CriticalPayload Payload)[] earlier) =>
        CriticalHarness.Run(new WalkableGenerator(), 1, Chunk, "walkable", parameters, Earlier(earlier)).As<WalkableData>();

    private static Dictionary<string, CriticalPayload> Chain(uint seed, string terrainId, string layoutId, string placementsId)
    {
        var layout = CriticalHarness.Run(new LayoutGenerator(), seed, Chunk, layoutId);
        var terrain = CriticalHarness.Run(new TerrainGenerator(), seed, Chunk, terrainId, $$"""{ "amplitude": 6, "flatten": "{{layoutId}}" }""", Earlier((layoutId, layout)));
        var placements = CriticalHarness.Run(
            new PlacementsGenerator(), seed, Chunk, placementsId,
            $$"""{ "ground": "{{terrainId}}", "layout": "{{layoutId}}", "objects": [ { "type": "rock", "count": 12, "proxy": { "kind": "sphere", "radius": 0.6 }, "spacing": 2 } ] }""",
            Earlier((terrainId, terrain), (layoutId, layout)));
        return Earlier((terrainId, terrain), (layoutId, layout), (placementsId, placements));
    }

    /// <summary>A two-sample terrain rising linearly from 0 at x = 0 to <paramref name="riseMm"/> at x = 64 m.</summary>
    private static CriticalPayload Ramp(int riseMm)
    {
        var heights = new byte[8];
        BinaryPrimitives.WriteUInt16LittleEndian(heights.AsSpan(2), (ushort)riseMm);
        BinaryPrimitives.WriteUInt16LittleEndian(heights.AsSpan(6), (ushort)riseMm);
        return CriticalPayload.From(new TerrainData { Samples = 2, BaseMm = 0, StepMm = 1, Heights = heights, Materials = new byte[4], MaterialNames = ["grass"] });
    }

    private static CriticalPayload Placements(params GameplayObject[] objects) => CriticalPayload.From(new PlacementData { Objects = objects });

    private static GameplayObject Object(uint id, int xMm, int yMm, int zMm, ProxyShape proxy) => new()
    {
        Id = id,
        Type = "thing",
        Recipe = "",
        XMm = xMm,
        YMm = yMm,
        ZMm = zMm,
        Proxy = proxy,
        Loot = "",
    };

    private static int Count(WalkableData walkable, byte value) => walkable.Cells.Count(cell => cell == value);

    private static Dictionary<string, CriticalPayload> Earlier(params (string StepId, CriticalPayload Payload)[] outputs) =>
        outputs.ToDictionary(output => output.StepId, output => output.Payload, StringComparer.Ordinal);
}

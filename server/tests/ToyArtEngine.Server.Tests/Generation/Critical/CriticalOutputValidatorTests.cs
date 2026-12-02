using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.BuiltIn;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>PROC-24, M12 contract §8.4: payloads are validated before they are cached or sent.</summary>
public sealed class CriticalOutputValidatorTests
{
    [Fact]
    public void BrokenTerrainIsReported()
    {
        var terrain = new TerrainData { Samples = 3, BaseMm = int.MaxValue - 10, StepMm = 1, Heights = new byte[10], Materials = [0, 0, 0, 0, 0, 0, 0, 0, 7], MaterialNames = ["grass"] };

        var problems = CriticalOutputValidator.Problems(terrain);

        Assert.Contains(problems, problem => problem.Contains("heights has 10 bytes", StringComparison.Ordinal));
        Assert.Contains(problems, problem => problem.Contains("within int32", StringComparison.Ordinal));
        Assert.Contains(problems, problem => problem.Contains("material index 7", StringComparison.Ordinal));
    }

    [Fact]
    public void BrokenLayoutIsReported()
    {
        var layout = new LayoutData
        {
            CellMm = 2000,
            Columns = 3,
            Rows = 2,
            Cells = [0, 1, 9, 0, 0],
            Rooms = [new LayoutRoom { Id = 0, X = 2, Z = 0, Width = 2, Depth = 1, Kind = "start" }],
        };

        var problems = CriticalOutputValidator.Problems(layout);

        Assert.Contains(problems, problem => problem.Contains("cells has 5 bytes", StringComparison.Ordinal));
        Assert.Contains(problems, problem => problem.Contains("cell value 9", StringComparison.Ordinal));
        Assert.Contains(problems, problem => problem.Contains("room 0", StringComparison.Ordinal));
    }

    [Fact]
    public void BrokenPlacementsAreReported()
    {
        var layout = new LayoutData { CellMm = 2000, Columns = 2, Rows = 1, OriginXMm = 0, OriginZMm = 0, Cells = [LayoutCells.Wall, LayoutCells.Floor] };
        var placements = new PlacementData
        {
            Objects =
            [
                Object(0, "spawnPoint", 3000, 1000, new ProxyShape { Kind = ProxyKind.Sphere, XMm = 300 }),
                Object(0, "tree", 64500, 1000, new ProxyShape { Kind = ProxyKind.None }),
                Object(2, "rock", 2200, 1000, new ProxyShape { Kind = ProxyKind.Sphere, XMm = 500 }),
                Object(3, "rock", 3000, 1000, new ProxyShape { Kind = ProxyKind.Box, XMm = 65000 }),
            ],
        };

        var problems = CriticalOutputValidator.Problems(placements, layout);

        Assert.Contains(problems, problem => problem.Contains("spawn point 0", StringComparison.Ordinal));
        Assert.Contains(problems, problem => problem.Contains("id 0 is used twice", StringComparison.Ordinal));
        Assert.Contains(problems, problem => problem.Contains("outside the Chunk", StringComparison.Ordinal));
        Assert.Contains(problems, problem => problem.Contains("proxy of object 2 overlaps a wall", StringComparison.Ordinal));
        Assert.Contains(problems, problem => problem.Contains("object 3 has a proxy larger than 64 m", StringComparison.Ordinal));
    }

    [Fact]
    public void ValidateThrowsTae8945ForContentAndSize()
    {
        var payload = CriticalPayload.From(new LayoutData { CellMm = 2000, Columns = 2, Rows = 2, Cells = [0, 0, 0, 0] });

        CriticalOutputValidator.Validate("layout", "layout@1", payload, 65536);
        var error = Assert.Throws<CriticalGenerationException>(() => CriticalOutputValidator.Validate("layout", "layout@1", payload, 4));

        Assert.Equal(ToyArtErrorCodes.InvalidCriticalData, error.Code);
        Assert.Contains("more than the limit of 4", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void TheServiceValidatorChecksPlacementsAgainstTheLayoutTheirParamNames()
    {
        var layout = CriticalPayload.From(new LayoutData { CellMm = 2000, Columns = 2, Rows = 1, Cells = [LayoutCells.Wall, LayoutCells.Floor] });
        var placements = CriticalPayload.From(new PlacementData
        {
            Objects = [Object(0, "rock", 2200, 1000, new ProxyShape { Kind = ProxyKind.Sphere, XMm = 500 })],
        });
        var generator = new PlacementsGenerator();
        var earlier = new Dictionary<string, CriticalPayload>(StringComparer.Ordinal) { ["rooms"] = layout };
        var validator = new BuiltInOutputValidator();

        var withLayout = validator.Validate(Context(CriticalHarness.Params(generator, """{ "layout": "rooms" }"""), earlier), placements);
        var withoutLayout = validator.Validate(Context(CriticalHarness.Params(generator), earlier), placements);

        Assert.Contains(withLayout, problem => problem.Contains("proxy of object 0 overlaps a wall", StringComparison.Ordinal));
        Assert.Empty(withoutLayout);
    }

    [Fact]
    public void AGameGeneratorsIntegerLayoutParamIsNoLayoutStepId()
    {
        var placements = CriticalPayload.From(new PlacementData { Objects = [Object(0, "rock", 2200, 1000, new ProxyShape { Kind = ProxyKind.None })] });
        var generator = new LayoutPresetGenerator();

        var problems = new BuiltInOutputValidator().Validate(Context(CriticalHarness.Params(generator, """{ "layout": 3 }"""), new(StringComparer.Ordinal)), placements);

        Assert.Empty(problems);
    }

    private sealed class LayoutPresetGenerator() : FakeGenerator("boulders")
    {
        public override IReadOnlyList<CriticalParamSpec> Params { get; } =
            [new("layout", CriticalParamKind.Integer, "Layout preset index.", JsonValueText.Of(0), Min: 0, Max: 9)];
    }

    private static CriticalGenerationContext Context(Server.Generation.Critical.CriticalParams parameters, Dictionary<string, CriticalPayload> earlier) =>
        new(new Server.World.ChunkKey(0, 0), 1, 2, "placements", parameters, earlier, CancellationToken.None);

    private static GameplayObject Object(uint id, string type, int xMm, int zMm, ProxyShape proxy) =>
        new() { Id = id, Type = type, XMm = xMm, ZMm = zMm, Proxy = proxy };
}

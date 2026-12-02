using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.BuiltIn;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>PROC-24, PROC-30, M12 contract §8.3: <c>placements@1</c> spacing, where rules, ground and walls.</summary>
public sealed class PlacementsGeneratorTests
{
    private const string Objects = """
        { "ground": "terrain", "layout": "layout", "spawns": 6, "margin": 2, "objects": [
          { "type": "tree", "recipe": "tree.round-oak", "count": [8, 14], "proxy": { "kind": "capsule", "radius": 0.35, "height": 3 }, "spacing": 2.5, "where": "outside" },
          { "type": "rock", "recipe": "rock.boulder", "count": 6, "proxy": { "kind": "sphere", "radius": 0.6 }, "spacing": 2 },
          { "type": "chest", "count": 3, "proxy": { "kind": "box", "size": [0.8, 0.6, 0.5] }, "spacing": 3, "where": "rooms", "loot": "loot.chest" },
          { "type": "resource.ore", "count": 4, "proxy": { "kind": "none" }, "spacing": 1, "where": "corridors" }
        ] }
        """;

    private static readonly ChunkKey Chunk = new(-1, 3);

    [Theory]
    [InlineData(0u)]
    [InlineData(42u)]
    [InlineData(4294967295u)]
    public void ObjectsKeepTheirSpacingMarginAndWhereRules(uint seed)
    {
        var (placements, layout, _) = Run(seed, Objects);
        var spacing = new Dictionary<string, long> { ["spawnPoint"] = 2000, ["tree"] = 2500, ["rock"] = 2000, ["chest"] = 3000, ["resource.ore"] = 1000 };

        Assert.Equal(Enumerable.Range(0, placements.Objects.Length).Select(id => (uint)id), placements.Objects.Select(item => item.Id));
        for (var i = 0; i < placements.Objects.Length; i++)
        {
            var item = placements.Objects[i];
            Assert.InRange(item.XMm, 2000, 62000);
            Assert.InRange(item.ZMm, 2000, 62000);
            Assert.Equal(0, item.XMm % 10);
            Assert.Equal(0, item.YawMdeg % 15000);
            for (var j = 0; j < i; j++)
            {
                var other = placements.Objects[j];
                var distanceSquared = ((long)(item.XMm - other.XMm) * (item.XMm - other.XMm)) + ((long)(item.ZMm - other.ZMm) * (item.ZMm - other.ZMm));
                Assert.True(distanceSquared >= spacing[item.Type] * spacing[item.Type], $"object {item.Id} is too close to {other.Id}");
            }

            var cell = LayoutCells.At(layout, item.XMm, item.ZMm);
            switch (item.Type)
            {
                case "tree":
                    Assert.Equal(LayoutCells.Empty, cell);
                    break;
                case "chest" or "spawnPoint":
                    Assert.Equal(LayoutCells.Floor, cell);
                    break;
                case "resource.ore":
                    Assert.Contains(cell, new[] { LayoutCells.Corridor, LayoutCells.Door });
                    break;
            }
        }

        Assert.InRange(placements.Objects.Count(item => item.Type == "tree"), 1, 14);
        Assert.Empty(CriticalOutputValidator.Problems(placements, layout));
    }

    [Fact]
    public void SpawnPointsComeFirstWithTheFirstInTheStartRoomAndNoProxy()
    {
        var (placements, layout, _) = Run(42, Objects);
        var start = layout.Rooms.Single(room => room.Kind == "start");
        var spawns = placements.Objects.TakeWhile(item => item.Type == PlacementsGenerator.SpawnPointType).ToList();
        var first = spawns[0];

        Assert.Equal(6, spawns.Count);
        Assert.DoesNotContain(placements.Objects.Skip(6), item => item.Type == PlacementsGenerator.SpawnPointType);
        Assert.All(spawns, spawn => Assert.Equal(ProxyKind.None, spawn.Proxy.Kind));
        Assert.InRange(first.XMm, layout.OriginXMm + (start.X * layout.CellMm), layout.OriginXMm + ((start.X + start.Width) * layout.CellMm));
        Assert.InRange(first.ZMm, layout.OriginZMm + (start.Z * layout.CellMm), layout.OriginZMm + ((start.Z + start.Depth) * layout.CellMm));
    }

    [Fact]
    public void ObjectsStandOnTheTerrainAndProxiesKeepClearOfWalls()
    {
        var (placements, layout, terrain) = Run(7, Objects);
        var heights = PlacementsGenerator.HeightsMm(terrain);

        foreach (var item in placements.Objects)
        {
            Assert.Equal(IntGeometry.SampleHeightMm(heights, terrain.Samples, 64000, item.XMm, item.ZMm), item.YMm);
            Assert.True(PlacementPlacer.IsClearOfWalls(layout, item.XMm, item.ZMm, PlacementKind.Footprint(item.Proxy)), $"object {item.Id} touches a wall");
        }

        var chest = placements.Objects.First(item => item.Type == "chest");
        Assert.Equal((800, 600, 500), (chest.Proxy.XMm, chest.Proxy.YMm, chest.Proxy.ZMm));
        Assert.Equal("loot.chest", chest.Loot);
        Assert.Equal(ProxyKind.Box, chest.Proxy.Kind);
    }

    [Fact]
    public void WithoutGroundObjectsStandOnTheLayoutFloorOrZero()
    {
        var layout = CriticalHarness.Run(new LayoutGenerator(), 3, Chunk, "layout", """{ "floorHeight": 1.5 }""");
        var onFloor = CriticalHarness.Run(new PlacementsGenerator(), 3, Chunk, "placements", """{ "layout": "layout" }""", Earlier(("layout", layout))).As<PlacementData>();
        var plain = CriticalHarness.Run(new PlacementsGenerator(), 3, Chunk, "placements").As<PlacementData>();

        Assert.All(onFloor.Objects, item => Assert.Equal(1500, item.YMm));
        Assert.All(plain.Objects, item => Assert.Equal(0, item.YMm));
        Assert.Equal(4, plain.Objects.Length);
    }

    [Fact]
    public void EveryInvalidObjectKindIsListedInOneTae8944()
    {
        const string Bad = """
            { "objects": [
              { "type": "", "count": -1 },
              { "type": "tree", "count": 2, "proxy": { "kind": "cone" }, "where": "rooms", "colour": "red" },
              { "type": "rock", "count": [5, 2], "proxy": { "kind": "sphere", "radius": 70 } }
            ] }
            """;

        var error = Assert.Throws<CriticalGenerationException>(() => CriticalHarness.Run(new PlacementsGenerator(), 1, Chunk, "placements", Bad));

        Assert.Equal(ToyArtErrorCodes.InvalidLevelRecipe, error.Code);
        foreach (var expected in new[] { "objects[0].type", "objects[0].count", "objects[1].proxy", "needs the layout param", "unknown field \"colour\"", "objects[2].count", "objects[2].proxy.radius" })
        {
            Assert.Contains(expected, error.Message, StringComparison.Ordinal);
        }
    }

    [Fact]
    public void AGroundParamThatNamesNoTerrainStepIsTae8944()
    {
        var error = Assert.Throws<CriticalGenerationException>(() => CriticalHarness.Run(new PlacementsGenerator(), 1, Chunk, "placements", """{ "ground": "terrain" }"""));

        Assert.Equal(ToyArtErrorCodes.InvalidLevelRecipe, error.Code);
        Assert.Contains("not a terrain step", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void TooManyObjectsInTotalAreTae8944()
    {
        var error = Assert.Throws<CriticalGenerationException>(() => CriticalHarness.Run(
            new PlacementsGenerator(), 1, Chunk, "placements", """{ "objects": [ { "type": "tree", "count": [1, 1021] } ] }"""));

        Assert.Contains("at most 1024", error.Message, StringComparison.Ordinal);
    }

    private static (PlacementData Placements, LayoutData Layout, TerrainData Terrain) Run(uint seed, string parameters)
    {
        var terrain = CriticalHarness.Run(new TerrainGenerator(), seed, Chunk, "terrain", """{ "amplitude": 6 }""");
        var layout = CriticalHarness.Run(new LayoutGenerator(), seed, Chunk, "layout");
        var placements = CriticalHarness.Run(new PlacementsGenerator(), seed, Chunk, "placements", parameters, Earlier(("terrain", terrain), ("layout", layout)));
        return (placements.As<PlacementData>(), layout.As<LayoutData>(), terrain.As<TerrainData>());
    }

    private static Dictionary<string, CriticalPayload> Earlier(params (string StepId, CriticalPayload Payload)[] outputs) =>
        outputs.ToDictionary(output => output.StepId, output => output.Payload, StringComparer.Ordinal);
}

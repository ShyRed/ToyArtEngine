using System.Text.Json;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.World;
using ToyArtEngine.Testing;
using ToyGame.Server.Rules;
using Xunit;

namespace ToyGame.Server.Tests;

/// <summary>
/// The garden's Walkable Data: the Critical Generators of the Level Recipe <c>garden.maze</c> run
/// in-process (<see cref="RoomFixture.GenerateAsync"/>) and their <c>walkable@1</c> output must
/// still match <c>client/src/testdata/garden_walkable.json</c>, the map the TS tests walk the
/// gardener on. After changing the Recipe or the Level's seed, regenerate that file from this test's
/// failure message (and move the Level's Entities into the new rooms).
/// </summary>
public sealed class GardenWalkableTests
{
    [Fact]
    public async Task TheClientTestMapMatchesTheGeneratedWalkableData()
    {
        await using var fixture = await RoomFixture.StartAsync(
            new RoomFixtureOptions { ContentRoot = GameContent.Root, Level = "level.garden" },
            engine => engine.AddToyGameRules());
        using var map = JsonDocument.Parse(File.ReadAllText(
            Path.Combine(GameContent.Root, "..", "src", "testdata", "garden_walkable.json")));

        var result = await fixture.GenerateAsync(new ChunkKey(0, 0));
        var walkable = result.Outputs.Single(output => output.Generator == "walkable").Payload.As<WalkableData>();

        var root = map.RootElement;
        var expected = root.GetProperty("rows").EnumerateArray().Select(row => row.GetString()!).ToArray();
        var actual = MetreRows(walkable, root.GetProperty("originX").GetInt32(), root.GetProperty("originZ").GetInt32(), expected.Length);
        Assert.Equal(expected, actual);
    }

    /// <summary>
    /// The 1 m map of the test file: <paramref name="size"/> rows and columns from the origin, a cell
    /// walkable (".") when every cell of <c>walkable@1</c> inside it is.
    /// </summary>
    private static string[] MetreRows(WalkableData walkable, int originX, int originZ, int size)
    {
        var perMetre = 1000 / walkable.CellSizeMm;
        var rows = new string[size];
        for (var z = 0; z < size; z++)
        {
            var row = new char[size];
            for (var x = 0; x < size; x++)
            {
                var open = true;
                for (var dz = 0; dz < perMetre; dz++)
                {
                    for (var dx = 0; dx < perMetre; dx++)
                    {
                        var column = ((originX + x) * perMetre) + dx;
                        var line = ((originZ + z) * perMetre) + dz;
                        open &= walkable.Cells[(line * walkable.Width) + column] != 0;
                    }
                }

                row[x] = open ? '.' : '#';
            }

            rows[z] = new string(row);
        }

        return rows;
    }
}

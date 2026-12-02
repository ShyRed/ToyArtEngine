using System.Text.Json;
using ToyArtEngine.Server.Generation;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation;

/// <summary>
/// PROC-03, exit criterion 1 on the C# side: <see cref="SeedHierarchy"/> reproduces every vector of
/// the shared <c>schemas/fixtures/seed-hierarchy.json</c>, exactly like <c>seed_hierarchy_test.ts</c>.
/// The test project links the fixture to <c>TestData/</c> in the output folder.
/// </summary>
public sealed class SeedHierarchyTests
{
    private static readonly Lazy<JsonDocument> Fixture = new(() =>
        JsonDocument.Parse(File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "TestData", "seed-hierarchy.json"))));

    private static JsonElement.ArrayEnumerator Cases => Fixture.Value.RootElement.GetProperty("cases").EnumerateArray();

    [Fact]
    public void FixtureHasAtLeast24Cases()
    {
        Assert.True(Fixture.Value.RootElement.GetProperty("cases").GetArrayLength() >= 24);
    }

    [Fact]
    public void EveryVectorReproduces()
    {
        foreach (var vector in Cases)
        {
            var chunk = vector.GetProperty("chunk");
            var chunkSeed = SeedHierarchy.ChunkSeed(
                vector.GetProperty("worldSeed").GetUInt32(),
                chunk.GetProperty("x").GetInt32(),
                chunk.GetProperty("z").GetInt32());
            Assert.Equal(vector.GetProperty("chunkSeed").GetUInt32(), chunkSeed);

            var generatorSeed = SeedHierarchy.GeneratorSeed(chunkSeed, vector.GetProperty("generator").GetString()!);
            Assert.Equal(vector.GetProperty("generatorSeed").GetUInt32(), generatorSeed);

            var objectPart = vector.GetProperty("object");
            var objectSeed = objectPart.ValueKind == JsonValueKind.String
                ? SeedHierarchy.ObjectSeed(generatorSeed, objectPart.GetString()!)
                : SeedHierarchy.ObjectSeed(generatorSeed, objectPart.GetInt64());
            Assert.Equal(vector.GetProperty("objectSeed").GetUInt32(), objectSeed);

            var stepSeed = SeedHierarchy.StepSeed(objectSeed, vector.GetProperty("step").GetString()!);
            Assert.Equal(vector.GetProperty("stepSeed").GetUInt32(), stepSeed);

            Assert.Equal(
                vector.GetProperty("paramSeed").GetUInt32(),
                SeedHierarchy.ParamSeed(stepSeed, vector.GetProperty("param").GetString()!));
            Assert.Equal(
                vector.GetProperty("variantSeed").GetUInt32(),
                SeedHierarchy.VariantSeed(
                    stepSeed,
                    vector.GetProperty("recipe").GetString()!,
                    vector.GetProperty("variant").GetInt32()));
        }
    }

    [Fact]
    public void EachLevelIsOneDeriveSeedCall()
    {
        Assert.Equal(SeedDerivation.DeriveSeed(42, "chunk", -3, 5), SeedHierarchy.ChunkSeed(42, -3, 5));
        Assert.Equal(SeedDerivation.DeriveSeed(7, "generator", "plant"), SeedHierarchy.GeneratorSeed(7, "plant"));
        Assert.Equal(SeedDerivation.DeriveSeed(7, "object", 3L), SeedHierarchy.ObjectSeed(7, 3));
        Assert.Equal(SeedDerivation.DeriveSeed(7, "object", "ent-1"), SeedHierarchy.ObjectSeed(7, "ent-1"));
        Assert.Equal(SeedDerivation.DeriveSeed(7, "step", "trees"), SeedHierarchy.StepSeed(7, "trees"));
        Assert.Equal(SeedDerivation.DeriveSeed(7, "param", "height"), SeedHierarchy.ParamSeed(7, "height"));
        Assert.Equal(
            SeedDerivation.DeriveSeed(7, "variant", "tree.round-oak", 2),
            SeedHierarchy.VariantSeed(7, "tree.round-oak", 2));
    }
}

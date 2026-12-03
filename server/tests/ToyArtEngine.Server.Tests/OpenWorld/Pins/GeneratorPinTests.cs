using System.Buffers.Binary;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal.WorldEdits;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Generation.Critical.BuiltIn;
using ToyArtEngine.Server.Generation.Critical.Internal;
using ToyArtEngine.Server.OpenWorld.Internal;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.Tests.Authority;
using ToyArtEngine.Server.Tests.Generation.Critical;
using ToyArtEngine.Server.Tests.Storage;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Pins;

/// <summary>
/// M13 contract §14 (PROC-32, ADR 0090) and exit criterion 4, with a test-only <c>terrain@2</c>
/// (the built-in terrain raised by half a metre): a pinned Open World keeps its <c>@1</c> payload
/// after the Recipe names <c>@2</c>, an upgrade moves a Chunk to <c>@2</c> heights under the same
/// sculpt delta and bumps its revision, a pinned version that is not registered is TAE8955, and the
/// cache janitor keeps the rows of every registered version.
/// </summary>
public sealed class GeneratorPinTests : IDisposable
{
    private const string WorldId = "level.open-world";
    private const string RecipeName = "openworld.sample";
    private const int RaiseMm = 500;
    private static readonly ChunkKey Chunk = new(3, -2);

    private readonly TempDatabase _database = CriticalTestKit.Database();
    private readonly MemoryContent _content = new();

    public GeneratorPinTests() => NameVersion(1);

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    /// <inheritdoc/>
    public void Dispose() => _database.Dispose();

    [Fact]
    public async Task APinnedWorldKeepsItsFirstVersionAfterTheRecipeNamesANewOne()
    {
        await using var service = Service(new TerrainGenerator(), new TerrainV2());
        var pins = Pins();

        var first = await GenerateAsync(service, await pins.ResolveAsync(WorldId, Chunk, RecipeName, Token));
        NameVersion(2);
        var resolved = await pins.ResolveAsync(WorldId, Chunk, RecipeName, Token);
        var later = await GenerateAsync(service, resolved);
        var otherChunk = await GenerateAsync(service, await pins.ResolveAsync(WorldId, new ChunkKey(9, 9), RecipeName, Token), new ChunkKey(9, 9));
        var unpinned = await GenerateAsync(service, null);

        Assert.Equal(1, resolved["terrain"]);
        Assert.Equal((1, 1, 1), (first.Outputs[0].GeneratorVersion, later.Outputs[0].GeneratorVersion, otherChunk.Outputs[0].GeneratorVersion));
        Assert.Equal(first.Outputs[0].Payload.Hash, later.Outputs[0].Payload.Hash);
        Assert.True(later.Outputs[0].FromCache);
        Assert.Equal(2, unpinned.Outputs[0].GeneratorVersion); // A Room on a Level does not pin.
        Assert.Equal(new WorldGeneratorPin("terrain", "terrain", 1), Assert.Single(await new GeneratorPinRepository(_database.Database).ListWorldAsync(WorldId, Token)));
    }

    [Fact]
    public async Task AnUpgradeMovesAChunkToTheNewVersionUnderTheSameSculptDelta()
    {
        await using var service = Service(new TerrainGenerator(), new TerrainV2());
        var pins = Pins();
        var before = await GenerateAsync(service, await pins.ResolveAsync(WorldId, Chunk, RecipeName, Token));
        var sculpt = new EditOperation(Chunk, 1, EditOpKind.Terrain, "", "", null, null, new Dictionary<string, byte[]>())
        {
            Terrain = new TerrainEditDelta { Samples = 65, HeightIndices = [0, 2112], HeightDeltasMm = [1200, -300], Material = "" },
        };
        await new PersistenceCommitter(_database.Database).CommitAsync(new PersistenceBatch(1, WorldId, [], [], [sculpt], [], null), DateTimeOffset.UnixEpoch, Token);
        NameVersion(2);

        var result = await Upgrades(service).UpgradeAsync(WorldId, null, Token);

        Assert.Equal((1, 0), (result.Upgraded, result.Failed));
        Assert.Equal(2, (await new GeneratorPinRepository(_database.Database).GetChunkPinsAsync(WorldId, Chunk, Token))["terrain"].Version);
        var stored = await new DatabaseWorldStore(new EditOpRepository(_database.Database), new WorldEntityRepository(_database.Database), new EditChunkRepository(_database.Database))
            .LoadChunkAsync(WorldId, Chunk, Token);
        Assert.Equal(2u, stored.Revision);
        var resolved = await pins.ResolveAsync(WorldId, Chunk, RecipeName, Token);
        Assert.Equal(2, resolved["terrain"]);
        var after = await GenerateAsync(service, resolved);
        Assert.True(after.Outputs[0].FromCache); // The upgrade regenerated it through @2.

        var oldHeights = Heights(before);
        var newHeights = Heights(after);
        var sum = TerrainEditSums.Sum(stored.Ops)!;
        Assert.All(Enumerable.Range(0, oldHeights.Length), index => Assert.Equal(oldHeights[index] + RaiseMm, newHeights[index]));
        Assert.Equal(oldHeights[2112] + RaiseMm - 300, newHeights[2112] + sum.HeightDeltasMm[2112]);
        Assert.Equal(oldHeights[0] + RaiseMm + 1200, newHeights[0] + sum.HeightDeltasMm[0]);
    }

    [Fact]
    public async Task AChunkPinStopsApplyingOnceItsStepNamesAnotherGenerator()
    {
        await using var service = Service(new TerrainGenerator(), new TerrainV2());
        var pins = Pins();
        await GenerateAsync(service, await pins.ResolveAsync(WorldId, Chunk, RecipeName, Token));
        NameVersion(2);
        Assert.Equal(1, (await Upgrades(service).UpgradeAsync(WorldId, [Chunk], Token)).Upgraded);
        Assert.Equal(new WorldGeneratorPin("terrain", "terrain", 2), (await new GeneratorPinRepository(_database.Database).GetChunkPinsAsync(WorldId, Chunk, Token))["terrain"]);

        _content.Set("recipe.openworld-sample", CriticalTestKit.Recipe(RecipeName, CriticalTestKit.Step("terrain", "terrain-alt", 1)), "alt");
        var resolved = await pins.ResolveAsync(WorldId, Chunk, RecipeName, Token);

        Assert.Equal(1, resolved["terrain"]); // The step's own version: the pin of "terrain" does not apply to "terrain-alt".
    }

    [Fact]
    public async Task AFailedRevisionBumpLeavesNoNewChunkPins()
    {
        var repository = new GeneratorPinRepository(_database.Database);
        _database.Execute("DROP TABLE edit_chunks;"); // The bump fails inside the transaction.

        await Assert.ThrowsAnyAsync<Exception>(() => repository.UpgradeChunkAsync(WorldId, Chunk, [new WorldGeneratorPin("terrain", "terrain", 2)], DateTimeOffset.UnixEpoch, Token));

        Assert.Empty(await repository.GetChunkPinsAsync(WorldId, Chunk, Token));
    }

    [Fact]
    public async Task UpgradingAnUnknownWorldIsTae8950AndAFailingChunkIsCollected()
    {
        await using var service = Service(new TerrainGenerator());
        NameVersion(2);

        var unknown = await Assert.ThrowsAsync<ToyArtException>(() => Upgrades(service).UpgradeAsync("level.plain", null, Token));
        var result = await Upgrades(service).UpgradeAsync(WorldId, [Chunk], Token);

        Assert.Equal(ToyArtErrorCodes.NotOpenWorld, unknown.Code);
        Assert.Equal((0, 1), (result.Upgraded, result.Failed));
        Assert.Contains(ToyArtErrorCodes.ChunkUpgradeFailed, Assert.Single(result.Errors), StringComparison.Ordinal);
        Assert.Empty(await new GeneratorPinRepository(_database.Database).GetChunkPinsAsync(WorldId, Chunk, Token)); // Nothing pinned on failure.
    }

    [Fact]
    public async Task APinnedVersionThatIsNotRegisteredIsTae8955WithoutAFallback()
    {
        await using var service = Service(new TerrainV2());

        var error = await Assert.ThrowsAsync<CriticalGenerationException>(() => GenerateAsync(service, new Dictionary<string, int> { ["terrain"] = 1 }));

        Assert.Equal(ToyArtErrorCodes.PinnedGeneratorVersionMissing, error.Code);
        Assert.Contains("terrain@1", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task TheJanitorKeepsTheRowsOfEveryRegisteredVersion()
    {
        var repository = new CriticalDataRepository(_database.Database);
        foreach (var version in new[] { 1, 2, 3 })
        {
            await repository.UpsertAsync(
                new CriticalDataRow(new CriticalDataKey(WorldId, new ChunkKey(version, 0), RecipeName, "terrain"), "terrain", version, 1, "h", 200, [0x90], "p", DateTimeOffset.UnixEpoch),
                Token);
        }

        await using var service = Service(new TerrainGenerator(), new TerrainV2());
        await service.StartAsync(Token);
        await service.JanitorRun;

        Assert.Equal(2, await repository.CountAsync("terrain", Token));
        Assert.Equal([1, 2], await repository.ListVersionsAsync("terrain", Token));
    }

    [Fact]
    public void TheCatalogListsEveryRegisteredVersion()
    {
        var json = CriticalCatalog.ToJson(new CriticalGeneratorRegistry([new TerrainV2(), new TerrainGenerator()]).All);

        var first = json.IndexOf("\"version\": 1", StringComparison.Ordinal);
        var second = json.IndexOf("\"version\": 2", StringComparison.Ordinal);
        Assert.True(first > 0 && second > first, json);
    }

    private static int[] Heights(CriticalChunkResult result)
    {
        var terrain = result.Outputs[0].Payload.As<TerrainData>();
        var heights = new int[terrain.Samples * terrain.Samples];
        for (var index = 0; index < heights.Length; index++)
        {
            heights[index] = terrain.BaseMm + (BinaryPrimitives.ReadUInt16LittleEndian(terrain.Heights.AsSpan(index * 2, 2)) * terrain.StepMm);
        }

        return heights;
    }

    private void NameVersion(int version) =>
        _content.Set("recipe.openworld-sample", CriticalTestKit.Recipe(RecipeName, CriticalTestKit.Step("terrain", "terrain", version)), "v" + version);

    private CriticalGenerationService Service(params ICriticalGenerator[] generators) => CriticalTestKit.Service(_database, _content, generators);

    private GeneratorPins Pins() => new(new GeneratorPinRepository(_database.Database), new CriticalRecipeSource(_content), TimeProvider.System);

    private OpenWorldUpgrades Upgrades(CriticalGenerationService service)
    {
        var levels = new FakeLevels();
        levels.Levels[WorldId] = AuthorityKit.Level(WorldId) with
        {
            Recipe = new LevelRecipe(RecipeName, 13, new Dictionary<string, string>()),
            OpenWorld = new OpenWorldSettings(new StreamingRings(1, 3, 6), null, null),
        };
        return new OpenWorldUpgrades(
            levels,
            service,
            new CriticalRecipeSource(_content),
            new GeneratorPinRepository(_database.Database),
            TimeProvider.System,
            new ServiceCollection().BuildServiceProvider());
    }

    private static Task<CriticalChunkResult> GenerateAsync(CriticalGenerationService service, IReadOnlyDictionary<string, int>? pins, ChunkKey? chunk = null) =>
        service.GetAsync(new CriticalChunkRequest(WorldId, chunk ?? Chunk, RecipeName, 13, new Dictionary<string, string>(), CriticalPriority.Now, pins), Token);

    /// <summary>A test-only <c>terrain@2</c>: <c>terrain@1</c> half a metre higher.</summary>
    private sealed class TerrainV2 : ICriticalGenerator
    {
        private readonly TerrainGenerator _inner = new();

        public string Name => "terrain";

        public int Version => 2;

        public string Doc => "terrain@1 raised by half a metre (tests).";

        public int DataTag => 200;

        public IReadOnlyList<CriticalParamSpec> Params => _inner.Params;

        public CriticalPayload Generate(CriticalGenerationContext context)
        {
            var terrain = _inner.Generate(context).As<TerrainData>();
            return CriticalPayload.From(new TerrainData
            {
                Samples = terrain.Samples,
                BaseMm = terrain.BaseMm + RaiseMm,
                StepMm = terrain.StepMm,
                Heights = terrain.Heights,
                Materials = terrain.Materials,
                MaterialNames = terrain.MaterialNames,
            });
        }
    }
}

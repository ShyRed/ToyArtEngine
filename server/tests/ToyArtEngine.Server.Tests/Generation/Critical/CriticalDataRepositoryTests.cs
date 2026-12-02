using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.Tests.Storage;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>M12 contract §6.1, §6.3 and QA-09 for migration 0003: the cache table and its repository.</summary>
public sealed class CriticalDataRepositoryTests
{
    [Fact]
    public async Task TheRowsOfAfter0003StayReadableThroughTheRepository()
    {
        var cancellation = TestContext.Current.CancellationToken;
        using var temp = new TempDatabase();
        temp.Execute(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "Database", "after-0003.sql")));
        temp.Runner().Run();
        var repository = new CriticalDataRepository(temp.Database);

        var terrain = await repository.TryGetAsync(new CriticalDataKey("level.yard", new ChunkKey(0, 0), "yard.sample", "terrain"), cancellation);
        var layout = await repository.TryGetAsync(new CriticalDataKey("", new ChunkKey(-1, 3), "yard.sample", "layout"), cancellation);

        Assert.NotNull(terrain);
        Assert.Equal(("terrain", 1, uint.MaxValue, 200), (terrain.Generator, terrain.GeneratorVersion, terrain.Seed, terrain.DataTag));
        Assert.Equal(new byte[] { 0x93, 1, 2, 3 }, terrain.Payload);
        Assert.Equal(new DateTimeOffset(2026, 12, 2, 9, 0, 0, TimeSpan.Zero), terrain.CreatedAt);
        Assert.NotNull(layout);
        Assert.Equal(42u, layout.Seed);
        Assert.Equal(2, await repository.CountAsync(null, cancellation));
    }

    [Fact]
    public async Task UpsertReplacesTheRowOfItsKeyAndStaleVersionsAreDeletedPerGenerator()
    {
        var cancellation = TestContext.Current.CancellationToken;
        using var temp = new TempDatabase();
        temp.Runner().Run();
        var repository = new CriticalDataRepository(temp.Database);
        var key = new CriticalDataKey("w", new ChunkKey(1, -2), "a.b", "s");

        await repository.UpsertAsync(Row(key, "ground", 1, "first"), cancellation);
        await repository.UpsertAsync(Row(key, "ground", 1, "second"), cancellation);
        await repository.UpsertAsync(Row(key with { StepId = "t" }, "ground", 2, "x"), cancellation);
        await repository.UpsertAsync(Row(key with { StepId = "u" }, "props", 1, "y"), cancellation);

        Assert.Equal("second", (await repository.TryGetAsync(key, cancellation))!.InputHash);
        Assert.Null(await repository.TryGetAsync(key with { Recipe = "a.c" }, cancellation));
        Assert.Equal(3, await repository.CountAsync(null, cancellation));
        Assert.Equal(1, await repository.DeleteStaleVersionsAsync("ground", 2, cancellation));
        Assert.Equal(0, await repository.DeleteStaleVersionsAsync("ground", 2, cancellation));
        Assert.Equal(1, await repository.CountAsync("ground", cancellation));
        Assert.Equal(1, await repository.CountAsync("props", cancellation));
    }

    private static CriticalDataRow Row(CriticalDataKey key, string generator, int version, string inputHash) =>
        new(key, generator, version, 7, inputHash, 10950, [1, 2, 3], "hash", DateTimeOffset.UnixEpoch);
}

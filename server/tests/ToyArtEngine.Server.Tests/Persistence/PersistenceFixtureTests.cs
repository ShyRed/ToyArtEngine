using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.Tests.Storage;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Persistence;

/// <summary>
/// QA-09 for migration 0002 (M06 contract §8.5, M10 contract §10.2): the rows of
/// <c>after-0002.sql</c> stay readable through the persistence repositories after migrating.
/// (<c>DatabaseFixtureTests</c> checks that every fixture migrates to the fresh schema.)
/// </summary>
public sealed class PersistenceFixtureTests
{
    private const string AdaId = "019ad4a0-0000-7000-8000-000000000001";

    [Fact]
    public async Task TheRowsOfAfter0002StayReadableThroughTheRepositories()
    {
        var cancellationToken = TestContext.Current.CancellationToken;
        using var temp = new TempDatabase();
        temp.Execute(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "Database", "after-0002.sql")));
        temp.Runner().Run();

        var entity = Assert.Single(await new WorldEntityRepository(temp.Database).ListAsync("level.playroom", cancellationToken));
        Assert.Equal(("crate-1", "prefab.crate", new Vector3d(1.5, 0.25, 2)), (entity.StableId, entity.Prefab, entity.Position));
        Assert.Equal(new byte[] { 1, 2 }, entity.Components["windUp"]);

        var ops = await new EditOpRepository(temp.Database).ListAsync("level.playroom", cancellationToken);
        Assert.Equal(
            [(new ChunkKey(-1, 2), 1u, EditOpKind.Remove), (new ChunkKey(0, 0), 1u, EditOpKind.Place), (new ChunkKey(0, 0), 2u, EditOpKind.Modify)],
            ops.Select(op => (op.Chunk, op.Seq, op.Kind)));
        Assert.Equal(new Vector3d(3, 0, 4), ops[1].Position);
        Assert.Equal(new byte[] { 1, 2 }, ops[2].Components["windUp"]);

        var save = await new PlayerSaveRepository(temp.Database).GetAsync(AdaId, "level.playroom", cancellationToken);
        Assert.NotNull(save);
        Assert.Equal(new Vector3d(-0.5, 0, 4), save.Position);
        Assert.Equal([new InventorySlotState("marble", 3), InventorySlotState.Empty], save.Inventory);
        Assert.Equal(new byte[] { 1 }, save.Data["quest"]);
    }
}

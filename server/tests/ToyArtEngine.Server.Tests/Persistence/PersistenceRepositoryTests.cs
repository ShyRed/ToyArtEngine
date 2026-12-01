using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.Tests.Storage;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Persistence;

/// <summary>
/// M10 contract §10.2: the persistence repositories write through one transaction and read back what
/// they wrote (Chunk-local positions, blobs, op order), and the database stores wrap them.
/// </summary>
public sealed class PersistenceRepositoryTests
{
    private const string AccountId = "019ad4a0-0000-7000-8000-0000000000f1";
    private static readonly DateTimeOffset Now = new(2026, 12, 1, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task EntityStatesRoundTripAndTheLastWriteWins()
    {
        using var temp = Migrated();
        var entity = new PersistedEntity("crate-1", "prefab.crate", new ChunkKey(-1, 2), new Vector3d(-0.5, 1.25, 130), new QuaternionD(0, 0.6, 0, 0.8), new Dictionary<string, byte[]> { ["windUp"] = [9] });
        await CommitAsync(temp, Batch(entities: [entity]));
        await CommitAsync(temp, Batch(entities: [entity with { Position = new Vector3d(-1, 1.25, 131) }]));

        var stored = Assert.Single(await new WorldEntityRepository(temp.Database).ListAsync("level.yard", Token));
        Assert.Equal((-1.0, 1.25, 131.0), (stored.Position.X, stored.Position.Y, stored.Position.Z));
        Assert.Equal(new QuaternionD(0, 0.6, 0, 0.8), stored.Rotation);
        Assert.Equal(new byte[] { 9 }, stored.Components["windUp"]);
        Assert.Equal(["63"], temp.Column("SELECT x FROM world_entities;")); // Chunk-local: -1 - (-64).

        await CommitAsync(temp, Batch(removed: ["crate-1"]));
        Assert.Empty(await new WorldEntityRepository(temp.Database).ListAsync("level.yard", Token));
    }

    [Fact]
    public async Task AnEntityRemovedAndPlacedAgainInOneBatchKeepsItsNewState()
    {
        using var temp = Migrated();
        var entity = new PersistedEntity("crate-1", "prefab.crate", default, new Vector3d(1, 0, 1), QuaternionD.Identity, new Dictionary<string, byte[]>());
        await CommitAsync(temp, Batch(entities: [entity]));

        // Remove("crate-1") then Place(stableId: "crate-1") within one flush interval.
        await CommitAsync(temp, Batch(entities: [entity with { Position = new Vector3d(5, 0, 5) }], removed: ["crate-1"]));

        var stored = Assert.Single(await new WorldEntityRepository(temp.Database).ListAsync("level.yard", Token));
        Assert.Equal(5, stored.Position.X);
    }

    [Fact]
    public async Task EditOpsComeBackInChunkThenSeqOrder()
    {
        using var temp = Migrated();
        EditOperation[] ops =
        [
            Op(new ChunkKey(1, 0), 1, EditOpKind.Place, new Vector3d(70, 0, 3)),
            Op(new ChunkKey(0, 0), 2, EditOpKind.Remove, null),
            Op(new ChunkKey(0, 0), 1, EditOpKind.Modify, null),
            Op(new ChunkKey(-1, 5), 1, EditOpKind.Remove, null),
        ];

        await CommitAsync(temp, Batch(ops: ops));

        var stored = await new EditOpRepository(temp.Database).ListAsync("level.yard", Token);
        Assert.Equal(
            [(new ChunkKey(-1, 5), 1u), (new ChunkKey(0, 0), 1u), (new ChunkKey(0, 0), 2u), (new ChunkKey(1, 0), 1u)],
            stored.Select(op => (op.Chunk, op.Seq)));
        var place = stored[^1];
        Assert.Equal(EditOpKind.Place, place.Kind);
        Assert.Equal(new Vector3d(70, 0, 3), place.Position);
        Assert.Equal(QuaternionD.Identity, place.Rotation);
        Assert.Null(stored[0].Position);
        Assert.Equal(["kitPiece", "modify", "place", "remove", "terrain"], Enum.GetValues<EditOpKind>().Select(EditOpRepository.FormatKind).Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task APlayerSaveRoundTripsAndIsSkippedForARemovedAccount()
    {
        using var temp = Migrated();
        temp.Execute($"INSERT INTO accounts (id, display_name, created_at, last_seen_at) VALUES ('{AccountId}', 'Tess', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');");
        var save = new PlayerSave(
            AccountId, "level.yard", "level.yard", new Vector3d(3, 0.5, -70), QuaternionD.Identity, [new("marble", 3), InventorySlotState.Empty], new Dictionary<string, byte[]> { ["quest"] = [1] });
        var ghost = save with { AccountId = "019ad4a0-0000-7000-8000-0000000000f2" };

        await CommitAsync(temp, Batch(saves: [save, ghost]));

        var store = new DatabasePlayerSaveStore(new PlayerSaveRepository(temp.Database));
        var loaded = await store.LoadAsync(AccountId, "level.yard", Token);
        Assert.NotNull(loaded);
        Assert.Equal(save.Position, loaded.Position);
        Assert.Equal(save.Inventory, loaded.Inventory);
        Assert.Equal(new byte[] { 1 }, loaded.Data["quest"]);
        Assert.Null(await store.LoadAsync(ghost.AccountId, "level.yard", Token));
        Assert.Null(await store.LoadAsync(AccountId, "level.other", Token));
    }

    [Fact]
    public async Task AFailingWriteRollsBackTheWholeBatch()
    {
        using var temp = Migrated();
        var entity = new PersistedEntity("crate-1", "prefab.crate", default, new Vector3d(1, 0, 1), QuaternionD.Identity, new Dictionary<string, byte[]>());
        var broken = Op(default, 1, (EditOpKind)99, null);

        await Assert.ThrowsAnyAsync<Exception>(() => CommitAsync(temp, Batch(entities: [entity], ops: [broken])));

        Assert.Equal(["0"], temp.Column("SELECT COUNT(*) FROM world_entities;"));
    }

    [Fact]
    public async Task TheWorldStoreLoadsOpsAndStatesAndWrapsFailuresAsTae8938()
    {
        using var temp = Migrated();
        await CommitAsync(temp, Batch(
            entities: [new PersistedEntity("crate-1", "prefab.crate", default, new Vector3d(1, 0, 1), QuaternionD.Identity, new Dictionary<string, byte[]>())],
            ops: [Op(default, 1, EditOpKind.Remove, null)]));
        var store = new DatabaseWorldStore(new EditOpRepository(temp.Database), new WorldEntityRepository(temp.Database));

        var world = await store.LoadAsync("level.yard", Token);

        Assert.Equal(("level.yard", 1, 1), (world.WorldId, world.EditOps.Count, world.Entities.Count));
        temp.Execute("DROP TABLE edit_ops;");
        var error = await Assert.ThrowsAsync<ToyArtEngine.Server.Diagnostics.ToyArtException>(() => store.LoadAsync("level.yard", Token));
        Assert.Equal("TAE8938", error.Code);
    }

    private static CancellationToken Token => TestContext.Current.CancellationToken;

    private static TempDatabase Migrated()
    {
        var temp = new TempDatabase();
        temp.Runner().Run();
        return temp;
    }

    private static Task CommitAsync(TempDatabase temp, PersistenceBatch batch) =>
        new PersistenceCommitter(temp.Database).CommitAsync(batch, Now, Token);

    private static PersistenceBatch Batch(
        PersistedEntity[]? entities = null, string[]? removed = null, EditOperation[]? ops = null, PlayerSave[]? saves = null) =>
        new(PersistenceBatch.NextId(), "level.yard", entities ?? [], removed ?? [], ops ?? [], saves ?? [], null);

    private static EditOperation Op(ChunkKey chunk, uint seq, EditOpKind kind, Vector3d? position) =>
        new(chunk, seq, kind, "crate-" + seq, kind == EditOpKind.Place ? "prefab.crate" : "", position, position is null ? null : QuaternionD.Identity, new Dictionary<string, byte[]>());
}

using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Persistence;

/// <summary>
/// M10 contract §10.4 (PROC-27): Edit Layer ops are sequenced per Chunk, applied at once, sent live
/// to members that have the full list, sent in full (split at 4096) on join, and limited per Chunk.
/// </summary>
public sealed class EditLayerTests
{
    [Fact]
    public async Task APlacedEntityGetsAGeneratedStableIdAndGoesLiveToTheMembers()
    {
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(new RecordingWriter()));
        var (room, _, client, _) = await PersistenceTestKit.JoinPlacedAsync(kit);
        client.Clear();

        var stableId = room.EditLayers.Place("prefab.crate", new Vector3d(70, 1, -3), components: new Dictionary<string, byte[]> { ["windUp"] = [0x91, 0x03] });

        Assert.Matches("^e-[a-z2-7]{16}$", stableId);
        var live = Assert.Single(client.Messages.OfType<EditOps>());
        Assert.False(live.Full);
        var op = Assert.Single(live.Ops);
        Assert.Equal((1, -1, 1u, EditOpKind.Place, stableId, "prefab.crate"), (op.ChunkX, op.ChunkZ, op.Seq, op.Kind, op.StableId, op.Prefab));
        Assert.NotNull(op.Transform);
        var (x, y, z) = Quantization.DequantizePosition(op.Transform, kit.Settings.ChunkSizeMeters);
        Assert.Equal((70.0, 1.0, -3.0), (Math.Round(x, 3), Math.Round(y, 3), Math.Round(z, 3)));
        var blob = Assert.Single(op.Components);
        Assert.Equal(room.ComponentNames.IdOf("windUp"), blob.ComponentId);
    }

    [Fact]
    public async Task OpsInOneChunkAreSequencedAndRemoveAndModifyFindPlacedEntities()
    {
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(new RecordingWriter()));
        var (room, _, _, _) = await PersistenceTestKit.JoinPlacedAsync(kit);
        var edits = room.EditLayers;

        var first = edits.Place("prefab.crate", new Vector3d(1, 0, 1), stableId: "crate-a");
        edits.Place("prefab.crate", new Vector3d(2, 0, 2));
        Assert.True(edits.Modify(first, new Dictionary<string, byte[]> { ["windUp"] = [0x01] }));
        Assert.True(edits.Remove(first));
        Assert.False(edits.Remove(first));
        Assert.False(edits.Modify("missing", new Dictionary<string, byte[]>()));

        Assert.Equal([1u, 2u, 3u, 4u], edits.All.Select(op => op.Seq));
        Assert.Equal([EditOpKind.Place, EditOpKind.Place, EditOpKind.Modify, EditOpKind.Remove], edits.All.Select(op => op.Kind));
        Assert.Throws<InvalidOperationException>(() => edits.Place("prefab.crate", new Vector3d(0, 0, 0), stableId: edits.All[1].StableId));
        Assert.Throws<ArgumentException>(() => edits.Place("prefab.crate", new Vector3d(0, 0, 0), stableId: "Not Valid"));
    }

    [Fact]
    public async Task AnEntityMovedToAnotherChunkAndRemovedStaysRemovedAfterAReload()
    {
        await using var kit = new Authority.AuthorityKit();
        kit.Levels.Prefabs["prefab.crate"] = new NetworkedSettings(Delegated: true, Transferable: true, Persist: false);
        var (_, _, room, _) = kit.Join();
        var stableId = room.EditLayers.Place("prefab.crate", new Vector3d(1, 0, 1));
        var crate = room.EntityByStableId(stableId)!;
        var moved = Quantization.QuantizePosition(-10, 0, 1, kit.Kit.Settings.ChunkSizeMeters); // Carried into Chunk (-1, 0).
        moved.Rotation = Quantization.QuantizeRotation(0, 0, 0, 1);
        crate.Transform = TransformState.From(moved);

        Assert.True(room.EditLayers.Remove(stableId));

        Assert.All(room.EditLayers.All, op => Assert.Equal(new ChunkKey(0, 0), op.Chunk)); // One Chunk per Entity: replayed in the order made.
        kit.Worlds.Worlds[Authority.AuthorityKit.Yard] = new GameWorldData(Authority.AuthorityKit.Yard, [.. room.EditLayers.All], []);
        var (other, otherClient) = kit.Kit.Connect();
        Assert.Null(kit.Kit.Manager.Create(other, otherClient, new CreateRoom { RequestId = 1, Level = Authority.AuthorityKit.Yard, IsPrivate = true }));
        var reloaded = other.Room!;
        kit.Tick(reloaded);

        Assert.NotSame(room, reloaded);
        Assert.Null(reloaded.EntityByStableId(stableId));
    }

    [Fact]
    public async Task ModifySetsTheBlobsOfANetworkedEntity()
    {
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(new RecordingWriter()));
        var (room, _, _, _) = await PersistenceTestKit.JoinPlacedAsync(kit);
        var entity = Assert.Single(room.Entities.Values);
        entity.StableId = "crate-1";

        Assert.True(room.EditLayers.Modify("crate-1", new Dictionary<string, byte[]> { ["windUp"] = [0x05] }));

        Assert.Equal(new byte[] { 0x05 }, entity.Components[room.ComponentNames.IdOf("windUp")!.Value].Data);
    }

    [Fact]
    public async Task TheChunkLimitRefusesMoreOpsWithTae8940()
    {
        await using var kit = new RoomTestKit(options => options.Persistence.MaxEditOpsPerChunk = 2, PersistenceTestKit.Services(new RecordingWriter()));
        var (room, _, _, _) = await PersistenceTestKit.JoinPlacedAsync(kit);
        room.EditLayers.Place("prefab.crate", new Vector3d(1, 0, 1));
        room.EditLayers.Place("prefab.crate", new Vector3d(2, 0, 2));

        var error = Assert.Throws<ToyArtException>(() => room.EditLayers.Place("prefab.crate", new Vector3d(3, 0, 3)));

        Assert.Equal("TAE8940", error.Code);
        room.EditLayers.Place("prefab.crate", new Vector3d(65, 0, 3)); // Another Chunk still has room.
        Assert.Contains(kit.Logs.Lines, line => line.Message.Contains("TAE8940", StringComparison.Ordinal));
    }

    [Fact]
    public async Task AJoiningMemberGetsTheFullListSplitInto4096OpMessages()
    {
        var ops = Enumerable.Range(1, 4097)
            .Select(seq => new EditOperation(new ChunkKey(0, 0), (uint)seq, EditOpKind.Remove, "lamp-" + seq, "", null, null, new Dictionary<string, byte[]>()))
            .ToList();
        var world = new GameWorldData("level.test", ops, []);
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(new RecordingWriter(), new FixedWorldStore(world)));
        var (room, _, _, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);
        var (late, lateClient) = kit.Connect();

        Assert.Null(kit.Manager.QuickJoin(late, lateClient, new QuickJoin { RequestId = 1, Level = "level.test" }));
        room.Tick(nowMs + 50);

        var messages = lateClient.Messages.OfType<EditOps>().ToList();
        Assert.Equal(2, messages.Count);
        Assert.Equal((true, 4096), (messages[0].Full, messages[0].Ops.Length));
        Assert.Equal((false, 1), (messages[1].Full, messages[1].Ops.Length));
        Assert.Equal(4097u, messages[1].Ops[0].Seq);
        Assert.Null(ProtocolValidation.Validate(messages[0]));
    }

    [Fact]
    public async Task AMemberWithoutAConnectionGetsTheFullListWhenItIsBack()
    {
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(new RecordingWriter()));
        var (room, player, client, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);
        Assert.True(player.TryDetach(client, nowMs));
        RoomManager.OnDisconnected(player, client);
        room.Tick(nowMs + 50);
        room.EditLayers.Place("prefab.crate", new Vector3d(1, 0, 1));

        var back = new FakeRoomClient();
        Assert.True(player.TryAttach(back, out _));
        RoomManager.OnResumed(player, back);
        room.Tick(nowMs + 100);

        var full = Assert.Single(back.Messages.OfType<EditOps>());
        Assert.True(full.Full);
        Assert.Single(full.Ops);
    }

    [Fact]
    public async Task NewOpsGoToTheWriterWithTheNextFlush()
    {
        var writer = new RecordingWriter { AutoComplete = true };
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(writer));
        var (room, _, _, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);
        var stableId = room.EditLayers.Place("prefab.crate", new Vector3d(1, 0, 1));
        room.EditLayers.Remove(stableId);

        room.Tick(nowMs + kit.Settings.FlushIntervalMs + 100);

        var batch = Assert.Single(writer.Batches);
        Assert.Equal([EditOpKind.Place, EditOpKind.Remove], batch.EditOps.Select(op => op.Kind));
        Assert.Equal([stableId], batch.RemovedEntities);
    }
}

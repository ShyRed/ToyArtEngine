using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Persistence;

/// <summary>
/// M10 contract §10.3, §10.5, §10.6: a Room loads its Game World off its thread, flushes dirty
/// records every <c>FlushInterval</c>, saves a leaving Player at once, keeps records dirty until the
/// writer confirms them, and writes nothing for a World that failed to load or with <c>Scope = None</c>.
/// </summary>
public sealed class RoomPersistenceTests
{
    private const long FlushMs = 10_000;

    [Fact]
    public async Task AMovedPlayerIsSavedAtTheFlushIntervalAndNotAgainWhileUnchanged()
    {
        var writer = new RecordingWriter { AutoComplete = true };
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(writer));
        var (room, player, _, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit, x: 3, z: 4);

        room.Tick(nowMs + FlushMs + 100);
        var save = Assert.Single(Assert.Single(writer.Batches).Saves);
        Assert.Equal(player.AccountId, save.AccountId);
        Assert.Equal("level.test", save.WorldId);
        Assert.Equal("level.test", save.Level);
        Assert.Equal(3, save.Position.X, 3);
        Assert.Equal(4, save.Position.Z, 3);
        Assert.Equal("level.test", room.WorldId);

        room.Tick(nowMs + (2 * FlushMs) + 200);
        Assert.Single(writer.Batches);
    }

    [Fact]
    public async Task ALeavingPlayerIsSavedAtOnce()
    {
        var writer = new RecordingWriter { AutoComplete = true };
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(writer));
        var (room, player, _, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);
        var (other, otherClient) = kit.Connect();
        Assert.Null(kit.Manager.QuickJoin(other, otherClient, new QuickJoin { RequestId = 1, Level = "level.test" }));
        room.Tick(nowMs + 50);

        Assert.Null(kit.Manager.Leave(player, new LeaveRoom { RequestId = 2 }));
        room.Tick(nowMs + 100);

        Assert.Equal(player.AccountId, Assert.Single(Assert.Single(writer.Batches).Saves).AccountId);
    }

    [Fact]
    public async Task AnEmptiedRoomFlushesItsDirtyRecords()
    {
        var writer = new RecordingWriter { AutoComplete = true };
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(writer));
        var (room, player, client, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);
        room.EditLayers.Place("prefab.crate", new Vector3d(1, 0, 1));

        Assert.True(player.TryDetach(client, nowMs));
        RoomManager.OnDisconnected(player, client);
        room.Tick(nowMs + 50);
        room.Tick(nowMs + 50 + kit.Settings.ResumeGraceMs);
        room.Tick(nowMs + 100 + kit.Settings.ResumeGraceMs);

        Assert.Empty(room.Members);
        Assert.Single(writer.Batches.SelectMany(batch => batch.Saves));
        Assert.Single(writer.Batches.SelectMany(batch => batch.EditOps));
    }

    [Fact]
    public async Task PlayerDataChangesMakeTheSaveDirtyAndTravelWithIt()
    {
        var writer = new RecordingWriter { AutoComplete = true };
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(writer));
        var (room, _, _, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);
        room.Tick(nowMs + FlushMs + 100);
        var member = Assert.Single(room.Members.Values);

        member.PlayerData.Set("quest", PayloadCodecs.Int32, 7);
        room.Tick(nowMs + (2 * FlushMs) + 200);

        Assert.Equal(2, writer.Batches.Count);
        var data = Assert.Single(writer.Batches[1].Saves).Data;
        Assert.Equal(7, PayloadCodecs.Int32.Decode(data["quest"]));
    }

    [Fact]
    public async Task AFailedBatchLeavesItsRecordsDirtyForTheNextFlush()
    {
        var writer = new RecordingWriter();
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(writer));
        var (room, _, _, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);
        room.EditLayers.Place("prefab.crate", new Vector3d(1, 0, 1));
        room.Tick(nowMs + FlushMs + 100);
        var first = Assert.Single(writer.Batches);
        Assert.Single(first.EditOps);

        RecordingWriter.Complete(first, succeeded: false);
        room.Tick(nowMs + FlushMs + 150); // Applies PersistenceCommittedCommand.
        room.Tick(nowMs + (2 * FlushMs) + 200);

        Assert.Equal(2, writer.Batches.Count);
        Assert.Single(writer.Batches[1].EditOps);
        Assert.Single(writer.Batches[1].Saves);
    }

    [Fact]
    public async Task ACommittedBatchIsNotWrittenAgain()
    {
        var writer = new RecordingWriter();
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(writer));
        var (room, _, _, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);
        room.EditLayers.Place("prefab.crate", new Vector3d(1, 0, 1));
        room.Tick(nowMs + FlushMs + 100);

        RecordingWriter.Complete(Assert.Single(writer.Batches), succeeded: true);
        room.Tick(nowMs + FlushMs + 150);
        room.Tick(nowMs + (2 * FlushMs) + 200);

        Assert.Single(writer.Batches);
    }

    [Fact]
    public async Task ARefusedBatchIsRetriedAtTheNextFlush()
    {
        var writer = new RecordingWriter { Accept = false };
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(writer));
        var (room, _, _, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);
        room.Tick(nowMs + FlushMs + 100);
        Assert.Empty(writer.Batches);

        writer.Accept = true;
        room.Tick(nowMs + (2 * FlushMs) + 200);

        Assert.Single(Assert.Single(writer.Batches).Saves);
    }

    [Fact]
    public async Task SaveNowCompletesAfterTheWriterCommitted()
    {
        var writer = new RecordingWriter();
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(writer));
        var (room, _, _, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);
        room.Tick(nowMs + FlushMs + 100);
        RecordingWriter.Complete(writer.Batches[0], succeeded: true);
        room.Tick(nowMs + FlushMs + 150);

        var saved = room.SaveNowAsync(Assert.Single(room.Members.Values));
        var batch = writer.Batches[^1];
        Assert.Single(batch.Saves); // Saved even though nothing changed since the last flush.
        Assert.False(saved.IsCompleted);
        RecordingWriter.Complete(batch, succeeded: true);
        room.Tick(nowMs + FlushMs + 200);

        Assert.True(await saved.WaitAsync(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task AWorldThatFailsToLoadRunsWithoutWritingAnything()
    {
        var writer = new RecordingWriter { AutoComplete = true };
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(writer, new FixedWorldStore(null, fail: true)));
        var (room, player, _, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);

        room.EditLayers.Place("prefab.crate", new Vector3d(1, 0, 1));
        room.Tick(nowMs + FlushMs + 100);
        Assert.False(await room.SaveNowAsync(Assert.Single(room.Members.Values)));
        kit.Manager.Leave(player, new LeaveRoom { RequestId = 2 });
        room.Tick(nowMs + FlushMs + 150);

        Assert.Empty(writer.Batches);
        Assert.False(room.PersistenceWritable);
        Assert.Contains(kit.Logs.Lines, line => line.Message.Contains("TAE8938", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ScopeNoneWritesNothingAndHasNoWorldId()
    {
        var writer = new RecordingWriter { AutoComplete = true };
        var store = new FixedWorldStore(null);
        await using var kit = new RoomTestKit(options => options.Persistence.Scope = "None", PersistenceTestKit.Services(writer, store));
        var (room, player, client, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);

        room.Tick(nowMs + FlushMs + 100);
        kit.Manager.Leave(player, new LeaveRoom { RequestId = 2 });
        room.Tick(nowMs + FlushMs + 150);

        Assert.Empty(writer.Batches);
        Assert.Equal(0, store.Loads);
        Assert.Equal("", room.WorldId);
        Assert.Equal("", client.Messages.OfType<EditOps>().First().WorldId);
    }

    [Fact]
    public async Task ALoadedWorldAppliesPersistedStatesAndSendsItsOpsInFull()
    {
        var op = new EditOperation(new ChunkKey(0, 0), 1, EditOpKind.Place, "e-aaaaaaaaaaaaaaaa", "prefab.crate", new Vector3d(3, 0, 4), QuaternionD.Identity, new Dictionary<string, byte[]>());
        var world = new GameWorldData("level.test", [op], []);
        var writer = new RecordingWriter { AutoComplete = true };
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(writer, new FixedWorldStore(world)));
        var (room, _, client, _) = await PersistenceTestKit.JoinPlacedAsync(kit);

        var full = Assert.Single(client.Messages.OfType<EditOps>());
        Assert.True(full.Full);
        Assert.Equal("level.test", full.WorldId);
        var wire = Assert.Single(full.Ops);
        Assert.Equal((1u, EditOpKind.Place, "e-aaaaaaaaaaaaaaaa", "prefab.crate"), (wire.Seq, wire.Kind, wire.StableId, wire.Prefab));
        Assert.Equal(op, Assert.Single(room.EditLayers.All));
    }

    [Fact]
    public async Task APlayerSaveTheRoomLoadsComesBackOnItsThread()
    {
        var stored = new PlayerSave("x", "level.test", "level.test", new Vector3d(1, 0, 1), QuaternionD.Identity, [new("marble", 2)], new Dictionary<string, byte[]> { ["quest"] = PayloadCodecs.Int32.Encode(9) });
        var saves = new FixedSaveStore(stored);
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(new RecordingWriter(), saves: saves));
        var (room, _, _, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);
        var member = Assert.Single(room.Members.Values);

        room.LoadPlayerSave(member);
        Assert.True(member.SaveLoading);
        var deadline = DateTime.UtcNow.AddSeconds(5);
        while (member.SaveLoading && DateTime.UtcNow < deadline)
        {
            nowMs += 50;
            room.Tick(nowMs);
            await Task.Delay(5, TestContext.Current.CancellationToken);
        }

        Assert.False(member.SaveLoading);
        Assert.Equal([new InventorySlotState("marble", 2)], member.SavedInventory);
        Assert.True(member.PlayerData.TryGet("quest", PayloadCodecs.Int32, out var quest));
        Assert.Equal(9, quest);
    }

    [Fact]
    public async Task APersistedEntityStateIsWrittenWhenItChanged()
    {
        var writer = new RecordingWriter { AutoComplete = true };
        await using var kit = new RoomTestKit(services: PersistenceTestKit.Services(writer));
        var (room, _, _, nowMs) = await PersistenceTestKit.JoinPlacedAsync(kit);
        var crate = Assert.Single(room.Entities.Values);
        crate.StableId = "crate-1";
        crate.Persist = true;
        crate.TransformChangedTick = room.ServerTick;
        crate.Components[1] = new ComponentState([1, 2], room.ServerTick);

        room.Tick(nowMs + FlushMs + 100);

        var batch = Assert.Single(writer.Batches);
        var state = Assert.Single(batch.Entities);
        Assert.Equal("crate-1", state.StableId);
        Assert.Equal(new ChunkKey(0, 0), state.Chunk);
    }
}

/// <summary>Small payload codecs for tests.</summary>
internal static class PayloadCodecs
{
    /// <summary>One int32.</summary>
    public static PayloadCodec<int> Int32 { get; } = new((ref MessagePack.MessagePackReader reader) => reader.ReadInt32(), (ref MessagePack.MessagePackWriter writer, int value) => writer.Write(value));
}

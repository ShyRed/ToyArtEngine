using System.Buffers;
using MessagePack;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Tests.Protocol.Generated;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;
using static ToyArtEngine.Server.Tests.Gameplay.GameplayTestKit;

namespace ToyArtEngine.Server.Tests.Gameplay;

/// <summary>
/// M10 contract §8.2: what Rule Handlers see of a Room: Game events to one or every member, Player
/// data, server-visible Components, Stable ID lookups, Rule-Handler ownership and the Room hooks.
/// </summary>
public sealed class RoomAdapterTests
{
    private static readonly CollectMarbleResult Collected = new() { ItemId = "marble", Count = 1, Total = 1 };

    [Fact]
    public async Task SendEventReachesOneOrEveryMember()
    {
        await using var kit = new GameplayTestKit((kit, services) => kit.Handle(services, GameProtocol.CollectMarble, (context, request) =>
        {
            var to = request.StableId == "all" ? null : context.Player;
            context.Room.SendEvent(GameProtocol.MarbleCollected, new MarbleCollectedEvent { PlayerName = context.Player.DisplayName, Total = 4 }, to);
            return Outcomes.Ok(Collected);
        }));
        var (player, client, room) = kit.Join();
        var (other, otherClient) = kit.Rooms.Connect();
        kit.Rooms.QuickJoin(other, otherClient, nowMs: 1100);

        Call(player, client, GameProtocol.CollectMarble, Collect("me"), 1);
        room.Tick(1200);
        Assert.Single(Events(client, GameProtocol.MarbleCollected.Tag));
        Assert.Empty(Events(otherClient, GameProtocol.MarbleCollected.Tag));

        Call(player, client, GameProtocol.CollectMarble, Collect("all"), 2);
        room.Tick(1300);
        var received = Assert.Single(Events(otherClient, GameProtocol.MarbleCollected.Tag));
        Assert.Equal(4, GameProtocol.MarbleCollected.Payload.Decode(received.Payload).Total);
        Assert.Equal(room.ServerTick - 1, received.ServerTick);
    }

    [Fact]
    public async Task PlayerDataStoresValuesWithTheirCodecs()
    {
        await using var kit = new GameplayTestKit((kit, services) => kit.Handle(services, GameProtocol.CollectMarble, (context, request) =>
        {
            var data = context.Player.Data;
            var total = data.TryGet("progress", GameProtocol.TablePointCodec, out var point) ? (int)point.X : 0;
            data.Set("progress", GameProtocol.TablePointCodec, new TablePoint { X = total + 1, Z = 2 });
            return Outcomes.Ok(new CollectMarbleResult { Total = total + 1 });
        }));
        var (player, client, room) = kit.Join();

        Call(player, client, GameProtocol.CollectMarble, Collect(), 1);
        Call(player, client, GameProtocol.CollectMarble, Collect(), 2);
        room.Tick(1100);

        Assert.Equal(2, GameProtocol.CollectMarble.Result.Decode(ResultOf(client, 2)!.Payload).Total);
        var data = room.GameplayOf(player.PlayerId)!.Data;
        Assert.Equal(2, data.Version);
        Assert.Contains("progress", data.Snapshot().Keys);
        Assert.False(data.TryGet("progress", GameProtocol.ItemDefCodec, out _)); // Another codec does not fit.
        Assert.True(data.Remove("progress"));
        Assert.False(data.Remove("progress"));
    }

    [Fact]
    public async Task ServerVisibleComponentsAreReadFromTheStoredBlob()
    {
        WindUpComponentData? read = null;
        await using var kit = new GameplayTestKit((kit, services) => kit.Handle(services, GameProtocol.CollectMarble, (context, request) =>
        {
            Assert.True(context.Room.Entities.TryReadComponent(context.Player.CharacterNetId, GameProtocol.WindUpComponent, out var windUp));
            Assert.False(context.Room.Entities.TryReadComponent(999, GameProtocol.WindUpComponent, out _));
            read = windUp;
            return Outcomes.Ok(Collected);
        }));
        var (player, client) = kit.Rooms.Connect();
        var (room, joined) = kit.Rooms.QuickJoin(player, client, components: "windUp");
        var componentId = joined.ComponentNames.Single(name => name.Name == "windUp").ComponentId;
        RoomTestKit.Post(player, client, 1, kit.Rooms.State(joined.PlayerNetId, 1, 0, 1, components: new ComponentBlob { ComponentId = componentId, Data = WindUpBlob() }));
        room.Tick(1050);

        Call(player, client, GameProtocol.CollectMarble, Collect(), 1);
        room.Tick(1100);

        Assert.True(ResultOf(client, 1)!.Ok);
        Assert.Equal(new WindUpComponentData { Turns = 3, Speed = 1.5f, Locked = true }, read);
    }

    [Fact]
    public async Task RuleHandlersMoveOwnershipAndFindEntitiesByStableId()
    {
        await using var kit = new GameplayTestKit((kit, services) => kit.Handle(services, GameProtocol.CollectMarble, (context, request) =>
        {
            context.Room.Entities.SetOwner(context.Player.CharacterNetId, 0);
            Assert.False(context.Room.Entities.TryGetByStableId("crate-1", out _));
            Assert.Empty(context.Room.Edits.All);
            Assert.False(context.Room.Edits.Remove("crate-1"));
            return Outcomes.Ok(Collected);
        }));
        var (player, client, room) = kit.Join();

        Call(player, client, GameProtocol.CollectMarble, Collect(), 1);
        room.Tick(1100);

        Assert.True(ResultOf(client, 1)!.Ok);
        Assert.Equal(player.PlayerId, room.Entities[player.NetId].OwnerPlayerId); // A Player Character's Owner never moves (§6.1).
    }

    [Fact]
    public async Task RoomHooksRunOnJoinLeaveAndLevelStart()
    {
        var hooks = new RecordingHooks();
        await using var kit = new GameplayTestKit((_, services) => services.AddSingleton<IRoomHooks>(hooks));
        var (player, _, room) = kit.Join();
        var (other, otherClient) = kit.Rooms.Connect();
        kit.Rooms.QuickJoin(other, otherClient, nowMs: 1100);

        room.Post(new ToyArtEngine.Server.Rooms.LeaveCommand(other, 0, Silent: true));
        room.Tick(1200);

        Assert.Equal(["level level.test", $"joined {player.PlayerId}", $"joined {other.PlayerId}", $"left {other.PlayerId}"], hooks.Calls);
    }

    [Fact]
    public async Task ScopedServicesLiveAsLongAsTheRoomEvenWhileItIsEmpty()
    {
        var seen = new List<ScopedHooks>();
        await using var kit = new GameplayTestKit((_, services) => services.AddScoped<IRoomHooks>(_ => new ScopedHooks(seen)));
        var (first, _, room) = kit.Join();
        var (second, secondClient) = kit.Rooms.Connect();
        kit.Rooms.QuickJoin(second, secondClient, nowMs: 1100);

        foreach (var player in new[] { first, second })
        {
            Assert.Null(kit.Rooms.Manager.Leave(player, new LeaveRoom { RequestId = 9 }));
        }

        room.Tick(1200);
        Assert.Empty(room.Members);
        var (third, thirdClient) = kit.Rooms.Connect();
        kit.Rooms.QuickJoin(third, thirdClient, nowMs: 1300);

        Assert.Same(room, third.Room);
        Assert.Equal(3, seen.Count);
        Assert.Single(seen.Distinct());
        Assert.False(seen[0].Disposed);
    }

    private static byte[] WindUpBlob()
    {
        var buffer = new ArrayBufferWriter<byte>();
        var writer = new MessagePackWriter(buffer);
        writer.WriteMapHeader(3);
        writer.Write("turns");
        writer.Write(3);
        writer.Write("speed");
        writer.Write(1.5f);
        writer.Write("locked");
        writer.Write(true);
        writer.Flush();
        return buffer.WrittenSpan.ToArray();
    }

    /// <summary>A scoped Room hook that records which instance saw each join.</summary>
    private sealed class ScopedHooks(List<ScopedHooks> seen) : IRoomHooks, IDisposable
    {
        public bool Disposed { get; private set; }

        public ValueTask OnPlayerJoinedAsync(IGameRoom room, IRoomPlayer player)
        {
            seen.Add(this);
            return ValueTask.CompletedTask;
        }

        public void Dispose() => Disposed = true;
    }

    private sealed class RecordingHooks : IRoomHooks
    {
        public List<string> Calls { get; } = [];

        public ValueTask OnPlayerJoinedAsync(IGameRoom room, IRoomPlayer player)
        {
            Calls.Add($"joined {player.PlayerId}");
            return ValueTask.CompletedTask;
        }

        public ValueTask OnPlayerLeftAsync(IGameRoom room, IRoomPlayer player)
        {
            Calls.Add($"left {player.PlayerId}");
            return ValueTask.CompletedTask;
        }

        public ValueTask OnLevelStartedAsync(IGameRoom room)
        {
            Calls.Add($"level {room.Level}");
            return ValueTask.CompletedTask;
        }
    }
}

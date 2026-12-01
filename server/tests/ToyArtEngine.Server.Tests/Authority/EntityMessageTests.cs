using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Protocol.Generated;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;

namespace ToyArtEngine.Server.Tests.Authority;

/// <summary>
/// M10 contract §6.5 (NET-26, exit criterion 5): an Entity message reaches the Entity's Owner through
/// the server in Room order; a registered handler may drop or consume it; unknown Entities and
/// dormant ones drop it (TAE8931); a message to an Entity the sender owns comes back to the sender.
/// </summary>
public sealed class EntityMessageTests
{
    private static readonly ToyArtEngine.Server.World.LevelInfo Yard = AuthorityKit.Level(entities:
    [
        AuthorityKit.Entity("car", 1, 1, delegated: true, transferable: false),
        AuthorityKit.Entity("gate", 2, 2, delegated: false, transferable: false),
    ]);

    private static void Send(Player player, FakeRoomClient client, uint netId, BumpMessage bump, int tag = 10100) =>
        RoomManager.PostToRoom(player, new EntityMessageCommand(player, client, new EntityMessage
        {
            NetId = netId,
            MessageTag = tag,
            Payload = GameProtocol.Bump.Payload.Encode(bump),
        }));

    private static (AuthorityKit Kit, Room Room, (Player P, FakeRoomClient C) Owner, (Player P, FakeRoomClient C) Other) TwoPlayers(
        BumpHandler? handler = null, Action<ToyArtOptions>? configure = null)
    {
        GameplayRegistry? registry = null;
        IServiceProvider? provider = null;
        if (handler is not null)
        {
            registry = new GameplayRegistry();
            registry.EntityMessages.Add(new EntityMessageRegistration<BumpMessage, BumpHandler>(GameProtocol.Bump));
            provider = new ServiceCollection().AddSingleton(handler).BuildServiceProvider();
        }

        var kit = new AuthorityKit(Yard, configure, registry, provider);
        var (a, clientA, room, _) = kit.Join();
        var (b, clientB, _, _) = kit.Join();
        kit.Place(room, a, clientA, 0, 0); // A gets the car (first placed member).
        kit.Place(room, b, clientB, 3, 0);
        return (kit, room, (a, clientA), (b, clientB));
    }

    [Fact]
    public async Task DamageToAnotherPlayersEntityReachesItsOwnerThroughTheServer()
    {
        var (kit, room, owner, other) = TwoPlayers();
        await using var _ = kit;
        var car = AuthorityKit.NetIdOf(room, "car");
        Assert.Equal(owner.P.PlayerId, room.Entities[car].OwnerPlayerId);

        Send(other.P, other.C, car, new BumpMessage { X = 1, Z = 2 });
        Send(other.P, other.C, car, new BumpMessage { X = 3, Z = 4 });
        kit.Tick(room);

        var deliveries = owner.C.Messages.OfType<EntityMessageDelivery>().ToList();
        Assert.Equal(2, deliveries.Count);
        Assert.All(deliveries, delivery => Assert.Equal((other.P.PlayerId, car, 10100), (delivery.FromPlayerId, delivery.NetId, delivery.MessageTag)));
        Assert.Equal(1f, GameProtocol.Bump.Payload.Decode(deliveries[0].Payload).X);
        Assert.Equal(3f, GameProtocol.Bump.Payload.Decode(deliveries[1].Payload).X); // Room order.
        var snapshotIndex = owner.C.Messages.ToList().FindLastIndex(message => message is Snapshot);
        Assert.True(owner.C.Messages.ToList().FindIndex(message => message is EntityMessageDelivery) < snapshotIndex); // Before this Tick's Snapshot.
        Assert.Empty(other.C.Messages.OfType<EntityMessageDelivery>());
        Assert.Equal(2, kit.Kit.Metrics.Sum("toyart.realtime.entity_messages", "outcome=delivered"));
    }

    [Fact]
    public async Task UnknownAndDormantEntitiesDropTheMessageAndASenderOwnedEntityComesBack()
    {
        var (kit, room, owner, other) = TwoPlayers();
        await using var _ = kit;
        var car = AuthorityKit.NetIdOf(room, "car");

        Send(other.P, other.C, 9999, new BumpMessage());
        Send(other.P, other.C, AuthorityKit.NetIdOf(room, "gate"), new BumpMessage()); // Owner 0.
        Send(owner.P, owner.C, car, new BumpMessage { X = 7 }); // Owns it itself.
        kit.Tick(room);

        var local = Assert.Single(owner.C.Messages.OfType<EntityMessageDelivery>());
        Assert.Equal(owner.P.PlayerId, local.FromPlayerId);
        Assert.Equal(2, kit.Kit.Metrics.Sum("toyart.realtime.entity_messages", "outcome=dropped"));
        Assert.Equal(1, kit.Kit.Metrics.Sum("toyart.realtime.entity_messages", "outcome=local"));
        Assert.Equal(2, kit.Kit.Logs.Lines.Count(line => line.Message.StartsWith("TAE8931", StringComparison.Ordinal)));
    }

    [Fact]
    public async Task AHandlerDropsOrConsumesAndSeesTheSenderAndTarget()
    {
        var handler = new BumpHandler();
        var (kit, room, owner, other) = TwoPlayers(handler);
        await using var _ = kit;
        var car = AuthorityKit.NetIdOf(room, "car");

        handler.Verdict = EntityMessageVerdict.Drop;
        Send(other.P, other.C, car, new BumpMessage { X = 9 });
        kit.Tick(room);
        handler.Verdict = EntityMessageVerdict.Consumed;
        Send(other.P, other.C, car, new BumpMessage { X = 8 });
        kit.Tick(room);
        Assert.Empty(owner.C.Messages.OfType<EntityMessageDelivery>());

        handler.Verdict = EntityMessageVerdict.Deliver;
        Send(other.P, other.C, car, new BumpMessage { X = 2 });
        Send(other.P, other.C, car, new BumpMessage(), tag: 10999); // Not registered: delivered unchanged.
        RoomManager.PostToRoom(other.P, new EntityMessageCommand(other.P, other.C, new EntityMessage { NetId = car, MessageTag = 10100, Payload = [0xc1] }));
        kit.Tick(room);

        Assert.Equal([10100, 10999], owner.C.Messages.OfType<EntityMessageDelivery>().Select(delivery => delivery.MessageTag));
        Assert.Equal(3, handler.Seen.Count);
        Assert.All(handler.Seen, seen => Assert.Equal((other.P.PlayerId, car, "car"), (seen.Sender, seen.Target.NetId, seen.Target.StableId)));
        Assert.Equal(1, kit.Kit.Metrics.Sum("toyart.realtime.entity_messages", "outcome=consumed"));
        Assert.Equal(2, kit.Kit.Metrics.Sum("toyart.realtime.entity_messages", "outcome=dropped")); // The Drop verdict and the malformed payload.
    }

    [Fact]
    public async Task OneSenderGetsABudgetPerTickAndAFullOwnerQueueDropsDeliveries()
    {
        var (kit, room, owner, other) = TwoPlayers();
        await using var _ = kit;
        var car = AuthorityKit.NetIdOf(room, "car");

        for (var i = 0; i < Room.MaxEntityMessagesPerTick + 3; i++)
        {
            Send(other.P, other.C, car, new BumpMessage { X = i });
        }

        kit.Tick(room);
        Assert.Equal(Room.MaxEntityMessagesPerTick, owner.C.Messages.OfType<EntityMessageDelivery>().Count());
        Assert.Equal(3, kit.Kit.Metrics.Sum("toyart.realtime.entity_messages", "outcome=dropped"));

        // The next Tick has a fresh budget, but the Owner's send queue is backed up: nothing more is queued for it.
        owner.C.Pending = Room.EntityMessageQueueLimit;
        Send(other.P, other.C, car, new BumpMessage());
        kit.Tick(room);
        Assert.Equal(Room.MaxEntityMessagesPerTick, owner.C.Messages.OfType<EntityMessageDelivery>().Count());
        Assert.Equal(4, kit.Kit.Metrics.Sum("toyart.realtime.entity_messages", "outcome=dropped"));
        Assert.Contains(kit.Kit.Logs.Lines, line => line.Message.Contains("send queue is full", StringComparison.Ordinal));
    }

    [Fact]
    public async Task PayloadsDecodeWithTheConfiguredMessageDepth()
    {
        var handler = new BumpHandler();
        var (kit, room, _, other) = TwoPlayers(handler, options => options.Realtime.MaxMessageDepth = 0);
        await using var _ = kit;

        Send(other.P, other.C, AuthorityKit.NetIdOf(room, "car"), new BumpMessage { X = 1 });
        kit.Tick(room);

        Assert.Empty(handler.Seen);
        Assert.Contains(kit.Kit.Logs.Lines, line => line.Message.Contains("nesting deeper than 0", StringComparison.Ordinal));
    }

    /// <summary>A Bump handler with a settable verdict that records what it saw.</summary>
    internal sealed class BumpHandler : IEntityMessageHandler<BumpMessage>
    {
        public EntityMessageVerdict Verdict { get; set; } = EntityMessageVerdict.Deliver;

        public List<(int Sender, RoomEntityInfo Target, BumpMessage Message)> Seen { get; } = [];

        public EntityMessageVerdict Handle(EntityMessageContext context, BumpMessage message)
        {
            Seen.Add((context.Sender.PlayerId, context.Target, message));
            Assert.Equal(AuthorityKit.Yard, context.Room.Level);
            return Verdict;
        }
    }
}

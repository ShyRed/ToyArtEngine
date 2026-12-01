using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;

namespace ToyArtEngine.Server.Rooms;

/// <summary>
/// Owner-routed Entity messages (M10 contract §6.5, NET-26): an unknown Net Id is dropped; a
/// registered <see cref="IEntityMessageHandler{T}"/> for the tag decides (Deliver, Drop, Consumed);
/// an unregistered tag is delivered unchanged. Delivery goes to the connected Owner in the Tick the
/// Room applied the message, before the Snapshot; Owner 0 or a dropped Owner drops it (TAE8931).
/// A message to an Entity the sender owns is delivered back to the sender (<c>local</c>). Entity
/// messages are droppable: past <see cref="MaxEntityMessagesPerTick"/> from one sender in one Tick,
/// or while the Owner's send queue holds <see cref="EntityMessageQueueLimit"/> messages, they are
/// dropped (TAE8931), so no member can flood another into a slow-consumer disconnect.
/// </summary>
internal sealed partial class Room
{
    /// <summary>The most Entity messages one member sends in one Tick; later ones in that Tick are dropped.</summary>
    public const int MaxEntityMessagesPerTick = 8;

    /// <summary>Queued messages on the Owner's connection at which a delivery is dropped (a quarter of the 64-message send queue).</summary>
    public const int EntityMessageQueueLimit = 16;

    private Dictionary<int, EntityMessageRegistration>? _messageHandlers;

    /// <summary>A member as Rule Handlers see it (its gameplay view: inventory, data, character).</summary>
    /// <param name="member">The member.</param>
    /// <returns>The view.</returns>
    internal IRoomPlayer PlayerView(RoomMember member) => GameplayFor(member).View;

    /// <summary>The Entity as Rule Handlers see it.</summary>
    /// <param name="entity">A stored Entity.</param>
    /// <returns>The view.</returns>
    internal RoomEntityInfo InfoOf(ServerEntity entity)
    {
        ArgumentNullException.ThrowIfNull(entity);
        var position = PositionOf(entity.NetId) ?? default;
        var rotation = QuaternionD.Identity;
        if (entity.Transform is { } transform)
        {
            var (x, y, z, w) = Quantization.DequantizeRotation(transform.Rotation);
            rotation = new QuaternionD(x, y, z, w);
        }

        return new RoomEntityInfo(entity.NetId, entity.StableId, entity.Prefab, entity.OwnerPlayerId, entity.Transform is not null, position, rotation);
    }

    partial void ApplyEntityMessage(EntityMessageCommand command, long nowMs)
    {
        var message = command.Message;
        var senderId = command.Player.PlayerId;
        if (!_members.TryGetValue(senderId, out var sender) || !ReferenceEquals(command.Player.Room, this))
        {
            DropMessage(message, senderId, "the sender is not in the Room");
            return;
        }

        if (sender.EntityMessagesTick != ServerTick)
        {
            sender.EntityMessagesTick = ServerTick;
            sender.EntityMessagesInTick = 0;
        }

        if (++sender.EntityMessagesInTick > MaxEntityMessagesPerTick)
        {
            DropMessage(message, senderId, $"more than {MaxEntityMessagesPerTick} Entity messages from the sender in one Tick");
            return;
        }

        if (!_entities.TryGetValue(message.NetId, out var target))
        {
            DropMessage(message, senderId, "unknown Net Id");
            return;
        }

        if (HandlerFor(message.MessageTag) is { } handler)
        {
            EntityMessageVerdict verdict;
            try
            {
                var context = new EntityMessageContext(GameRoom, PlayerView(sender), InfoOf(target));
                using (EnterRoomThread())
                {
                    verdict = handler.Handle(GameplayServices, context, message.Payload, _settings.MaxPayloadDepth);
                }
            }
            catch (ProtocolMessageException exception)
            {
                DropMessage(message, senderId, $"the payload does not decode ({exception.Message})");
                return;
            }
            catch (Exception exception) when (exception is not OutOfMemoryException)
            {
                AuthorityLog.EntityMessageHandlerFailed(_logger, exception, ToyArtErrorCodes.EntityMessageDropped, Id, handler.Name, senderId);
                _metrics.RecordEntityMessage("dropped");
                return;
            }

            if (verdict == EntityMessageVerdict.Consumed)
            {
                _metrics.RecordEntityMessage("consumed");
                return;
            }

            if (verdict == EntityMessageVerdict.Drop)
            {
                DropMessage(message, senderId, "refused by its handler");
                return;
            }
        }

        if (target.OwnerPlayerId == 0 || !_members.TryGetValue(target.OwnerPlayerId, out var owner) || owner.Client is not { } client)
        {
            DropMessage(message, senderId, target.OwnerPlayerId == 0 ? "the Entity has no Player Owner" : "its Owner is not connected");
            return;
        }

        if (client.PendingMessages >= EntityMessageQueueLimit)
        {
            DropMessage(message, senderId, "the Owner's send queue is full");
            return;
        }

        client.Send(new EntityMessageDelivery
        {
            ServerTick = ServerTick,
            FromPlayerId = senderId,
            NetId = message.NetId,
            MessageTag = message.MessageTag,
            Payload = message.Payload,
        });
        _metrics.RecordEntityMessage(owner == sender ? "local" : "delivered");
    }

    private EntityMessageRegistration? HandlerFor(int tag)
    {
        if (_messageHandlers is null)
        {
            _messageHandlers = [];
            foreach (var registration in Services.Gameplay.EntityMessages)
            {
                _messageHandlers.TryAdd(registration.Tag, registration); // Duplicates fail startup validation.
            }
        }

        return _messageHandlers.GetValueOrDefault(tag);
    }

    private void DropMessage(EntityMessage message, int senderId, string reason)
    {
        _metrics.RecordEntityMessage("dropped");
        AuthorityLog.EntityMessageDropped(_logger, ToyArtErrorCodes.EntityMessageDropped, Id, message.MessageTag, senderId, message.NetId, reason);
    }
}

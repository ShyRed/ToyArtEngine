using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Testing;

/// <summary>
/// One Player of a <see cref="RoomFixture"/> (M16 contract §19.2): a fake client joined to the Room
/// that records what the Room sends it, moves its Player Character with owned updates and reports
/// its RTT. Created by <see cref="RoomFixture.Join"/>.
/// </summary>
public sealed class FixturePlayer
{
    private readonly RoomFixture _fixture;
    private uint _clientSeq;
    private int _rttMs;

    internal FixturePlayer(RoomFixture fixture, Player player, FixtureClient client, uint characterNetId, int rttMs)
    {
        _fixture = fixture;
        Native = player;
        Client = client;
        CharacterNetId = characterNetId;
        RttMs = rttMs;
    }

    /// <summary>The Player id in the Room.</summary>
    public int PlayerId => Native.PlayerId;

    /// <summary>The Net Id of the Player Character.</summary>
    public uint CharacterNetId { get; }

    /// <summary>The Player as Rule Handlers see it (<c>IRoomPlayer</c>); InvalidOperationException once it left the Room.</summary>
    public IRoomPlayer Player =>
        _fixture.Room.Players.FirstOrDefault(member => member.PlayerId == PlayerId)
        ?? throw new InvalidOperationException($"Player {PlayerId} is no longer in the Room.");

    /// <summary>The RTT the client reports; setting it sends the report, which the Room applies on its next Tick.</summary>
    public int RttMs
    {
        get => _rttMs;
        set
        {
            ArgumentOutOfRangeException.ThrowIfNegative(value);
            _rttMs = value;
            RoomManager.PostToRoom(Native, new PingCommand(Native, value));
        }
    }

    /// <summary>False after <see cref="RoomFixture.Disconnect"/>.</summary>
    public bool Connected { get; internal set; } = true;

    /// <summary>The Net Ids of the Entities this Player owns (its Player Character included), ascending.</summary>
    public IReadOnlyList<uint> Owned =>
        [.. _fixture.NativeRoom.Entities.Values.Where(entity => entity.OwnerPlayerId == PlayerId).Select(entity => entity.NetId).Order()];

    /// <summary>The engine's Player.</summary>
    internal Player Native { get; }

    /// <summary>The fake connection.</summary>
    internal FixtureClient Client { get; }

    /// <summary>Moves the Player Character to a World Position as an owned update the Room accepts, and ticks once.</summary>
    /// <param name="position">The World Position in metres.</param>
    public void MoveTo(Vector3d position)
    {
        PostMove(position);
        _fixture.Tick();
    }

    /// <summary>Every payload of <paramref name="gameEvent"/> this Player received so far, in order.</summary>
    /// <typeparam name="T">The payload type.</typeparam>
    /// <param name="gameEvent">The event's generated descriptor.</param>
    /// <returns>The decoded payloads.</returns>
    public IReadOnlyList<T> Events<T>(GameEventDescriptor<T> gameEvent)
    {
        ArgumentNullException.ThrowIfNull(gameEvent);
        return [.. Client.Messages.OfType<GameEvent>().Where(message => message.EventTag == gameEvent.Tag).Select(message => gameEvent.Payload.Decode(message.Payload))];
    }

    /// <summary>True when this Player owns (simulates) the Entity <paramref name="netId"/>.</summary>
    /// <param name="netId">The Net Id.</param>
    /// <returns>Whether the Room lists this Player as its Owner.</returns>
    public bool Owns(uint netId) =>
        _fixture.NativeRoom.Entities.TryGetValue(netId, out var entity) && entity.OwnerPlayerId == PlayerId;

    /// <summary>Posts an owned update of the Player Character at <paramref name="position"/> (no Tick).</summary>
    internal void PostMove(Vector3d position)
    {
        var transform = Quantization.QuantizePosition(position.X, position.Y, position.Z, _fixture.ChunkSizeMeters);
        transform.Rotation = Quantization.QuantizeRotation(0, 0, 0, 1);
        var state = new OwnedEntityState
        {
            NetId = CharacterNetId,
            Transform = transform,
            Velocity = new NetVector(),
            Level = _fixture.LevelKey,
        };
        RoomManager.PostOwnedUpdate(Native, Client, new OwnedUpdate { ClientSeq = ++_clientSeq, PlayerId = PlayerId, Entities = [state] });
    }
}

using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Testing;

/// <summary>
/// One Player of a <see cref="RoomFixture"/> (M16 contract §19.2): a fake client joined to the Room
/// that records what the Room sends it, moves its Player Character with owned updates and reports
/// its RTT. Created by <see cref="RoomFixture.Join"/>.
/// </summary>
public sealed partial class FixturePlayer
{
    /// <summary>The most Ticks one <see cref="MoveTo"/> walks (about 3.6 km at 20 Hz and the default speed check).</summary>
    private const int MaxMoveSteps = 1000;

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
            Client.PostInbound(() => RoomManager.PostToRoom(Native, new PingCommand(Native, value)));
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

    /// <summary>
    /// Walks the Player Character to a World Position with owned updates the Room accepts: a straight
    /// line in steps the speed check allows, one Tick per step (one Tick for a short move or an
    /// unplaced Character), so a long move lets Tick time pass. Under <see cref="NetworkConditions"/>
    /// each step is sent only once the Room applied the one before, so the Room never receives two
    /// steps in one Tick.
    /// </summary>
    /// <param name="position">The World Position in metres.</param>
    /// <exception cref="InvalidOperationException">The Room corrected a step (for example a move beyond <c>Validation:MaxAltitude</c>); the Character stays where the Room put it.</exception>
    public void MoveTo(Vector3d position)
    {
        var start = _fixture.NativeRoom.Entities.TryGetValue(CharacterNetId, out var character) ? _fixture.NativeRoom.PositionOf(character) : null;
        var stepM = _fixture.MoveStepMeters;
        var steps = start is { } from && stepM > 0 && double.IsFinite(stepM)
            ? (int)Math.Clamp(Math.Ceiling(from.DistanceTo(position) / stepM), 1, MaxMoveSteps)
            : 1;
        var corrections = Corrections();
        for (var step = 1; step <= steps; step++)
        {
            var target = start is { } origin && step < steps ? Lerp(origin, position, (double)step / steps) : position;
            PostMove(target);

            // With network conditions the step is still on its way (M24 §6.3): tick until the Room
            // received it, then once more to apply it, before the next step is sent. Jitter or a
            // lost message would otherwise bunch several steps into one Tick, and the speed check
            // measures them all against one Tick's allowance.
            if (Client.InboundPending > 0)
            {
                _fixture.TickUntil(() => Client.InboundPending == 0, "receive the move");
            }

            _fixture.Tick();
            ThrowIfCorrected(corrections, target, position);
        }
    }

    private void ThrowIfCorrected(int corrections, Vector3d target, Vector3d position)
    {
        if (Corrections() > corrections)
        {
            var reason = Client.Messages.OfType<Correction>().Last(correction => correction.NetId == CharacterNetId).Reason;
            throw new InvalidOperationException($"The Room corrected Player {PlayerId}'s move to ({target.X}, {target.Y}, {target.Z}) ({reason}); the Character did not reach ({position.X}, {position.Y}, {position.Z}).");
        }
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

    private static Vector3d Lerp(Vector3d from, Vector3d to, double t) =>
        new(from.X + ((to.X - from.X) * t), from.Y + ((to.Y - from.Y) * t), from.Z + ((to.Z - from.Z) * t));

    /// <summary>The Corrections of the Player Character received so far.</summary>
    private int Corrections() => Client.Messages.OfType<Correction>().Count(correction => correction.NetId == CharacterNetId);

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
        var update = new OwnedUpdate { ClientSeq = ++_clientSeq, PlayerId = PlayerId, Entities = [state] };
        Client.PostInbound(() => RoomManager.PostOwnedUpdate(Native, Client, update));
    }
}

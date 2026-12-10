using System.Collections.Concurrent;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Testing;

/// <summary>
/// The fake connection of a <see cref="FixturePlayer"/>: records everything its Room sends and, like a
/// real client that loaded the Level, answers every <c>LevelChange</c> with <c>LevelReady</c>. Since
/// M24 (§6.3) it holds a delay line per direction on the fixture clock: a message the Room sends is
/// delivered when its <see cref="NetworkConditions"/> delay is over (at once without conditions), and
/// the client's own messages (owned updates, RTT reports, Game Actions, <c>LevelReady</c>) reach the
/// Room at the Tick their delay reaches.
/// </summary>
internal sealed class FixtureClient : IRoomClient
{
    private readonly ConcurrentQueue<IProtocolMessage> _messages = new();
    private readonly Player _player;
    private readonly FixtureNetwork _network;
    private readonly Func<long> _nowMs;
    private readonly Func<uint> _serverTick;
    private readonly Lock _gate = new();
    private readonly Queue<(double DueMs, IProtocolMessage Message)> _inFlight = new();
    private readonly List<(IProtocolMessage Message, uint Tick)> _delivered = [];
    private readonly Queue<(double DueMs, Action Post)> _outbox = new();

    /// <summary>Creates the connection of <paramref name="player"/>.</summary>
    /// <param name="player">The Player this connection belongs to.</param>
    /// <param name="network">Its delay lines.</param>
    /// <param name="nowMs">The fixture clock.</param>
    /// <param name="serverTick">The Room's current Tick.</param>
    public FixtureClient(Player player, FixtureNetwork network, Func<long> nowMs, Func<uint> serverTick)
    {
        _player = player;
        _network = network;
        _nowMs = nowMs;
        _serverTick = serverTick;
    }

    /// <inheritdoc/>
    public string ConnectionId { get; } = RoomIds.NewConnectionId();

    /// <inheritdoc/>
    public int PendingMessages => 0;

    /// <summary>True once the Room disconnected this client.</summary>
    public bool Disconnected { get; private set; }

    /// <summary>Everything sent so far, Snapshots included, in order (no delay).</summary>
    public IReadOnlyList<IProtocolMessage> Messages => [.. _messages];

    /// <summary>The client's own messages still on their way to the Room.</summary>
    public int InboundPending
    {
        get
        {
            lock (_gate)
            {
                return _outbox.Count;
            }
        }
    }

    /// <inheritdoc/>
    public void Send(IProtocolMessage message) => Enqueue(message);

    /// <inheritdoc/>
    public bool TryEnqueueSnapshot(Snapshot snapshot)
    {
        Enqueue(snapshot);
        return true;
    }

    /// <inheritdoc/>
    public void Disconnect(DisconnectReason reason, ToyArtException error)
    {
        ArgumentNullException.ThrowIfNull(error);
        Disconnected = true;
        Enqueue(new Disconnect { Reason = reason, Code = error.Code, Message = error.What });
    }

    /// <summary>The first message of type <typeparamref name="T"/> matching <paramref name="match"/>, or null (no delay).</summary>
    /// <typeparam name="T">The message type.</typeparam>
    /// <param name="match">The condition.</param>
    /// <returns>The message, or null.</returns>
    public T? Find<T>(Func<T, bool> match)
        where T : class, IProtocolMessage => _messages.OfType<T>().FirstOrDefault(match);

    /// <summary>The first delivered message of type <typeparamref name="T"/> matching <paramref name="match"/>, or null.</summary>
    /// <typeparam name="T">The message type.</typeparam>
    /// <param name="match">The condition.</param>
    /// <returns>The message, or null.</returns>
    public T? FindDelivered<T>(Func<T, bool> match)
        where T : class, IProtocolMessage => Delivered().Select(entry => entry.Message).OfType<T>().FirstOrDefault(match);

    /// <summary>The messages delivered so far, in order, with the Room Tick each arrived at.</summary>
    /// <returns>A copy.</returns>
    public IReadOnlyList<(IProtocolMessage Message, uint Tick)> Delivered()
    {
        lock (_gate)
        {
            return [.. _delivered];
        }
    }

    /// <summary>Sends a client message to the Room through the inbound delay line (at once without conditions).</summary>
    /// <param name="post">Posts the command to the Room.</param>
    public void PostInbound(Action post)
    {
        ArgumentNullException.ThrowIfNull(post);
        var now = _nowMs();
        var due = _network.InboundDue(now);
        lock (_gate)
        {
            if (due > now || _outbox.Count > 0)
            {
                _outbox.Enqueue((due, post));
                return;
            }
        }

        post();
    }

    /// <summary>Delivers what is due by the fixture clock, both ways (the fixture calls it around every Tick).</summary>
    public void Pump()
    {
        var now = _nowMs();
        var ready = new List<Action>();
        lock (_gate)
        {
            while (_outbox.TryPeek(out var head) && head.DueMs <= now)
            {
                ready.Add(_outbox.Dequeue().Post);
            }
        }

        foreach (var post in ready)
        {
            post();
        }

        DeliverDue(now);
    }

    private void Enqueue(IProtocolMessage message)
    {
        _messages.Enqueue(message);
        var now = _nowMs();
        var due = _network.OutboundDue(now);
        lock (_gate)
        {
            _inFlight.Enqueue((due, message));
        }

        DeliverDue(now);
    }

    private void DeliverDue(long now)
    {
        var arrived = new List<IProtocolMessage>();
        lock (_gate)
        {
            var tick = _serverTick();
            while (_inFlight.TryPeek(out var head) && head.DueMs <= now)
            {
                var message = _inFlight.Dequeue().Message;
                _delivered.Add((message, tick));
                arrived.Add(message);
            }
        }

        foreach (var message in arrived)
        {
            if (message is LevelChange change)
            {
                // The client loaded the Level: its report reaches the Room after its delay.
                PostInbound(() => RoomManager.PostToRoom(_player, new LevelReadyCommand(_player, this, change.ChangeId, change.Level)));
            }
        }
    }
}

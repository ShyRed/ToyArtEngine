using System.Collections.Concurrent;
using System.Diagnostics.Metrics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Hosting;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>
/// A Room manager without tick loops (tests call <see cref="Room.Tick"/>), with captured logs and
/// metrics, plus builders for Players, owned states and fake connections.
/// </summary>
internal sealed class RoomTestKit : IAsyncDisposable
{
    private readonly ServiceProvider _services;
    private readonly ILoggerFactory _loggers;
    private int _nextPlayerId;

    /// <summary>
    /// Creates the kit; <paramref name="configure"/> changes the default options first, and
    /// <paramref name="services"/> gives the Rooms a Level catalog, stores and Game registrations
    /// (default <see cref="RoomServices.Empty"/>).
    /// </summary>
    public RoomTestKit(Action<ToyArtOptions>? configure = null, RoomServices? services = null)
    {
        var options = new ToyArtOptions();
        configure?.Invoke(options);
        Settings = RoomSettings.From(options);
        _services = new ServiceCollection().AddMetrics().BuildServiceProvider();
        Metrics = new MetricRecorder(_services.GetRequiredService<IMeterFactory>());
        _loggers = LoggerFactory.Create(builder => builder.AddProvider(Logs).SetMinimumLevel(LogLevel.Trace));
        Manager = new RoomManager(Settings, TimeProvider.System, _loggers, new ToyArtMetrics(_services.GetRequiredService<IMeterFactory>()), runTickLoops: false, services);
    }

    /// <summary>The settings the manager uses.</summary>
    public RoomSettings Settings { get; }

    /// <summary>The manager under test.</summary>
    public RoomManager Manager { get; }

    /// <summary>Every log line.</summary>
    public CapturingLoggerProvider Logs { get; } = new();

    /// <summary>Every engine measurement.</summary>
    public MetricRecorder Metrics { get; }

    /// <summary>A new Player of a new (or the given) Account.</summary>
    public Player NewPlayer(string? accountId = null) =>
        new(Interlocked.Increment(ref _nextPlayerId), accountId ?? Guid.NewGuid().ToString("D"), "Tester");

    /// <summary>A new guest seat of <paramref name="primary"/> in <paramref name="seat"/> (what <c>PlayerRegistry.CreateGuest</c> does).</summary>
    public Player NewGuest(Player primary, int seat) => new(Interlocked.Increment(ref _nextPlayerId), primary, seat);

    /// <summary>Sends <c>AddLocalPlayer</c> for <paramref name="slot"/> of <paramref name="primary"/>'s connection to the manager (no Tick).</summary>
    public LocalSeatAnswer AddLocalPlayer(Player primary, FakeRoomClient client, int slot, uint requestId = 1, params string[] components) =>
        Manager.AddLocalPlayer(primary, client, new AddLocalPlayer { RequestId = requestId, Slot = slot, Components = components }, NewGuest);

    /// <summary>A Player with an attached fake connection.</summary>
    public (Player Player, FakeRoomClient Client) Connect(string? accountId = null)
    {
        var player = NewPlayer(accountId);
        var client = new FakeRoomClient();
        player.TryAttach(client, out _);
        return (player, client);
    }

    /// <summary>Quick joins <paramref name="level"/> and ticks once; returns the Room and the RoomJoined.</summary>
    public (Room Room, RoomJoined Joined) QuickJoin(Player player, FakeRoomClient client, string level = "level.test", long nowMs = 1000, params string[] components)
    {
        var refused = Manager.QuickJoin(player, client, new QuickJoin { RequestId = 1, Level = level, Components = components });
        if (refused is not null)
        {
            throw new InvalidOperationException($"QuickJoin refused: {refused.Reason}");
        }

        var room = player.Room!;
        room.Tick(nowMs);
        return (room, client.Single<RoomJoined>());
    }

    /// <summary>An owned state at metres (<paramref name="x"/>, <paramref name="y"/>, <paramref name="z"/>).</summary>
    public OwnedEntityState State(uint netId, double x, double y, double z, bool teleport = false, params ComponentBlob[] components)
    {
        var transform = Quantization.QuantizePosition(x, y, z, Settings.ChunkSizeMeters);
        transform.Rotation = Quantization.QuantizeRotation(0, 0, 0, 1);
        return new OwnedEntityState
        {
            NetId = netId,
            Transform = transform,
            Velocity = new NetVector(),
            Teleport = teleport,
            Level = "level.test",
            Components = components,
        };
    }

    /// <summary>Posts an owned update of <paramref name="player"/>.</summary>
    public static void Post(Player player, FakeRoomClient client, uint clientSeq, params OwnedEntityState[] states) =>
        RoomManager.PostOwnedUpdate(player, client, new OwnedUpdate { ClientSeq = clientSeq, PlayerId = player.PlayerId, Entities = states });

    /// <inheritdoc/>
    public async ValueTask DisposeAsync()
    {
        await Manager.DisposeAsync().ConfigureAwait(false);
        _loggers.Dispose();
        Metrics.Dispose();
        await _services.DisposeAsync().ConfigureAwait(false);
    }
}

/// <summary>An in-memory connection: records what a Room sends, optionally refuses Snapshots.</summary>
internal sealed class FakeRoomClient : IRoomClient
{
    private readonly ConcurrentQueue<IProtocolMessage> _messages = new();

    /// <inheritdoc/>
    public string ConnectionId { get; } = RoomIds.NewConnectionId();

    /// <summary>False makes <see cref="TryEnqueueSnapshot"/> refuse (a full send queue).</summary>
    public bool AcceptSnapshots { get; set; } = true;

    /// <summary>What <see cref="PendingMessages"/> reports (a send queue that is not drained).</summary>
    public int Pending { get; set; }

    /// <inheritdoc/>
    public int PendingMessages => Pending;

    /// <summary>The Disconnect reason, once disconnected.</summary>
    public DisconnectReason? DisconnectedWith { get; private set; }

    /// <summary>The code of the Disconnect.</summary>
    public string? DisconnectCode { get; private set; }

    /// <summary>Everything sent so far, Snapshots included, in order.</summary>
    public IReadOnlyList<IProtocolMessage> Messages => [.. _messages];

    /// <summary>The Snapshots so far.</summary>
    public IReadOnlyList<Snapshot> Snapshots => [.. _messages.OfType<Snapshot>()];

    /// <inheritdoc/>
    public void Send(IProtocolMessage message) => _messages.Enqueue(message);

    /// <inheritdoc/>
    public bool TryEnqueueSnapshot(Snapshot snapshot)
    {
        if (AcceptSnapshots)
        {
            _messages.Enqueue(snapshot);
        }

        return AcceptSnapshots;
    }

    /// <inheritdoc/>
    public void Disconnect(DisconnectReason reason, ToyArtException error)
    {
        DisconnectedWith = reason;
        DisconnectCode = error.Code;
        _messages.Enqueue(new Disconnect { Reason = reason, Code = error.Code, Message = error.What });
    }

    /// <summary>The only message of type <typeparamref name="T"/>.</summary>
    public T Single<T>()
        where T : IProtocolMessage => Messages.OfType<T>().Single();

    /// <summary>The latest Snapshot.</summary>
    public Snapshot LastSnapshot => Snapshots[^1];

    /// <summary>Forgets everything recorded.</summary>
    public void Clear() => _messages.Clear();
}

/// <summary>Records every measurement of the engine meter of one meter factory.</summary>
internal sealed class MetricRecorder : IDisposable
{
    private readonly MeterListener _listener = new();
    private readonly ConcurrentQueue<(string Name, double Value, string Tags)> _measurements = new();

    /// <summary>Starts listening to the instruments of <paramref name="factory"/>.</summary>
    public MetricRecorder(IMeterFactory factory)
    {
        _listener.InstrumentPublished = (instrument, listener) =>
        {
            if (instrument.Meter.Name == ToyArtMetrics.MeterName && ReferenceEquals(instrument.Meter.Scope, factory))
            {
                listener.EnableMeasurementEvents(instrument);
            }
        };
        _listener.SetMeasurementEventCallback<long>((instrument, value, tags, _) => _measurements.Enqueue((instrument.Name, value, Format(tags))));
        _listener.SetMeasurementEventCallback<double>((instrument, value, tags, _) => _measurements.Enqueue((instrument.Name, value, Format(tags))));
        _listener.Start();
    }

    /// <summary>The sum of <paramref name="name"/> measurements whose tags contain <paramref name="tag"/> (e.g. <c>reason=notOwner</c>).</summary>
    public double Sum(string name, string tag = "") =>
        _measurements.Where(entry => entry.Name == name && entry.Tags.Contains(tag, StringComparison.Ordinal)).Sum(entry => entry.Value);

    /// <summary>How many measurements of <paramref name="name"/> there are.</summary>
    public int Count(string name) => _measurements.Count(entry => entry.Name == name);

    /// <inheritdoc/>
    public void Dispose() => _listener.Dispose();

    private static string Format(ReadOnlySpan<KeyValuePair<string, object?>> tags)
    {
        var parts = new List<string>();
        foreach (var tag in tags)
        {
            parts.Add($"{tag.Key}={tag.Value}");
        }

        return string.Join(',', parts);
    }
}

using System.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.World;
using GameError = ToyArtEngine.Server.Gameplay.GameError;

namespace ToyArtEngine.Testing;

/// <summary>
/// A Game's Room in-process (QA-16, M16 contract §19.2, ADR 0107): the engine and the Game's
/// registrations as a Game server composes them, content read from the Game's Content Folder, a
/// manual clock and fake clients on the Room's internal seams. No networking; ownership,
/// delegation, Game Actions, events, Spawners and Flags run exactly as in a host. Works with any
/// test runner. Not thread-safe: drive one fixture from one test.
/// </summary>
public sealed class RoomFixture : IAsyncDisposable
{
    /// <summary>The server time of the first Tick (ms).</summary>
    public const long StartTimeMs = 1000;

    /// <summary>How long a Tick-until loop waits in wall time for off-thread work (loads, generation).</summary>
    private static readonly TimeSpan WallClockLimit = TimeSpan.FromSeconds(10);

    private readonly FixtureHost _host;
    private readonly RoomFixtureOptions _options;
    private readonly List<FixturePlayer> _players = [];
    private readonly List<FixtureClient> _clients = [];
    private Room? _room;
    private long _ticks;
    private int _nextPlayerId;
    private uint _nextRequestId;

    private RoomFixture(FixtureHost host, RoomFixtureOptions options)
    {
        _host = host;
        _options = options;
    }

    /// <summary>The Room as Rule Handlers see it; InvalidOperationException before the first <see cref="Join"/> opens it.</summary>
    public IGameRoom Room => NativeRoom.GameRoom;

    /// <summary>Ticks the Room completed (0 before the first <see cref="Join"/>).</summary>
    public uint ServerTick => _room?.ServerTick ?? 0;

    /// <summary>The manual clock: the server time of the next Tick in ms (<see cref="StartTimeMs"/> plus the Ticks so far).</summary>
    public long NowMs => StartTimeMs + (_ticks * 1000 / _options.TickRateHz);

    /// <summary>The fixture's services (the Game's own registrations included).</summary>
    public IServiceProvider Services => _host.Services;

    /// <summary>The Room, once a Player joined.</summary>
    internal Room NativeRoom => _room ?? throw new InvalidOperationException("The Room opens with the first Join; call Join first.");

    /// <summary>
    /// Builds the engine with the Game's registrations, migrates a fresh database and checks the
    /// Game's handlers and tags (TAE8925 throws here, like at a host's startup).
    /// </summary>
    /// <param name="options">The content, Level, tick rate and persistence.</param>
    /// <param name="addGame">The Game's registrations, exactly as its <c>Program.cs</c> makes them on the engine builder.</param>
    /// <returns>The fixture; dispose it.</returns>
    public static async Task<RoomFixture> StartAsync(RoomFixtureOptions options, Action<ToyArtEngineBuilder>? addGame = null)
    {
        ArgumentNullException.ThrowIfNull(options);
        ArgumentException.ThrowIfNullOrWhiteSpace(options.ContentRoot);
        ArgumentException.ThrowIfNullOrWhiteSpace(options.Level);
        ArgumentOutOfRangeException.ThrowIfLessThan(options.TickRateHz, 1);
        var host = await FixtureHost.StartAsync(options, addGame).ConfigureAwait(false);
        return new RoomFixture(host, options);
    }

    /// <summary>
    /// Connects a Player, joins the Level's Room (the first Join opens it), reports its RTT and
    /// places its Player Character at the spawn point the Room chose with a first owned update.
    /// Ticks until the Room answers (one Tick when nothing loads off-thread) and once more to place it.
    /// </summary>
    /// <param name="displayName">The display name (default <c>Player N</c>).</param>
    /// <param name="rttMs">The RTT the client reports; delegation prefers the lowest.</param>
    /// <param name="network">
    /// Latency, jitter and loss on the Player's link, both ways (M24 §6.3; default none): what the
    /// Room sends reaches <see cref="FixturePlayer.Received{T}"/> after the delay, and the Player's
    /// own messages reach the Room at the Tick their delay reaches.
    /// </param>
    /// <returns>The joined Player.</returns>
    /// <exception cref="InvalidOperationException">The Room refused the join.</exception>
    /// <exception cref="TimeoutException">The Room did not answer within 10 s of wall time.</exception>
    public FixturePlayer Join(string? displayName = null, int rttMs = 50, NetworkConditions? network = null)
    {
        var playerId = ++_nextPlayerId;
        var player = new Player(playerId, Guid.NewGuid().ToString("D"), displayName ?? $"Player {playerId}");
        var client = new FixtureClient(player, new FixtureNetwork(network), () => NowMs, () => ServerTick);
        _clients.Add(client);
        player.TryAttach(client, out _);
        var refused = _room is null
            ? _host.Rooms.QuickJoin(player, client, new QuickJoin { RequestId = 1, Level = _options.Level })
            : _host.Rooms.Join(player, client, new JoinRoom { RequestId = 1, RoomId = _room.Id });
        if (refused is not null)
        {
            throw new InvalidOperationException($"The Room refused the join: {refused.Reason} ({refused.Code}).");
        }

        _room ??= player.Room ?? throw new InvalidOperationException("The join reached no Room.");
        TickUntil(() => client.Find<RoomJoined>(_ => true) is not null || client.Disconnected, "answer the join");
        var joined = client.Find<RoomJoined>(_ => true)
            ?? throw new InvalidOperationException($"The Room disconnected the Player: {client.Find<Disconnect>(_ => true)?.Message}");

        var fixturePlayer = new FixturePlayer(this, player, client, joined.PlayerNetId, rttMs);
        _players.Add(fixturePlayer);
        var spawn = joined.Spawn is { } transform
            ? Quantization.DequantizePosition(transform, _host.Options.ChunkSizeMeters)
            : (0, 0, 0);
        fixturePlayer.PostMove(new Vector3d(spawn.X, spawn.Y, spawn.Z));
        TickUntil(() => client.InboundPending == 0, "receive the first owned update");
        Tick();
        return fixturePlayer;
    }

    /// <summary>Ticks the Room <paramref name="count"/> times, each one Tick interval after the last.</summary>
    /// <param name="count">The number of Ticks (≥ 0).</param>
    public void Tick(int count = 1)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(count);
        var room = NativeRoom;
        for (var i = 0; i < count; i++)
        {
            PumpClients(); // Client messages due by this Tick reach the Room before it runs.
            room.Tick(NowMs);
            _ticks++;
            PumpClients(); // Messages due by the next Tick's time arrive at it.
        }
    }

    /// <summary>Lets <paramref name="time"/> pass: as many Ticks as fit into it.</summary>
    /// <param name="time">The time to pass.</param>
    public void Advance(TimeSpan time)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(time.Ticks);
        Tick((int)(time.TotalMilliseconds * _options.TickRateHz / 1000));
    }

    /// <summary>
    /// Calls a Game Action as <paramref name="player"/>'s client would and ticks until its result
    /// arrives (one Tick for a handler that completes at once). Failures come back as the outcome's
    /// <see cref="GameError"/>, never as exceptions.
    /// </summary>
    /// <typeparam name="TReq">The request type.</typeparam>
    /// <typeparam name="TRes">The result type.</typeparam>
    /// <param name="player">The calling Player.</param>
    /// <param name="action">The action's generated descriptor.</param>
    /// <param name="request">The request.</param>
    /// <returns>The outcome the client received.</returns>
    /// <exception cref="TimeoutException">No result within 10 s of wall time (a dropped call).</exception>
    public async Task<GameActionOutcome<TRes>> CallAsync<TReq, TRes>(FixturePlayer player, GameActionDescriptor<TReq, TRes> action, TReq request)
    {
        ArgumentNullException.ThrowIfNull(player);
        ArgumentNullException.ThrowIfNull(action);
        var requestId = ++_nextRequestId;
        var message = new GameAction { RequestId = requestId, ActionTag = action.Tag, Payload = action.Request.Encode(request) };
        player.Client.PostInbound(() => RoomManager.PostToRoom(player.Native, new GameActionCommand(player.Native, player.Client, message)));
        var clock = Stopwatch.StartNew();
        GameActionResult? result;
        while ((result = player.Client.FindDelivered<GameActionResult>(answer => answer.RequestId == requestId)) is null)
        {
            if (clock.Elapsed > WallClockLimit)
            {
                throw new TimeoutException($"No result for {action.Name} (request {requestId}).");
            }

            Tick();
            if (player.Client.FindDelivered<GameActionResult>(answer => answer.RequestId == requestId) is null)
            {
                await Task.Delay(1).ConfigureAwait(false);
            }
        }

        return result.Ok
            ? GameActionOutcome<TRes>.Success(action.Result.Decode(result.Payload))
            : GameActionOutcome<TRes>.Failure(ToGameError(result.Error));
    }

    /// <summary>
    /// Changes the Room's Level as a Rule Handler's <c>IGameRoom.ChangeLevelAsync</c> would, and ticks
    /// until every connected Player received its <c>LevelStart</c> (the fake clients answer
    /// <c>LevelChange</c> with <c>LevelReady</c>, so <c>IRoomHooks.OnLevelStartedAsync</c> runs), then
    /// places each Player Character at its new spawn point with an owned update and ticks once more.
    /// </summary>
    /// <param name="level">The Level key.</param>
    /// <param name="reason">The reason the clients are told.</param>
    /// <exception cref="ToyArtEngine.Server.Diagnostics.ToyArtException">The Room refused the change (TAE8932, TAE8958).</exception>
    /// <exception cref="TimeoutException">A Player got no <c>LevelStart</c> within 10 s of wall time.</exception>
    public void ChangeLevel(string level, LevelChangeReason reason = LevelChangeReason.Change)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(level);
        var room = NativeRoom;
        var connected = _players.Where(player => player.Connected).ToList();
        var startsBefore = connected.ToDictionary(player => player, player => player.Client.Messages.OfType<LevelStart>().Count());
        var change = room.ChangeLevelAsync(level, reason);
        if (change.IsFaulted)
        {
            change.GetAwaiter().GetResult(); // Throws the refusal.
        }

        TickUntil(() => change.IsCompleted, $"switch to {level}");
        change.GetAwaiter().GetResult();
        TickUntil(() => connected.All(player => player.Client.Messages.OfType<LevelStart>().Count() > startsBefore[player]), $"start {level} for every Player");
        foreach (var player in connected)
        {
            var start = player.Client.Messages.OfType<LevelStart>().Last();
            var spawn = start.Spawn is { } transform
                ? Quantization.DequantizePosition(transform, _host.Options.ChunkSizeMeters)
                : (0, 0, 0);
            player.PostMove(new Vector3d(spawn.X, spawn.Y, spawn.Z));
        }

        Tick();
    }

    /// <summary>Drops <paramref name="player"/>'s connection (its Room starts the grace window, hands over what it simulated) and ticks once.</summary>
    /// <param name="player">The Player.</param>
    public void Disconnect(FixturePlayer player)
    {
        ArgumentNullException.ThrowIfNull(player);
        RoomManager.OnDisconnected(player.Native, player.Client);
        player.Connected = false;
        Tick();
    }

    /// <summary>
    /// Runs a Level Recipe's Critical Generators for one Chunk in-process, through the engine's
    /// generation service (cache included). Default Recipe: the Level's, with its seed and overrides.
    /// </summary>
    /// <param name="chunk">The Chunk.</param>
    /// <param name="recipe">The Level Recipe's name; null for the Level's.</param>
    /// <returns>Every critical step's output, in Recipe order.</returns>
    /// <exception cref="InvalidOperationException">No Recipe given and the Level has no Level Recipe.</exception>
    public Task<CriticalChunkResult> GenerateAsync(ChunkKey chunk, string? recipe = null)
    {
        var levelRecipe = _host.Services.GetRequiredService<ILevelCatalog>().Get(_options.Level).Recipe;
        var name = recipe ?? levelRecipe?.Name
            ?? throw new InvalidOperationException($"The Level \"{_options.Level}\" has no Level Recipe; pass the Recipe's name.");
        var overrides = levelRecipe is not null && levelRecipe.Name == name
            ? levelRecipe.Overrides
            : new Dictionary<string, string>(StringComparer.Ordinal);
        var request = new CriticalChunkRequest("", chunk, name, levelRecipe?.Seed ?? 0, overrides);
        return _host.Services.GetRequiredService<ICriticalDataProvider>().GetAsync(request);
    }

    /// <inheritdoc/>
    public ValueTask DisposeAsync() => _host.DisposeAsync();

    /// <summary>Ticks until <paramref name="done"/> holds, sleeping briefly between Ticks for off-thread work.</summary>
    internal void TickUntil(Func<bool> done, string what)
    {
        var clock = Stopwatch.StartNew();
        while (!done())
        {
            if (clock.Elapsed > WallClockLimit)
            {
                throw new TimeoutException($"The Room did not {what} within {WallClockLimit.TotalSeconds:0} s.");
            }

            Tick();
            if (!done())
            {
                Thread.Sleep(1);
            }
        }
    }

    /// <summary>Delivers what each fake connection has due by the clock, both ways.</summary>
    private void PumpClients()
    {
        foreach (var client in _clients)
        {
            client.Pump();
        }
    }

    /// <summary>The Level key of the Room (owned updates name it).</summary>
    internal string LevelKey => _room?.Level ?? _options.Level;

    /// <summary>The Chunk size the positions are quantized with.</summary>
    internal double ChunkSizeMeters => _host.Options.ChunkSizeMeters;

    /// <summary>
    /// The longest move one owned update may make in one Tick and still pass the speed check
    /// (<c>Validation:MaxSpeed</c> × Tick time × tolerance + slack), with a 10 % margin.
    /// </summary>
    internal double MoveStepMeters
    {
        get
        {
            var checks = _host.Rooms.Settings.Checks;
            var stepMs = Math.Clamp(1000L / _options.TickRateHz, SanityChecks.MinStepMs, SanityChecks.MaxStepMs);
            return 0.9 * ((checks.MaxSpeed * (stepMs / 1000.0) * checks.SpeedTolerance) + checks.SpeedSlack);
        }
    }

    private static GameError ToGameError(ToyArtEngine.Protocol.GameError? error) =>
        error is null
            ? new GameError("", "")
            : new GameError(error.Code, error.Key, error.Params.ToDictionary(param => param.Name, param => param.Value, StringComparer.Ordinal));
}

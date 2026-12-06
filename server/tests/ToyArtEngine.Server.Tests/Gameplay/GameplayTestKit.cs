using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Protocol.Generated;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.World;
using GameError = ToyArtEngine.Server.Gameplay.GameError;

namespace ToyArtEngine.Server.Tests.Gameplay;

/// <summary>
/// A <see cref="RoomTestKit"/> whose Rooms see a test Game: the registry, Rule Handlers and services
/// the test registers. Rooms tick only when the test calls <see cref="Room.Tick"/>.
/// </summary>
internal sealed class GameplayTestKit : IAsyncDisposable
{
    private readonly ServiceProvider _provider;

    /// <summary>Creates the kit; <paramref name="register"/> adds handlers (with <see cref="Handle{TRequest, TResult}"/>) and services.</summary>
    public GameplayTestKit(Action<GameplayTestKit, IServiceCollection>? register = null, Action<ToyArtOptions>? configure = null, bool development = false)
    {
        var services = new ServiceCollection();
        Registry.Protocols.Add(GameProtocol.Instance);
        register?.Invoke(this, services);
        if (development)
        {
            services.AddSingleton<IHostEnvironment>(new TestHostEnvironment());
        }

        _provider = services.BuildServiceProvider();
        Rooms = new RoomTestKit(configure, new RoomServices(new CodeLevelCatalog(), new EmptyWorldStore(), new EmptyPlayerSaveStore(), Registry, _provider));
    }

    /// <summary>
    /// Turns the M16 build range (<c>Gameplay:BuildRange</c>) off, for edit tests written before it
    /// that place Kit Pieces and brushes without a Player Character beside them.
    /// </summary>
    public static void WithoutBuildRange(ToyArtOptions options) => options.Gameplay.BuildRange = 0;

    /// <summary>The Game's registrations.</summary>
    public GameplayRegistry Registry { get; } = new();

    /// <summary>The Room manager kit.</summary>
    public RoomTestKit Rooms { get; }

    /// <summary>Registers a delegate Rule Handler for <paramref name="action"/>.</summary>
    public void Handle<TRequest, TResult>(
        IServiceCollection services,
        GameActionDescriptor<TRequest, TResult> action,
        Func<GameActionContext, TRequest, ValueTask<GameActionOutcome<TResult>>> handle,
        Action<GameActionOptions>? configure = null)
    {
        var options = new GameActionOptions();
        configure?.Invoke(options);
        services.AddSingleton(new DelegateHandler<TRequest, TResult>(handle));
        Registry.Actions.Add(new GameActionRegistration<TRequest, TResult, DelegateHandler<TRequest, TResult>>(action, options));
    }

    /// <summary>A joined Player (the Room ticked once at <paramref name="nowMs"/>), optionally with a placed Player Character.</summary>
    public (Player Player, FakeRoomClient Client, Room Room) Join(bool placed = true, long nowMs = 1000, string? accountId = null)
    {
        var (player, client) = Rooms.Connect(accountId);
        var (room, joined) = Rooms.QuickJoin(player, client, nowMs: nowMs);
        if (placed)
        {
            RoomTestKit.Post(player, client, 1, Rooms.State(joined.PlayerNetId, 1, 0, 1));
            room.Tick(nowMs);
        }

        return (player, client, room);
    }

    /// <summary>Posts a Game Action with an encoded request.</summary>
    public static void Call<TRequest, TResult>(Player player, FakeRoomClient client, GameActionDescriptor<TRequest, TResult> action, TRequest request, uint requestId) =>
        CallRaw(player, client, action.Tag, action.Request.Encode(request), requestId);

    /// <summary>Posts a Game Action with raw payload bytes.</summary>
    public static void CallRaw(Player player, FakeRoomClient client, int tag, byte[] payload, uint requestId) =>
        RoomManager.PostToRoom(player, new GameActionCommand(player, client, new GameAction { RequestId = requestId, ActionTag = tag, Payload = payload }));

    /// <summary>The result of <paramref name="requestId"/>, or null when none arrived.</summary>
    public static GameActionResult? ResultOf(FakeRoomClient client, uint requestId) =>
        client.Messages.OfType<GameActionResult>().SingleOrDefault(result => result.RequestId == requestId);

    /// <summary>The Game events with <paramref name="tag"/> sent so far.</summary>
    public static IReadOnlyList<GameEvent> Events(FakeRoomClient client, int tag) =>
        [.. client.Messages.OfType<GameEvent>().Where(message => message.EventTag == tag)];

    /// <summary>The last <c>InventoryChanged</c> payload.</summary>
    public static InventoryChangedEvent LastInventory(FakeRoomClient client) =>
        EngineActions.InventoryChanged.Payload.Decode(Events(client, EngineActions.InventoryChanged.Tag)[^1].Payload);

    /// <summary>A result's wire error.</summary>
    public static ToyArtEngine.Protocol.GameError ErrorOf(FakeRoomClient client, uint requestId) =>
        (ResultOf(client, requestId) ?? throw new InvalidOperationException($"no result for request {requestId}")).Error
        ?? throw new InvalidOperationException($"request {requestId} succeeded");

    /// <summary>The value of a wire error's parameter.</summary>
    public static string? Param(ToyArtEngine.Protocol.GameError error, string name) =>
        error.Params.FirstOrDefault(param => param.Name == name)?.Value;

    /// <summary>A collect request.</summary>
    public static CollectMarbleRequest Collect(string stableId = "m-1") => new() { StableId = stableId };

    /// <inheritdoc/>
    public async ValueTask DisposeAsync()
    {
        await Rooms.DisposeAsync().ConfigureAwait(false);
        await _provider.DisposeAsync().ConfigureAwait(false);
    }

    /// <summary>A Rule Handler that runs a delegate.</summary>
    internal sealed class DelegateHandler<TRequest, TResult>(Func<GameActionContext, TRequest, ValueTask<GameActionOutcome<TResult>>> handle)
        : IGameActionHandler<TRequest, TResult>
    {
        public ValueTask<GameActionOutcome<TResult>> HandleAsync(GameActionContext context, TRequest request) => handle(context, request);
    }

    /// <summary>A Development host environment (turns on the Room thread check).</summary>
    private sealed class TestHostEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = Environments.Development;

        public string ApplicationName { get; set; } = "Tests";

        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;

        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}

/// <summary>Shorthands for test outcomes.</summary>
internal static class Outcomes
{
    /// <summary>A completed successful outcome.</summary>
    public static ValueTask<GameActionOutcome<T>> Ok<T>(T result) => ValueTask.FromResult(GameActionOutcome<T>.Success(result));

    /// <summary>A completed failed outcome.</summary>
    public static ValueTask<GameActionOutcome<T>> Fail<T>(GameError error) => ValueTask.FromResult(GameActionOutcome<T>.Failure(error));
}

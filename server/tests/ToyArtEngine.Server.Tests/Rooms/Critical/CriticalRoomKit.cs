using System.Collections.Concurrent;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Generation.Critical;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Authority;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.World;
using CriticalParams = ToyArtEngine.Protocol.CriticalParams;

namespace ToyArtEngine.Server.Tests.RoomCritical;

/// <summary>
/// A Critical Data provider for Room tests: records every request, answers with
/// <see cref="Outputs"/> (or <see cref="Produce"/>), fails with <see cref="Fail"/>, and holds calls
/// back while <see cref="Gate"/> is set (a held call honours its cancellation).
/// </summary>
internal sealed class FakeCriticalProvider : ICriticalDataProvider
{
    /// <summary>Every request, in arrival order.</summary>
    public ConcurrentQueue<CriticalChunkRequest> Requests { get; } = new();

    /// <summary>The outputs every call returns unless <see cref="Produce"/> is set.</summary>
    public IReadOnlyList<CriticalStepResult> Outputs { get; set; } = [];

    /// <summary>Builds the outputs from the request.</summary>
    public Func<CriticalChunkRequest, IReadOnlyList<CriticalStepResult>>? Produce { get; set; }

    /// <summary>Thrown by every call when set.</summary>
    public CriticalGenerationException? Fail { get; set; }

    /// <summary>When set, calls wait for it.</summary>
    public TaskCompletionSource? Gate { get; set; }

    /// <inheritdoc/>
    public async Task<CriticalChunkResult> GetAsync(CriticalChunkRequest request, CancellationToken cancellation = default)
    {
        Requests.Enqueue(request);
        if (Gate is { } gate)
        {
            await gate.Task.WaitAsync(cancellation).ConfigureAwait(false);
        }

        if (Fail is { } failure)
        {
            throw failure;
        }

        return new CriticalChunkResult(request.Chunk, request.Recipe, Produce?.Invoke(request) ?? Outputs, 0, TimeSpan.Zero);
    }
}

/// <summary>
/// An <see cref="AuthorityKit"/> whose Rooms resolve a <see cref="FakeCriticalProvider"/>, plus
/// builders for Level Recipes, step outputs, Gameplay Objects and <c>CriticalParams</c>.
/// </summary>
internal sealed class CriticalRoomKit : IAsyncDisposable
{
    private readonly ServiceProvider _services;

    /// <summary>Creates the kit over <paramref name="level"/> (default: <see cref="Level"/>).</summary>
    public CriticalRoomKit(LevelInfo? level = null, Action<ToyArtOptions>? configure = null)
    {
        _services = new ServiceCollection().AddSingleton<ICriticalDataProvider>(Provider).BuildServiceProvider();
        Authority = new AuthorityKit(level ?? Level(), configure, provider: _services);
    }

    /// <summary>The provider the Rooms use.</summary>
    public FakeCriticalProvider Provider { get; } = new();

    /// <summary>The Room kit.</summary>
    public AuthorityKit Authority { get; }

    /// <summary>The Level Recipe of <see cref="Level"/>.</summary>
    public static LevelRecipe Recipe { get; } = new("yard.sample", 42, new Dictionary<string, string>(StringComparer.Ordinal) { ["terrain.amplitude"] = "2" });

    /// <summary>A document Level with a Level Recipe at document revision <paramref name="revision"/>.</summary>
    public static LevelInfo Level(SpawnPointInfo[]? spawnPoints = null, string revision = "r1", LevelRecipe? recipe = null) =>
        AuthorityKit.Level(spawnPoints: spawnPoints) with { Recipe = recipe ?? Recipe, DocumentRevision = revision };

    /// <summary>One step's output.</summary>
    public static CriticalStepResult Step<T>(string stepId, string generator, T data)
        where T : class => new(stepId, generator, 1, 7, CriticalPayload.From(data), false);

    /// <summary>A placement step with these objects.</summary>
    public static CriticalStepResult Placements(params GameplayObject[] objects) => Step("placements", "placements", new PlacementData { Objects = objects });

    /// <summary>A Gameplay Object at Chunk-local millimetres.</summary>
    public static GameplayObject Object(uint id, string type, int xMm, int yMm, int zMm, int yawMdeg = 0) => new()
    {
        Id = id,
        Type = type,
        Recipe = "",
        XMm = xMm,
        YMm = yMm,
        ZMm = zMm,
        YawMdeg = yawMdeg,
        Proxy = new ProxyShape { Kind = ProxyKind.None },
        Loot = "",
    };

    /// <summary>A <c>CriticalParams</c> for <paramref name="level"/> with a seed and one override; null <paramref name="seed"/> ends the preview.</summary>
    public static CriticalParams Params(uint requestId, uint? seed, string level = AuthorityKit.Yard, string amplitude = "3") => new()
    {
        RequestId = requestId,
        Level = level,
        Recipe = seed is { } value
            ? new LevelRecipeSetting { Name = Recipe.Name, Seed = value, Overrides = [new CriticalOverride { Key = "terrain.amplitude", Json = amplitude }] }
            : null,
    };

    /// <summary>Posts an authorized <c>CriticalParams</c> to the Player's Room.</summary>
    public static void Preview(Player player, FakeRoomClient client, CriticalParams message) =>
        RoomManager.PostToRoom(player, new CriticalParamsCommand(player, client, message));

    /// <inheritdoc/>
    public async ValueTask DisposeAsync()
    {
        await Authority.DisposeAsync().ConfigureAwait(false);
        await _services.DisposeAsync().ConfigureAwait(false);
    }
}

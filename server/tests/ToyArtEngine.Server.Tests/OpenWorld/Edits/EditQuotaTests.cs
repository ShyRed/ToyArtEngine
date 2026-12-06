using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal.WorldEdits;
using ToyArtEngine.Server.Tests.Gameplay;
using ToyArtEngine.Server.World;
using Xunit;
using static ToyArtEngine.Server.Tests.Gameplay.GameplayTestKit;

namespace ToyArtEngine.Server.Tests.OpenWorld.Edits;

/// <summary>
/// M13 contract §13.2 (SEC-18) and exit criterion 6: the per-Account quota refuses the 11th edit
/// within one second (TAE8952) and refills, Rule Handlers skip it, and <c>OpenWorld:EditPermission</c>
/// lets Players, Project editors or nobody edit (TAE8951).
/// </summary>
public sealed class EditQuotaTests
{
    private static readonly ChunkKey Chunk = new(0, 0);

    private static EditTerrainRequest Raise(int xMm = 10_000) =>
        new() { Mode = TerrainBrushMode.Raise, ChunkX = 0, ChunkZ = 0, XMm = xMm, ZMm = 10_000, RadiusMm = 2000, StrengthMm = 100, Material = "" };

    [Fact]
    public async Task TheEleventhEditWithinOneSecondIsRateLimited()
    {
        await using var kit = new GameplayTestKit(configure: WithoutBuildRange);
        var (player, client, room) = kit.Join();
        room.OpenWorldChunks = new FakeOpenWorldChunks().ActivateAround(1);

        for (uint request = 1; request <= 11; request++)
        {
            if (request % 2 == 0)
            {
                Call(player, client, EngineActions.EditTerrain, Raise(), request);
            }
            else
            {
                Call(player, client, EngineActions.EditKitPiece, new EditKitPieceRequest { ChunkX = Chunk.X, ChunkZ = Chunk.Z, Edit = KitPieceEditTests.Edit(x: (int)request) }, request);
            }
        }

        room.Tick(1100);

        for (uint request = 1; request <= 10; request++)
        {
            Assert.True(ResultOf(client, request)!.Ok, $"edit {request}");
        }

        var limited = ErrorOf(client, 11);
        Assert.Equal((ToyArtErrorCodes.EditRateLimited, "engine.errors.editRateLimited"), (limited.Code, limited.Key));
        Assert.Equal(10, room.EditLayers.All.Count);

        Call(player, client, EngineActions.EditTerrain, Raise(), 12);
        room.Tick(1250); // 150 ms refill one and a half tokens.
        Assert.True(ResultOf(client, 12)!.Ok);
    }

    [Fact]
    public async Task EachAccountHasItsOwnBucketAndRuleHandlersSkipIt()
    {
        await using var kit = new GameplayTestKit(configure: options =>
        {
            WithoutBuildRange(options);
            options.OpenWorld.EditsPerSecond = 2;
        });
        var (player, client, room) = kit.Join();
        var (other, otherClient) = kit.Rooms.Connect();
        kit.Rooms.QuickJoin(other, otherClient, nowMs: 1050);
        room.OpenWorldChunks = new FakeOpenWorldChunks().ActivateAround(1);

        for (uint request = 1; request <= 3; request++)
        {
            Call(player, client, EngineActions.EditTerrain, Raise(), request);
        }

        Call(other, otherClient, EngineActions.EditTerrain, Raise(), 1);
        room.Tick(1100);
        for (var i = 0; i < 5; i++)
        {
            room.EditLayers.Terrain(new TerrainBrush(TerrainBrushMode.Raise, new Vector3d(20, 0, 20), 2, 0.1));
        }

        Assert.True(ResultOf(client, 2)!.Ok);
        Assert.Equal(ToyArtErrorCodes.EditRateLimited, ErrorOf(client, 3).Code);
        Assert.True(ResultOf(otherClient, 1)!.Ok);
        Assert.Equal(3 + 5, room.EditLayers.All.Count);
    }

    [Fact]
    public async Task UnderNoneNobodyMayEdit()
    {
        await using var kit = new GameplayTestKit(configure: options => options.OpenWorld.EditPermission = "none");
        var (player, client, room) = kit.Join();
        room.OpenWorldChunks = new FakeOpenWorldChunks().ActivateAround(1);

        Call(player, client, EngineActions.EditTerrain, Raise(), 1);
        room.Tick(1100);

        var error = ErrorOf(client, 1);
        Assert.Equal((ToyArtErrorCodes.EditNotAllowed, "engine.errors.editNotAllowed"), (error.Code, error.Key));
        Assert.Empty(room.EditLayers.All);
        Assert.Single(room.EditLayers.Terrain(new TerrainBrush(TerrainBrushMode.Raise, new Vector3d(10, 0, 10), 2, 0.1))); // Rule Handlers still may.
    }

    [Fact]
    public async Task UnderEditorsOnlyProjectEditorsMayEdit()
    {
        var editors = new FakeEditors("editor-account");
        await using var kit = new GameplayTestKit(
            register: (_, services) => services.AddSingleton<IProjectEditorCheck>(editors),
            configure: options =>
            {
                WithoutBuildRange(options);
                options.OpenWorld.EditPermission = "Editors";
            });
        var (player, client, room) = kit.Join(accountId: "editor-account");
        var (guest, guestClient) = kit.Rooms.Connect("guest-account");
        kit.Rooms.QuickJoin(guest, guestClient, nowMs: 1050);
        room.OpenWorldChunks = new FakeOpenWorldChunks().ActivateAround(1);

        Call(player, client, EngineActions.EditTerrain, Raise(), 1);
        Call(guest, guestClient, EngineActions.EditTerrain, Raise(), 1);
        for (var tick = 0; tick < 5 && (ResultOf(client, 1) is null || ResultOf(guestClient, 1) is null); tick++)
        {
            room.Tick(1100 + (tick * 50));
            await Task.Delay(10, TestContext.Current.CancellationToken);
        }

        Assert.True(ResultOf(client, 1)!.Ok);
        Assert.Equal(ToyArtErrorCodes.EditNotAllowed, ErrorOf(guestClient, 1).Code);
        Assert.Equal(["editor-account", "guest-account"], editors.Asked.Order(StringComparer.Ordinal));
    }

    [Fact]
    public void ABucketRefillsAtTheRateUpToTheBurst()
    {
        var quota = new EditQuota(10);

        Assert.All(Enumerable.Range(0, 10), _ => Assert.True(quota.TryTake("a", 0)));
        Assert.False(quota.TryTake("a", 50));
        Assert.True(quota.TryTake("a", 100));
        Assert.False(quota.TryTake("a", 100));
        Assert.True(Enumerable.Range(0, 10).All(_ => quota.TryTake("a", 10_000)));
        Assert.False(quota.TryTake("a", 10_000));
        Assert.True(new EditQuota(0).TryTake("a", 0)); // 0 = unlimited.
    }

    /// <summary>Editors by Account id; records every Account asked about.</summary>
    private sealed class FakeEditors(params string[] editors) : IProjectEditorCheck
    {
        public List<string> Asked { get; } = [];

        public async Task<bool> IsEditorAsync(string accountId, CancellationToken cancellationToken)
        {
            Asked.Add(accountId);
            await Task.Yield();
            return editors.Contains(accountId);
        }
    }
}

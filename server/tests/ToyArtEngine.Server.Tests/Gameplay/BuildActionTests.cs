using System.Text;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal.Kit;
using ToyArtEngine.Server.Gameplay.Internal.WorldEdits;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;
using GameError = ToyArtEngine.Server.Gameplay.GameError;

namespace ToyArtEngine.Server.Tests.Gameplay;

/// <summary>
/// M16 contract §14, §18.3, §18.4: <c>BuildPlace</c> and <c>BuildRemove</c> check registration,
/// permission, build range, quota and the build rules in order, write a <c>place</c> op marked with
/// the builder (never sent to clients), charge on placing and refund on removal.
/// </summary>
public sealed class BuildActionTests
{
    private const string Fence = "prefab.fence";

    [Fact]
    public async Task APlacedBuildIsChargedMarkedWithItsBuilderAndRefundedOnRemoval()
    {
        await using var kit = Kit();
        var (player, client, room) = await kit.JoinAsync();
        Give(room, "plank", 3);

        kit.Call(room, player, client, EngineActions.BuildPlace, Place(2000, 0, 1000, yawMdeg: 90_000), 1);

        var stableId = KitTestKit.Result(client, EngineActions.BuildPlace, 1).StableId;
        Assert.Equal(1, Count(room, "plank"));
        using (room.EnterRoomThread())
        {
            var op = Assert.Single(room.EditLayers.All);
            Assert.Equal((EditOpKind.Place, stableId, Fence), (op.Kind, op.StableId, op.Prefab));
            Assert.Equal(player.AccountId, Encoding.UTF8.GetString(op.Components[EditOpPayloads.BuiltByEntry]));
            Assert.Equal(2, op.Position!.Value.X, 3);
            Assert.Equal(Math.Sqrt(0.5), op.Rotation!.Value.Y, 6);
        }

        var wire = client.Messages.OfType<EditOps>().SelectMany(message => message.Ops).Single(op => op.StableId == stableId);
        Assert.Empty(wire.Components); // The builder stays on the server.

        kit.Call(room, player, client, EngineActions.BuildRemove, new BuildRemoveRequest { StableId = stableId }, 2);
        kit.Call(room, player, client, EngineActions.BuildRemove, new BuildRemoveRequest { StableId = stableId }, 3);

        Assert.Null(GameplayTestKit.ResultOf(client, 2)!.Error);
        Assert.Equal(3, Count(room, "plank"));
        Assert.Equal(ToyArtErrorCodes.NotRemovable, KitTestKit.ErrorCode(client, 3));
    }

    [Fact]
    public async Task BuildPlaceChecksRunInTheContractsOrder()
    {
        await using var kit = Kit(options => options.OpenWorld.EditsPerSecond = 1);
        var (player, client, room) = await kit.JoinAsync();

        kit.Call(room, player, client, EngineActions.BuildPlace, Place(1000, 0, 0) with { Prefab = "prefab.castle" }, 1);
        kit.Call(room, player, client, EngineActions.BuildPlace, Place(9000, 0, 0), 2);
        kit.Call(room, player, client, EngineActions.BuildPlace, Place(1000, 0, 0), 3); // Takes the one quota token, then has no planks.
        kit.Call(room, player, client, EngineActions.BuildPlace, Place(1000, 0, 0), 4);

        Assert.Equal(ToyArtErrorCodes.NotBuildable, KitTestKit.ErrorCode(client, 1));
        Assert.Equal(ToyArtErrorCodes.TooFar, KitTestKit.ErrorCode(client, 2));
        var notEnough = GameplayTestKit.ErrorOf(client, 3);
        Assert.Equal((ToyArtErrorCodes.InventoryNotEnough, "plank"), (notEnough.Code, GameplayTestKit.Param(notEnough, "item")));
        Assert.Equal(ToyArtErrorCodes.EditRateLimited, KitTestKit.ErrorCode(client, 4));
    }

    [Fact]
    public async Task WithoutEditPermissionNothingIsBuiltOrRemoved()
    {
        await using var kit = Kit(options => options.OpenWorld.EditPermission = "none");
        var (player, client, room) = await kit.JoinAsync();
        Give(room, "plank", 2);

        kit.Call(room, player, client, EngineActions.BuildPlace, Place(1000, 0, 0), 1);

        Assert.Equal(ToyArtErrorCodes.EditNotAllowed, KitTestKit.ErrorCode(client, 1));
        Assert.Equal(2, Count(room, "plank"));
    }

    [Fact]
    public async Task OnlyBuildsCanBeRemovedAndOnlyWithinRange()
    {
        await using var kit = Kit();
        var (player, client, room) = await kit.JoinAsync();
        Give(room, "plank", 2);
        kit.Call(room, player, client, EngineActions.BuildPlace, Place(1000, 0, 0), 1);
        var built = KitTestKit.Result(client, EngineActions.BuildPlace, 1).StableId;
        string placedByRules;
        using (room.EnterRoomThread())
        {
            placedByRules = room.EditLayers.Place(Fence, new Vector3d(1, 0, 0));
        }

        kit.Call(room, player, client, EngineActions.BuildRemove, new BuildRemoveRequest { StableId = placedByRules }, 2);
        kit.Call(room, player, client, EngineActions.BuildRemove, new BuildRemoveRequest { StableId = "nothing" }, 3);
        kit.Move(room, player, client, player.NetId, 20, 0);
        kit.Call(room, player, client, EngineActions.BuildRemove, new BuildRemoveRequest { StableId = built }, 4);

        Assert.Equal(ToyArtErrorCodes.NotRemovable, KitTestKit.ErrorCode(client, 2));
        Assert.Equal(ToyArtErrorCodes.NotRemovable, KitTestKit.ErrorCode(client, 3));
        Assert.Equal(ToyArtErrorCodes.TooFar, KitTestKit.ErrorCode(client, 4));
    }

    [Fact]
    public async Task AGamesBuildRulesReplaceTheCosts()
    {
        var rules = new RecordingRules();
        await using var kit = Kit(register: services => services.AddSingleton<IBuildRules>(rules));
        var (player, client, room) = await kit.JoinAsync();

        kit.Call(room, player, client, EngineActions.BuildPlace, Place(1000, 0, 0), 1);
        rules.Refusal = EngineGameErrors.NotEnough.With("item", "gold");
        kit.Call(room, player, client, EngineActions.BuildPlace, Place(1000, 0, 0), 2);

        Assert.Null(GameplayTestKit.ResultOf(client, 1)!.Error); // No planks needed under these rules.
        Assert.Equal("gold", GameplayTestKit.Param(GameplayTestKit.ErrorOf(client, 2), "item"));
        Assert.Equal([$"check {Fence}", $"charge {Fence}", $"check {Fence}"], rules.Calls);
    }

    [Fact]
    public async Task AProjectEditorBuildsBeyondTheRangeAndARangeOfZeroTurnsTheCheckOff()
    {
        await using var editors = Kit(register: services => services.AddSingleton<IProjectEditorCheck>(new EveryoneEdits()));
        var (player, client, room) = await editors.JoinAsync();
        Give(room, "plank", 2);
        editors.Call(room, player, client, EngineActions.BuildPlace, Place(50_000, 0, 0), 1);
        Assert.Null(GameplayTestKit.ResultOf(client, 1)!.Error);

        await using var unlimited = Kit(options => options.Gameplay.BuildRange = 0);
        var (other, otherClient, otherRoom) = await unlimited.JoinAsync(placed: false);
        Give(otherRoom, "plank", 2);
        unlimited.Call(otherRoom, other, otherClient, EngineActions.BuildPlace, Place(50_000, 0, 0), 1);
        Assert.Null(GameplayTestKit.ResultOf(otherClient, 1)!.Error);
    }

    [Fact]
    public async Task KitPieceEditsCheckTheBuildRangeAndGoThroughTheBuildRules()
    {
        var rules = new RecordingRules();
        await using var kit = new GameplayTestKit(register: (_, services) => services.AddSingleton<IBuildRules>(rules));
        var (player, client, room) = kit.Join(); // The Character stands at (1, 0, 1).
        room.OpenWorldChunks = new OpenWorld.Edits.FakeOpenWorldChunks().Activate(default);
        var near = OpenWorld.Edits.KitPieceEditTests.Edit(x: 0, z: 0);

        GameplayTestKit.Call(player, client, EngineActions.EditKitPiece, new EditKitPieceRequest { Edit = near }, 1);
        GameplayTestKit.Call(player, client, EngineActions.EditKitPiece, new EditKitPieceRequest { Edit = OpenWorld.Edits.KitPieceEditTests.Edit(x: 10, z: 0) }, 2);
        GameplayTestKit.Call(player, client, EngineActions.EditKitPiece, new EditKitPieceRequest { Edit = OpenWorld.Edits.KitPieceEditTests.Edit(x: 0, z: 0, remove: true) }, 3);
        room.Tick(1100);

        Assert.Null(GameplayTestKit.ResultOf(client, 1)!.Error);
        Assert.Equal(ToyArtErrorCodes.TooFar, KitTestKit.ErrorCode(client, 2)); // Cell 10 is 20 m away.
        Assert.Null(GameplayTestKit.ResultOf(client, 3)!.Error);
        Assert.Equal(["check kitPiece:kit.hedge/wall", "charge kitPiece:kit.hedge/wall", "check kitPiece:kit.hedge/wall", "refund kitPiece:kit.hedge/wall"], rules.Calls);
    }

    [Fact]
    public async Task AKitPieceRemovalRefundsWhatThePieceInTheCellWasChargedNotWhatTheClientNames()
    {
        await using var kit = new GameplayTestKit();
        kit.Registry.Buildables["kitPiece:kit.hedge/floor"] = [("wood", 1)];
        kit.Registry.Buildables["kitPiece:kit.hedge/roof"] = [("wood", 20)];
        var (player, client, room) = kit.Join(); // The Character stands at (1, 0, 1).
        room.OpenWorldChunks = new OpenWorld.Edits.FakeOpenWorldChunks().Activate(default);
        Give(room, "wood", 1);
        EditKitPieceRequest Edit(int x, string piece, bool remove = false) => new() { Edit = OpenWorld.Edits.KitPieceEditTests.Edit(x: x, z: 0, piece: piece, remove: remove) };

        GameplayTestKit.Call(player, client, EngineActions.EditKitPiece, Edit(0, "floor"), 1);
        room.Tick(1100);
        Assert.Equal(0, Count(room, "wood"));
        GameplayTestKit.Call(player, client, EngineActions.EditKitPiece, Edit(0, "roof", remove: true), 2);
        GameplayTestKit.Call(player, client, EngineActions.EditKitPiece, Edit(0, "roof", remove: true), 3); // The cell is empty now.
        room.Tick(1150);
        Assert.Equal(1, Count(room, "wood")); // The floor's 1 wood, not the roof's 20.

        GameplayTestKit.Call(player, client, EngineActions.EditKitPiece, Edit(0, "floor"), 4);
        GameplayTestKit.Call(player, client, EngineActions.EditKitPiece, Edit(0, "auto", remove: true), 5); // How the client removes.
        room.Tick(1200);
        Assert.Equal(1, Count(room, "wood"));

        Assert.All(Enumerable.Range(1, 5), id => Assert.Null(GameplayTestKit.ResultOf(client, (uint)id)!.Error));
    }

    [Fact]
    public async Task RemovingABuildNobodyPaidForRefundsNothing()
    {
        await using var kit = new GameplayTestKit();
        kit.Registry.Buildables["kitPiece:kit.hedge/wall"] = [("stone", 2)];
        var (player, client, room) = kit.Join();
        room.OpenWorldChunks = new OpenWorld.Edits.FakeOpenWorldChunks().Activate(default);
        using (room.EnterRoomThread())
        {
            room.EditLayers.PlaceKitPiece(default, new KitPieceCell("kit.hedge", 2, 1, 0, 0, 0, "wall")); // A Rule Handler's free wall.
        }

        GameplayTestKit.Call(player, client, EngineActions.EditKitPiece, new EditKitPieceRequest { Edit = OpenWorld.Edits.KitPieceEditTests.Edit(x: 0, z: 0, remove: true) }, 1);
        room.Tick(1100);

        Assert.Null(GameplayTestKit.ResultOf(client, 1)!.Error);
        Assert.Equal(0, Count(room, "stone"));
    }

    [Fact]
    public async Task BuildRemoveRefundsTheCostChargedEvenAfterAPriceChange()
    {
        await using var kit = Kit();
        var (player, client, room) = await kit.JoinAsync();
        Give(room, "plank", 2);
        kit.Call(room, player, client, EngineActions.BuildPlace, Place(1000, 0, 0), 1);
        var stableId = KitTestKit.Result(client, EngineActions.BuildPlace, 1).StableId;
        kit.Registry.Buildables[Fence] = [("plank", 50)]; // A new server build raised the price.

        kit.Call(room, player, client, EngineActions.BuildRemove, new BuildRemoveRequest { StableId = stableId }, 2);

        Assert.Null(GameplayTestKit.ResultOf(client, 2)!.Error);
        Assert.Equal(2, Count(room, "plank"));
    }

    [Fact]
    public void AChargeRecordRoundTripsAndRejectsOtherBytes()
    {
        var charge = new BuildCharge("kitPiece:kit.hedge/wall", [("stone", 2), ("wood", 1)]);

        var decoded = BuildCharges.Decode(BuildCharges.Encode(charge));

        Assert.Equal(charge.What, decoded!.What);
        Assert.Equal(charge.Cost, decoded.Cost);
        Assert.Null(BuildCharges.Decode(Encoding.UTF8.GetBytes("""{"what":"x","cost":[["stone",0]]}""")));
        Assert.Null(BuildCharges.Decode(Encoding.UTF8.GetBytes("account")));
    }

    [Fact]
    public void TheBuildRangeMeasuresFromThePlacedCharacterAndTerrainIgnoresHeight()
    {
        var settings = new KitSettings(1.5, 4, 8);
        var player = new FakePlayer(new Vector3d(0, 0, 0));

        Assert.True(BuildChecks.InRange(settings, player, new Vector3d(8, 0, 0)));
        Assert.False(BuildChecks.InRange(settings, player, new Vector3d(6, 6, 0)));
        Assert.True(BuildChecks.InRange(settings, player, new Vector3d(6, 60, 0), horizontal: true));
        Assert.False(BuildChecks.InRange(settings, new FakePlayer(null), default));
        Assert.True(BuildChecks.InRange(settings with { BuildRangeM = 0 }, new FakePlayer(null), default));
        Assert.Equal("kitPiece:kit.hedge/auto", BuildChecks.KitPiece("kit.hedge", "auto"));
        Assert.Equal("terrain:raise", BuildChecks.Terrain(TerrainBrushMode.Raise));
    }

    private static KitTestKit Kit(Action<ToyArtOptions>? configure = null, Action<IServiceCollection>? register = null)
    {
        var kit = new KitTestKit(configure, register);
        kit.Registry.Buildables[Fence] = [("plank", 2)];
        return kit;
    }

    private static BuildPlaceRequest Place(int xMm, int yMm, int zMm, int yawMdeg = 0) =>
        new() { Prefab = Fence, XMm = xMm, YMm = yMm, ZMm = zMm, YawMdeg = yawMdeg };

    private static void Give(Room room, string itemId, int count)
    {
        using (room.EnterRoomThread())
        {
            room.GameRoom.Players.Single().Inventory.Add(itemId, count);
        }
    }

    private static int Count(Room room, string itemId)
    {
        using (room.EnterRoomThread())
        {
            return room.GameRoom.Players.Single().Inventory.Count(itemId);
        }
    }

    /// <summary>Build rules that record calls and refuse with <see cref="Refusal"/> when set.</summary>
    private sealed class RecordingRules : IBuildRules
    {
        public GameError? Refusal { get; set; }

        public List<string> Calls { get; } = [];

        public ValueTask<GameError?> CheckAsync(BuildContext context)
        {
            Calls.Add("check " + context.What);
            return ValueTask.FromResult(Refusal);
        }

        public void Charge(BuildContext context) => Calls.Add("charge " + context.What);

        public void Refund(BuildContext context) => Calls.Add("refund " + context.What);
    }

    /// <summary>Every Account is a Project editor.</summary>
    private sealed class EveryoneEdits : IProjectEditorCheck
    {
        public Task<bool> IsEditorAsync(string accountId, CancellationToken cancellationToken) => Task.FromResult(true);
    }

    /// <summary>A Player with only a Character position.</summary>
    private sealed class FakePlayer(Vector3d? position) : IRoomPlayer
    {
        public int PlayerId => 1;

        public string AccountId => "account";

        public string DisplayName => "Player";

        public bool Connected => true;

        public int RttMs => 0;

        public uint CharacterNetId => 1;

        public Vector3d? CharacterPosition => position;

        public IInventory Inventory => throw new NotSupportedException();

        public IPlayerData Data => throw new NotSupportedException();

        public bool IsGuestSeat => false;

        public IRoomPlayer? Primary => null;
    }
}

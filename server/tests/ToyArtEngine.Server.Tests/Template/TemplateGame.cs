using System.Text.Json.Nodes;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Hosting;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.Tests.TestServer;
using ToyGame.Server.Rules;
using Xunit;

namespace ToyArtEngine.Server.Tests.Template;

/// <summary>
/// The <c>dotnet new toyart-game</c> Game on an <see cref="EngineApp"/>: its Rule Handlers
/// (<c>Server/Rules/</c>, compiled into this project), its generated Game protocol and a copy of its
/// Content Folder (the playroom Level with its marbles, toy boxes, car and spawn point).
/// </summary>
internal static class TemplateGame
{
    /// <summary>The template's first Level.</summary>
    public const string Level = "level.playroom";

    /// <summary>The Chunk size the tests quantize with (the engine default).</summary>
    public const double ChunkSize = 64;

    /// <summary>The Player Character's height at the playroom's spawn point.</summary>
    public const double CharacterY = 0.5;

    private const string ContentFolder = "templates/content/toyart-game/client/content";

    /// <summary>Starts the template Game; <paramref name="databaseFolder"/> keeps the database across starts.</summary>
    /// <param name="databaseFolder">A folder for the database and the data root, or null for the app's temp folder.</param>
    /// <returns>The started app.</returns>
    public static Task<EngineApp> StartAsync(string? databaseFolder = null)
    {
        var settings = new Dictionary<string, string?> { ["ToyArt:Persistence:Scope"] = "Level" };
        if (databaseFolder is not null)
        {
            settings["ToyArt:Storage:DatabasePath"] = Path.Combine(databaseFolder, "toygame.db");
            settings["ToyArt:Storage:DataRoot"] = Path.Combine(databaseFolder, "data");
        }

        return EngineApp.StartAsync(settings: settings, configureBuilder: engine => engine.AddToyGameRules(), prepare: CopyContent);
    }

    /// <summary>Signs in a guest, connects and quick joins the playroom.</summary>
    /// <param name="app">The app.</param>
    /// <param name="token">An access token to reuse (a rejoining Player), or null for a new guest.</param>
    /// <returns>The client, its Welcome and its RoomJoined.</returns>
    public static async Task<(RealtimeTestClient Client, Welcome Welcome, RoomJoined Joined)> JoinAsync(EngineApp app, string? token = null)
    {
        token ??= await RealtimeTestClient.GuestTokenAsync(app);
        var client = await RealtimeTestClient.ConnectAsync(app.Server);
        var welcome = await client.HelloAsync(token);
        var joined = await client.QuickJoinAsync(Level);
        return (client, welcome, joined);
    }

    /// <summary>
    /// Walks the Player Character to (<paramref name="x"/>, <paramref name="z"/>) with one owned
    /// update after a pause (well below the speed check), and waits until the Room accepted it.
    /// </summary>
    public static async Task MoveAsync(EngineApp app, RealtimeTestClient client, Welcome welcome, RoomJoined joined, uint clientSeq, double x, double z)
    {
        await Task.Delay(400, TestContext.Current.CancellationToken);
        var transform = Quantization.QuantizePosition(x, CharacterY, z, ChunkSize);
        transform.Rotation = Quantization.QuantizeRotation(0, 0, 0, 1);
        await client.SendAsync(new OwnedUpdate
        {
            ClientSeq = clientSeq,
            PlayerId = welcome.PlayerId,
            Entities = [new OwnedEntityState { NetId = joined.PlayerNetId, Transform = transform, Velocity = new NetVector(), Level = Level }],
        });

        var room = Assert.Single(app.Service<RoomManager>().Rooms);
        var deadline = DateTime.UtcNow.AddSeconds(5);
        while (!IsAt(room, joined.PlayerNetId, x, z))
        {
            Assert.True(DateTime.UtcNow < deadline, $"The Room did not accept the move to ({x}, {z}): {client.Describe()}");
            await Task.Delay(20, TestContext.Current.CancellationToken);
        }
    }

    /// <summary>Calls a Game Action and waits for its result.</summary>
    public static async Task<GameActionResult> CallAsync<TRequest, TResult>(
        RealtimeTestClient client, GameActionDescriptor<TRequest, TResult> action, TRequest request, uint requestId)
    {
        await client.SendAsync(new GameAction { RequestId = requestId, ActionTag = action.Tag, Payload = action.Request.Encode(request) });
        return await client.ExpectAsync<GameActionResult>(result => result.RequestId == requestId);
    }

    /// <summary>The first matching message received so far, else the next one that arrives.</summary>
    public static async Task<T> ReceivedAsync<T>(RealtimeTestClient client, Func<T, bool> match)
        where T : class, IProtocolMessage =>
        client.Received.OfType<T>().FirstOrDefault(match) ?? await client.ExpectAsync(match);

    /// <summary>The marbles in the last <c>InventoryChanged</c> this client received (waits for one when none came yet).</summary>
    public static async Task<int> MarblesAsync(RealtimeTestClient client)
    {
        static bool IsInventory(GameEvent message) => message.EventTag == EngineActions.InventoryChanged.Tag;
        var inventory = client.Received.OfType<GameEvent>().LastOrDefault(IsInventory) ?? await client.ExpectAsync<GameEvent>(IsInventory);
        return EngineActions.InventoryChanged.Payload.Decode(inventory.Payload).Slots.Where(slot => slot.ItemId == Marbles.Item).Sum(slot => slot.Count);
    }

    private static bool IsAt(Room room, uint netId, double x, double z)
    {
        if (!room.Entities.TryGetValue(netId, out var character) || character.Transform is not { } transform)
        {
            return false;
        }

        var (atX, _, atZ) = Quantization.DequantizePosition(transform.ToNet(), ChunkSize);
        return Math.Abs(atX - x) < 0.01 && Math.Abs(atZ - z) < 0.01;
    }

    /// <summary>
    /// Copies the template's Content Folder into the app's. The template's manifest does not list the
    /// items data table yet (the asset importer skips <c>*.table.json</c>, TAE7106), so the copy adds
    /// its <c>table.items</c> entry, which is all the server reads.
    /// </summary>
    private static void CopyContent(string tempRoot)
    {
        var source = RepoPaths.Combine(ContentFolder);
        var target = Path.Combine(tempRoot, "content");
        foreach (var file in Directory.EnumerateFiles(source, "*.json", SearchOption.AllDirectories))
        {
            var copy = Path.Combine(target, Path.GetRelativePath(source, file));
            Directory.CreateDirectory(Path.GetDirectoryName(copy)!);
            File.Copy(file, copy, overwrite: true);
        }

        var manifestPath = Path.Combine(target, "assets.manifest.json");
        var manifest = JsonNode.Parse(File.ReadAllText(manifestPath))!.AsObject();
        var assets = manifest["assets"]!.AsObject();
        if (!assets.ContainsKey(GameplayTableId))
        {
            assets[GameplayTableId] = new JsonObject { ["file"] = "tables/items.table.json" };
            File.WriteAllText(manifestPath, manifest.ToJsonString());
        }
    }

    private static string GameplayTableId => ToyGame.Server.Generated.GameProtocol.ItemsTable.AssetId;
}

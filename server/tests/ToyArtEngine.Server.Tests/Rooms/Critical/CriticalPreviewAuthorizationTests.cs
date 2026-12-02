using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.Tests.Hosting;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;
using static ToyArtEngine.Server.Tests.RoomCritical.CriticalRoomKit;

namespace ToyArtEngine.Server.Tests.RoomCritical;

/// <summary>
/// M12 contract §10.4 (connection side): only a Project editor in a Room may preview (TAE8948),
/// only the Room's Level (TAE8949), and only a setting that keeps the format rules (TAE8944).
/// </summary>
public sealed class CriticalPreviewAuthorizationTests
{
    [Fact]
    public async Task AGuestMayNotPreviewUntilItsAccountIsAnEditor()
    {
        await using var app = await EngineApp.StartAsync();
        var (client, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _1 = client;
        await client.QuickJoinAsync();

        await client.SendAsync(Params(1, 5, level: "level.test"));
        var refused = await client.ExpectAsync<CriticalParamsResult>(result => result.RequestId == 1);
        Assert.Equal((false, "TAE8948"), (refused.Ok, refused.Code));

        var accountId = Assert.Single(app.Service<RoomManager>().Rooms).Seats.Keys.Single();
        Assert.True(await app.Service<AccountRepository>().SetRolesAsync(accountId, ["editor"], TestContext.Current.CancellationToken));
        await client.SendAsync(Params(2, 5, level: "level.other"));
        var wrongLevel = await client.ExpectAsync<CriticalParamsResult>(result => result.RequestId == 2);
        Assert.Equal((false, "TAE8949"), (wrongLevel.Ok, wrongLevel.Code));
    }

    [Fact]
    public async Task OutsideARoomEvenADevelopmentEditorIsRefused()
    {
        await using var app = await EngineApp.StartAsync(environment: "Development");
        var (client, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _1 = client;

        await client.SendAsync(Params(3, 5, level: "level.test"));
        var refused = await client.ExpectAsync<CriticalParamsResult>(result => result.RequestId == 3);
        Assert.Equal((false, "TAE8948"), (refused.Ok, refused.Code));
    }

    [Fact]
    public async Task ADevelopmentEditorsBrokenSettingIsRefusedAndAValidOneReachesTheRoom()
    {
        await using var app = await EngineApp.StartAsync(environment: "Development");
        var (client, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _1 = client;
        await client.QuickJoinAsync();

        await client.SendAsync(Params(4, 5, level: "level.test", amplitude: "null"));
        var broken = await client.ExpectAsync<CriticalParamsResult>(result => result.RequestId == 4);
        Assert.Equal((false, "TAE8944"), (broken.Ok, broken.Code));

        await client.SendAsync(Params(5, 5, level: "level.test"));
        var answered = await client.ExpectAsync<CriticalParamsResult>(result => result.RequestId == 5); // Answered by the Room after its debounce.
        Assert.NotEqual("TAE8948", answered.Code);
        Assert.NotEqual("TAE8949", answered.Code);
        Assert.True(Assert.Single(app.Service<RoomManager>().Rooms).CriticalRegenerations > 0);
    }
}

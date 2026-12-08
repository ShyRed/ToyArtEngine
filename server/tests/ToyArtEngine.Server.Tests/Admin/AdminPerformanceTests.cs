using System.Text.Json;
using ToyArtEngine.Server.Admin;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;
using static ToyArtEngine.Server.Tests.Admin.AdminTestKit;

namespace ToyArtEngine.Server.Tests.Admin;

/// <summary>M18 contract §5.4, §16.3: process memory in the admin status and the Tick profile in the Room detail.</summary>
public sealed class AdminPerformanceTests
{
    [Fact]
    public async Task TheStatusShowsTheProcessMemory()
    {
        await using var app = await StartAsync();
        using var admin = WithKey(app);

        using var response = await GetAsync(admin, "/api/admin/status");
        var process = (await JsonAsync(response)).GetProperty("process");

        Assert.True(process.GetProperty("workingSetBytes").GetInt64() > 0);
        Assert.True(process.GetProperty("gcHeapBytes").GetInt64() >= 0);
        Assert.True(process.GetProperty("gcCollections").GetInt64() >= 0);
    }

    [Fact]
    public async Task AFullCollectionAnswersTheLiveHeapAndIsAudited()
    {
        await using var app = await StartAsync();
        using var admin = WithKey(app);
        using var before = await GetAsync(admin, "/api/admin/status");
        var collectionsBefore = (await JsonAsync(before)).GetProperty("process").GetProperty("gcCollections").GetInt64();

        using var response = await PostAsync(admin, "/api/admin/gc");
        var process = await JsonAsync(response);

        Assert.True(response.IsSuccessStatusCode);
        Assert.True(process.GetProperty("gcHeapBytes").GetInt64() > 0);
        Assert.True(process.GetProperty("gcCollections").GetInt64() >= collectionsBefore + 2, "two full collections ran");
        using var audit = await GetAsync(admin, "/api/admin/audit");
        Assert.Contains(
            (await JsonAsync(audit)).GetProperty("entries").EnumerateArray(),
            entry => entry.GetProperty("action").GetString() == "server.gc");
    }

    [Fact]
    public async Task TheRoomDetailShowsItsTickAndEveryTickPhase()
    {
        await using var app = await StartAsync();
        var (player, _) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _ = player;
        var joined = await player.QuickJoinAsync();
        using var admin = WithKey(app);

        using var response = await GetAsync(admin, "/api/admin/rooms/" + joined.Room.RoomId);
        var detail = await JsonAsync(response);

        var tick = detail.GetProperty("tick");
        Assert.True(tick.GetProperty("maxMs").GetDouble() >= tick.GetProperty("p95Ms").GetDouble());
        Assert.True(tick.GetProperty("meanMs").GetDouble() >= 0);
        var phases = detail.GetProperty("tickProfile").EnumerateObject().Select(phase => phase.Name).ToArray();
        Assert.Equal(RoomTickProfiler.PhaseNames, phases);
        Assert.All(
            detail.GetProperty("tickProfile").EnumerateObject(),
            phase => Assert.Equal(["meanMs", "p95Ms", "maxMs"], phase.Value.EnumerateObject().Select(field => field.Name)));
    }

    [Fact]
    public void AnUnansweredRoomHasNoTickProfile()
    {
        var detail = new AdminRoomDetailDto("r1", "room", "level.test", false, "ABCD", [], 8, DateTimeOffset.UnixEpoch, false, AdminOperationEndpoints.TickProfileOf(null), null);

        var json = JsonSerializer.SerializeToElement(detail, AdminJsonContext.Default.AdminRoomDetailDto);

        Assert.Equal(JsonValueKind.Null, json.GetProperty("tickProfile").ValueKind);
        Assert.Equal(JsonValueKind.Null, json.GetProperty("tick").ValueKind);
    }

    [Fact]
    public void TheTickProfileListsThePhasesInOrderWithTheirStats()
    {
        var phases = Enumerable.Range(0, RoomTickProfiler.PhaseCount).Select(phase => new RoomTickStats(phase, phase + 0.5, phase + 1)).ToArray();

        var profile = AdminOperationEndpoints.TickProfileOf(new RoomTickProfile(10, new RoomTickStats(21, 30, 40), phases))!;

        Assert.Equal(RoomTickProfiler.PhaseNames, profile.Keys);
        Assert.Equal(new AdminTickStatsDto(4, 4.5, 5), profile["snapshots"]);
        Assert.Equal(new AdminTickStatsDto(6, 6.5, 7), profile["other"]);
    }
}

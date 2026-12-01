using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Configuration;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>M09 contract §9.4: the <c>ToyArt:Realtime</c> defaults, binding and every validation rule (TAE8503).</summary>
public sealed class RealtimeOptionsTests
{
    [Fact]
    public void TheDefaultsMatchTheContract()
    {
        var realtime = new ToyArtOptions().Realtime;

        Assert.Equal("Rooms", realtime.Mode);
        Assert.Equal(100, realtime.MaxRooms);
        Assert.Equal(1000, realtime.MaxConnections);
        Assert.Equal(TimeSpan.FromMinutes(1), realtime.EmptyRoomTimeout);
        Assert.Equal(TimeSpan.FromMinutes(1), realtime.ResumeGrace);
        Assert.Equal(TimeSpan.FromSeconds(5), realtime.HelloTimeout);
        Assert.Equal(TimeSpan.FromSeconds(5), realtime.HeartbeatInterval);
        Assert.Equal(TimeSpan.FromSeconds(15), realtime.Timeout);
        Assert.Equal(65_536, realtime.MaxMessageBytes);
        Assert.Equal(12, realtime.MaxMessageDepth);
        Assert.Equal(120, realtime.MaxMessagesPerSecond);
        Assert.Equal(4096, realtime.MaxComponentBytes);
        Assert.Empty(realtime.AllowedOrigins);
        Assert.Null(realtime.AllowJsonDebug);
        Assert.Equal(TimeSpan.FromSeconds(5), realtime.SlowConsumerTimeout);
        Assert.Equal(50, realtime.Validation.MaxSpeed);
        Assert.Equal(1.25, realtime.Validation.SpeedTolerance);
        Assert.Equal(0.5, realtime.Validation.SpeedSlack);
        Assert.Equal(10, realtime.Validation.TeleportDistance);
        Assert.Equal("Allow", realtime.Validation.ClientTeleports);
        Assert.Equal(TimeSpan.FromSeconds(1), realtime.Validation.TeleportCooldown);
        Assert.Equal(2_000_000, realtime.Validation.MaxAltitude);
        Assert.Empty(ToyArtOptionsValidator.Collect(new ToyArtOptions(), new FakeEnvironment()));
    }

    [Fact]
    public void EveryRealtimeRuleIsReportedWithItsPath()
    {
        var options = new ToyArtOptions
        {
            TickRateHz = 500,
            ChunkSizeMeters = 12.5,
            Realtime =
            {
                Mode = "Lobby",
                MaxRooms = 0,
                MaxConnections = -1,
                EmptyRoomTimeout = TimeSpan.Zero,
                ResumeGrace = TimeSpan.FromSeconds(-1),
                HelloTimeout = TimeSpan.Zero,
                HeartbeatInterval = TimeSpan.FromMilliseconds(50),
                Timeout = TimeSpan.FromMilliseconds(500),
                SlowConsumerTimeout = TimeSpan.Zero,
                MaxMessagesPerSecond = 0,
                MaxMessageBytes = 100,
                MaxMessageDepth = 1,
                MaxComponentBytes = 5000,
                AllowedOrigins = ["https://game.example", "game.example", "https://game.example/path"],
                Validation =
                {
                    MaxSpeed = 0,
                    SpeedTolerance = -1,
                    SpeedSlack = 0,
                    TeleportDistance = 0,
                    TeleportCooldown = TimeSpan.Zero,
                    MaxAltitude = 0,
                    ClientTeleports = "Sometimes",
                },
            },
        };

        var paths = ToyArtOptionsValidator.Collect(options, new FakeEnvironment()).Select(problem => problem.Path).ToList();

        string[] expected =
        [
            "TickRateHz", "ChunkSizeMeters", "Realtime:Mode", "Realtime:MaxRooms", "Realtime:MaxConnections", "Realtime:EmptyRoomTimeout",
            "Realtime:ResumeGrace", "Realtime:HelloTimeout", "Realtime:SlowConsumerTimeout", "Realtime:MaxMessagesPerSecond",
            "Realtime:MaxMessageBytes", "Realtime:MaxMessageDepth", "Realtime:MaxComponentBytes", "Realtime:HeartbeatInterval",
            "Realtime:Timeout", "Realtime:AllowedOrigins:1", "Realtime:AllowedOrigins:2", "Realtime:Validation:MaxSpeed",
            "Realtime:Validation:SpeedTolerance", "Realtime:Validation:SpeedSlack", "Realtime:Validation:TeleportDistance",
            "Realtime:Validation:TeleportCooldown", "Realtime:Validation:MaxAltitude", "Realtime:Validation:ClientTeleports",
        ];
        Assert.Equal(expected, paths);
    }

    [Fact]
    public async Task AnUnknownModeStopsStartupWithTae8503()
    {
        var error = await Assert.ThrowsAsync<ToyArtException>(() =>
            EngineApp.StartAsync(settings: new Dictionary<string, string?> { ["ToyArt:Realtime:Mode"] = "Lobby" }));

        Assert.Equal(ToyArtErrorCodes.InvalidServerOptions, error.Code);
        Assert.Contains("- Realtime:Mode: must be \"Rooms\" or \"SinglePlayer\"", error.What, StringComparison.Ordinal);
    }

    [Fact]
    public async Task TheSectionBindsFromConfiguration()
    {
        await using var app = await EngineApp.StartAsync(settings: new Dictionary<string, string?>
        {
            ["ToyArt:Realtime:Mode"] = "singleplayer",
            ["ToyArt:Realtime:MaxComponentBytes"] = "1024",
            ["ToyArt:Realtime:ResumeGrace"] = "00:00:30",
            ["ToyArt:Realtime:AllowedOrigins:0"] = "https://game.example",
            ["ToyArt:Realtime:Validation:ClientTeleports"] = "Deny",
        });
        var settings = app.Service<RoomManager>().Settings;

        Assert.True(settings.SinglePlayer);
        Assert.Equal(1024, settings.MaxComponentBytes);
        Assert.Equal(30_000, settings.ResumeGraceMs);
        Assert.False(settings.Checks.AllowClientTeleports);

        var (client, welcome) = await RealtimeTestClient.ConnectGuestAsync(app);
        await using var _ = client;
        Assert.Equal(ServerMode.SinglePlayer, welcome.Mode);
        Assert.Equal(1024, welcome.MaxComponentBytes);
        Assert.Equal(30_000, welcome.ResumeGraceMs);
    }

    private sealed class FakeEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = "Testing";

        public string ApplicationName { get; set; } = "Tests";

        public string ContentRootPath { get; set; } = Path.GetTempPath();

        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}

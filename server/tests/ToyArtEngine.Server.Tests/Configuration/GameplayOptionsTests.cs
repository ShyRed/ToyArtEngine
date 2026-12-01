using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using ToyArtEngine.Server.Configuration;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Configuration;

/// <summary>M10 contract §10.1, §15.4: the new Realtime, Persistence and Inventory options, their validation (TAE8503) and the Room settings.</summary>
public sealed class GameplayOptionsTests
{
    [Fact]
    public void TheDefaultsMatchTheContract()
    {
        var options = new ToyArtOptions();
        var realtime = options.Realtime;

        Assert.Equal(2, realtime.InterestRadius);
        Assert.Equal(2, realtime.FarUpdateInterval);
        Assert.True(realtime.Interest.Enabled);
        Assert.Equal(4, realtime.MaxOwnershipDistance);
        Assert.Equal(TimeSpan.FromMilliseconds(250), realtime.OwnershipCooldown);
        Assert.Equal(TimeSpan.FromSeconds(30), realtime.HeldIdleTimeout);
        Assert.Equal(TimeSpan.FromSeconds(30), realtime.LevelReadyTimeout);
        Assert.Equal("Host", realtime.LevelChange);
        Assert.Equal(TimeSpan.FromSeconds(10), realtime.GameActionTimeout);
        Assert.Equal(8, realtime.MaxPendingActionsPerPlayer);
        Assert.Equal("Level", options.Persistence.Scope);
        Assert.Equal(TimeSpan.FromSeconds(10), options.Persistence.FlushInterval);
        Assert.Equal(TimeSpan.FromSeconds(10), options.Persistence.ShutdownTimeout);
        Assert.Equal(4096, options.Persistence.MaxEditOpsPerChunk);
        Assert.Equal(24, options.Inventory.Slots);
        Assert.Equal(99, options.Inventory.DefaultMaxStack);
        Assert.Empty(ToyArtOptionsValidator.Collect(options, new FakeEnvironment()));
    }

    [Fact]
    public void EveryNewRuleIsReportedWithItsPath()
    {
        var options = new ToyArtOptions
        {
            Realtime =
            {
                InterestRadius = 0,
                FarUpdateInterval = 0,
                MaxOwnershipDistance = 0,
                OwnershipCooldown = TimeSpan.FromSeconds(-1),
                HeldIdleTimeout = TimeSpan.Zero,
                LevelReadyTimeout = TimeSpan.Zero,
                GameActionTimeout = TimeSpan.Zero,
                MaxPendingActionsPerPlayer = 0,
                LevelChange = "Anyone",
            },
            Persistence = { Scope = "World", FlushInterval = TimeSpan.FromMilliseconds(500), ShutdownTimeout = TimeSpan.Zero, MaxEditOpsPerChunk = 0 },
            Inventory = { Slots = 2000, DefaultMaxStack = 0 },
        };

        var paths = ToyArtOptionsValidator.Collect(options, new FakeEnvironment()).Select(problem => problem.Path).ToList();

        string[] expected =
        [
            "Realtime:InterestRadius", "Realtime:FarUpdateInterval", "Realtime:MaxOwnershipDistance", "Realtime:OwnershipCooldown",
            "Realtime:HeldIdleTimeout", "Realtime:LevelReadyTimeout", "Realtime:GameActionTimeout", "Realtime:MaxPendingActionsPerPlayer",
            "Realtime:LevelChange", "Persistence:Scope", "Persistence:FlushInterval", "Persistence:ShutdownTimeout",
            "Persistence:MaxEditOpsPerChunk", "Inventory:Slots", "Inventory:DefaultMaxStack",
        ];
        Assert.Equal(expected, paths);
    }

    [Fact]
    public async Task AnUnknownLevelChangePolicyStopsStartupWithTae8503()
    {
        var error = await Assert.ThrowsAsync<ToyArtException>(() =>
            EngineApp.StartAsync(settings: new Dictionary<string, string?> { ["ToyArt:Realtime:LevelChange"] = "Anyone" }));

        Assert.Equal(ToyArtErrorCodes.InvalidServerOptions, error.Code);
        Assert.Contains("- Realtime:LevelChange: must be \"Host\", \"AnyPlayer\" or \"ServerOnly\"", error.What, StringComparison.Ordinal);
    }

    [Fact]
    public void RoomSettingsCarryTheParsedValues()
    {
        var options = new ToyArtOptions
        {
            Realtime = { LevelChange = "anyplayer", Interest = { Enabled = false }, OwnershipCooldown = TimeSpan.FromSeconds(1) },
            Persistence = { Scope = "none", FlushInterval = TimeSpan.FromSeconds(3) },
            Inventory = { Slots = 12 },
        };

        var settings = RoomSettings.From(options);

        Assert.Equal(LevelChangePolicy.AnyPlayer, settings.LevelChange);
        Assert.False(settings.InterestEnabled);
        Assert.Equal(1000, settings.OwnershipCooldownMs);
        Assert.False(settings.PersistenceEnabled);
        Assert.Equal(3000, settings.FlushIntervalMs);
        Assert.Equal(12, settings.InventorySlots);
        Assert.Equal(LevelChangePolicy.ServerOnly, GameplayOptionsValidation.ParseLevelChange("SERVERONLY"));
        Assert.Null(GameplayOptionsValidation.ParseScope("World"));
    }

    private sealed class FakeEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = "Testing";

        public string ApplicationName { get; set; } = "Tests";

        public string ContentRootPath { get; set; } = Path.GetTempPath();

        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}

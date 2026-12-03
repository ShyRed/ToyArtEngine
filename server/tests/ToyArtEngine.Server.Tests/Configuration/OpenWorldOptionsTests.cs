using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using ToyArtEngine.Server.Configuration;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Rooms;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Configuration;

/// <summary>
/// M13 contract §11.3 and §15: <c>ToyArt:OpenWorld</c> defaults and validation (TAE8961), and the
/// <c>Realtime:Bandwidth</c> and <c>Realtime:DistantUpdateInterval</c> options (TAE8503).
/// </summary>
public sealed class OpenWorldOptionsTests
{
    [Fact]
    public void TheDefaultsMatchTheContract()
    {
        var options = new ToyArtOptions();
        var openWorld = options.OpenWorld;

        Assert.Equal(TimeSpan.FromSeconds(120), openWorld.ChunkEvictAfter);
        Assert.Equal((1, 1, 32, 4, 256), (openWorld.ActivationRadius, openWorld.RequestSlack, openWorld.MaxQueuedRequests, openWorld.MaxChunkRepliesPerTick, openWorld.CompactEvery));
        Assert.Equal((32, 16384, 131072), (openWorld.ChunkSlotsPerSecond, openWorld.MaxChunkSlots, openWorld.ChunkBytesPerSecond));
        Assert.Equal(("Players", 10, 32.0), (openWorld.EditPermission, openWorld.EditsPerSecond, openWorld.MaxBrushRadius));
        Assert.Equal((true, 16384, 4), (options.Realtime.Bandwidth.Enabled, options.Realtime.Bandwidth.BytesPerSecond, options.Realtime.DistantUpdateInterval));
        Assert.Empty(OpenWorldOptionsValidation.Collect(options));
        Assert.Empty(ToyArtOptionsValidator.Collect(options, new FakeEnvironment()));
    }

    [Fact]
    public void EveryOpenWorldRuleIsReportedWithItsPath()
    {
        var options = new ToyArtOptions
        {
            OpenWorld =
            {
                ChunkEvictAfter = TimeSpan.FromMilliseconds(500),
                ActivationRadius = 5,
                RequestSlack = -1,
                MaxQueuedRequests = 0,
                ChunkSlotsPerSecond = 0,
                MaxChunkSlots = 63,
                ChunkBytesPerSecond = 16_383,
                MaxChunkRepliesPerTick = 65,
                CompactEvery = 15,
                EditPermission = "Everyone",
                EditsPerSecond = 1001,
                MaxBrushRadius = 33,
            },
        };

        var paths = OpenWorldOptionsValidation.Collect(options).Select(problem => problem.Path).ToList();

        Assert.Equal(
            [
                "OpenWorld:ChunkEvictAfter", "OpenWorld:ActivationRadius", "OpenWorld:RequestSlack", "OpenWorld:MaxQueuedRequests",
                "OpenWorld:ChunkSlotsPerSecond", "OpenWorld:MaxChunkSlots", "OpenWorld:ChunkBytesPerSecond", "OpenWorld:MaxChunkRepliesPerTick", "OpenWorld:CompactEvery", "OpenWorld:EditPermission", "OpenWorld:EditsPerSecond",
                "OpenWorld:MaxBrushRadius",
            ],
            paths);
    }

    [Theory]
    [InlineData(16_384, true)]
    [InlineData(16_777_216, true)]
    [InlineData(16_777_217, false)]
    public void ChunkBytesPerSecondIsValidatedAndMapped(int value, bool valid)
    {
        var options = new ToyArtOptions { OpenWorld = { ChunkBytesPerSecond = value } };

        var paths = OpenWorldOptionsValidation.Collect(options).Select(problem => problem.Path).ToList();

        Assert.Equal(valid ? [] : ["OpenWorld:ChunkBytesPerSecond"], paths);
        Assert.Equal(value, OpenWorldRoomSettings.From(options).ChunkBytesPerSecond);
        Assert.Equal(131072, OpenWorldRoomSettings.Default.ChunkBytesPerSecond);
    }

    [Fact]
    public async Task AnInvalidChunkBytesPerSecondStopsStartupWithTae8961()
    {
        var error = await Assert.ThrowsAsync<ToyArtException>(() =>
            EngineApp.StartAsync(settings: new Dictionary<string, string?> { ["ToyArt:OpenWorld:ChunkBytesPerSecond"] = "1024" }));

        Assert.Equal(ToyArtErrorCodes.InvalidOpenWorldOptions, error.Code);
        Assert.Contains("- OpenWorld:ChunkBytesPerSecond: must be between 16384 and 16777216, got 1024", error.What, StringComparison.Ordinal);
    }

    [Fact]
    public void EditPermissionIsCaseInsensitive()
    {
        Assert.Equal(OpenWorldOptions.EditorsEditPermission, OpenWorldOptionsValidation.ParseEditPermission("editors"));
        Assert.Equal(OpenWorldOptions.NoneEditPermission, OpenWorldOptionsValidation.ParseEditPermission("NONE"));
        Assert.Null(OpenWorldOptionsValidation.ParseEditPermission(null));
    }

    [Fact]
    public void BandwidthRulesAreReportedWithTheirPaths()
    {
        var options = new ToyArtOptions { Realtime = { FarUpdateInterval = 3, DistantUpdateInterval = 2, Bandwidth = { BytesPerSecond = 1023 } } };

        var paths = ToyArtOptionsValidator.Collect(options, new FakeEnvironment()).Select(problem => problem.Path).ToList();

        Assert.Equal(["Realtime:DistantUpdateInterval", "Realtime:Bandwidth:BytesPerSecond"], paths);
    }

    [Fact]
    public async Task InvalidOpenWorldOptionsStopStartupWithTae8961()
    {
        var error = await Assert.ThrowsAsync<ToyArtException>(() =>
            EngineApp.StartAsync(settings: new Dictionary<string, string?> { ["ToyArt:OpenWorld:CompactEvery"] = "8" }));

        Assert.Equal(ToyArtErrorCodes.InvalidOpenWorldOptions, error.Code);
        Assert.Contains("- OpenWorld:CompactEvery: must be at least 16", error.What, StringComparison.Ordinal);
    }

    private sealed class FakeEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = "Testing";

        public string ApplicationName { get; set; } = "Tests";

        public string ContentRootPath { get; set; } = Path.GetTempPath();

        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}

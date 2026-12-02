using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using ToyArtEngine.Server.Configuration;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Configuration;

/// <summary>M12 contract §7.2: <c>ToyArt:Generation</c> defaults and validation (TAE8503).</summary>
public sealed class GenerationOptionsTests
{
    [Fact]
    public void TheDefaultsMatchTheContract()
    {
        var options = new ToyArtOptions();
        var generation = options.Generation;

        Assert.Equal(Math.Clamp(Environment.ProcessorCount / 2, 1, 4), generation.Workers);
        Assert.True(generation.Cache);
        Assert.Equal(TimeSpan.FromMilliseconds(300), generation.LiveDebounce);
        Assert.Equal(TimeSpan.FromSeconds(10), generation.StepTimeout);
        Assert.Equal(65536, generation.MaxPayloadBytes);
        Assert.Equal(1.0, generation.SpawnCharacterHeight);
        Assert.Empty(ToyArtOptionsValidator.Collect(options, new FakeEnvironment()));
    }

    [Fact]
    public void EveryRuleIsReportedWithItsPath()
    {
        var options = new ToyArtOptions
        {
            Generation =
            {
                Workers = 17,
                LiveDebounce = TimeSpan.FromSeconds(6),
                StepTimeout = TimeSpan.FromMilliseconds(500),
                MaxPayloadBytes = 65537,
                SpawnCharacterHeight = 0.1,
            },
        };

        var paths = ToyArtOptionsValidator.Collect(options, new FakeEnvironment()).Select(problem => problem.Path).ToList();

        Assert.Equal(["Generation:Workers", "Generation:LiveDebounce", "Generation:StepTimeout", "Generation:MaxPayloadBytes", "Generation:SpawnCharacterHeight"], paths);
    }

    [Fact]
    public void TheLimitsThemselvesAreValid()
    {
        var options = new ToyArtOptions
        {
            Generation = { Workers = 16, LiveDebounce = TimeSpan.Zero, StepTimeout = TimeSpan.FromSeconds(120), MaxPayloadBytes = 1, SpawnCharacterHeight = 10 },
        };

        Assert.Empty(ToyArtOptionsValidator.Collect(options, new FakeEnvironment()));
    }

    [Fact]
    public async Task InvalidWorkersStopStartupWithTae8503()
    {
        var error = await Assert.ThrowsAsync<ToyArtException>(() =>
            EngineApp.StartAsync(settings: new Dictionary<string, string?> { ["ToyArt:Generation:Workers"] = "0" }));

        Assert.Equal(ToyArtErrorCodes.InvalidServerOptions, error.Code);
        Assert.Contains("- Generation:Workers: must be between 1 and 16", error.What, StringComparison.Ordinal);
    }

    private sealed class FakeEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = "Testing";

        public string ApplicationName { get; set; } = "Tests";

        public string ContentRootPath { get; set; } = Path.GetTempPath();

        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
